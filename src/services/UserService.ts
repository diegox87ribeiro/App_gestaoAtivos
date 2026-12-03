import { commitChange } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import { PBKDF2_ITERATIONS, type UserRole, type UserStatus } from '../domain/enums';
import { assertPermission } from '../domain/permissions';
import { DomainRuleError } from '../domain/rules';
import {
  resetPasswordSchema,
  userCreateSchema,
  userUpdateSchema,
} from '../domain/schemas';
import type { LocalSession, PublicUser, User } from '../domain/types';
import { hashPassword } from './crypto';

export interface CreateUserInput {
  fullName: string;
  employeeId: string;
  email: string;
  department: string;
  jobTitle: string;
  role: UserRole;
  status?: UserStatus;
  password: string;
}

export interface UpdateUserInput {
  fullName: string;
  employeeId: string;
  email: string;
  department: string;
  jobTitle: string;
  role: UserRole;
  status: UserStatus;
}

function toPublicUser(user: User): PublicUser {
  const { passwordHash: _h, passwordSalt: _s, iterations: _i, ...pub } = user;
  return pub;
}

export class UserService {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  /** Lista completa para gestão (somente Admin e Gestor). */
  async listUsers(session: LocalSession): Promise<PublicUser[]> {
    assertPermission(session.role, 'users', 'view');
    const all = await repositories.users.listAll(this.database);
    return all.map(toPublicUser).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  }

  /** Diretório mínimo (id, nome, matrícula, status) para selects de responsável/solicitante. */
  async listDirectory(): Promise<Pick<PublicUser, 'id' | 'fullName' | 'employeeId' | 'role' | 'status'>[]> {
    const all = await repositories.users.listAll(this.database);
    return all
      .map((u) => ({
        id: u.id,
        fullName: u.fullName,
        employeeId: u.employeeId,
        role: u.role,
        status: u.status,
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  }

  async create(session: LocalSession, rawInput: CreateUserInput): Promise<PublicUser> {
    assertPermission(session.role, 'users', 'create');
    const parsed = userCreateSchema.parse(rawInput);

    const existing = await repositories.users.listAll(this.database);
    const empNorm = parsed.employeeId.trim().toLowerCase();
    const emailNorm = parsed.email.trim().toLowerCase();

    if (existing.some((u) => u.employeeId.trim().toLowerCase() === empNorm)) {
      throw new DomainRuleError(`Já existe um usuário com a matrícula "${parsed.employeeId}".`);
    }
    if (existing.some((u) => u.email.trim().toLowerCase() === emailNorm)) {
      throw new DomainRuleError(`Já existe um usuário com o e-mail "${parsed.email}".`);
    }

    const settings = await getOrCreateSettings(this.database);
    const { hash, salt, iterations } = await hashPassword(parsed.password, PBKDF2_ITERATIONS);
    const nowIso = new Date().toISOString();

    const user: User = {
      id: crypto.randomUUID(),
      fullName: parsed.fullName,
      employeeId: parsed.employeeId,
      email: emailNorm,
      department: parsed.department,
      jobTitle: parsed.jobTitle,
      role: parsed.role,
      status: parsed.status,
      passwordHash: hash,
      passwordSalt: salt,
      iterations,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'users',
        operation: 'create',
        record: user,
        before: null,
        userId: session.userId,
      },
      this.database
    );

    return toPublicUser(saved);
  }

  async update(
    session: LocalSession,
    id: string,
    rawInput: UpdateUserInput
  ): Promise<PublicUser> {
    assertPermission(session.role, 'users', 'edit');
    const current = await repositories.users.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Usuário não encontrado.');
    }

    const parsed = userUpdateSchema.parse(rawInput);

    // Impede desativar o próprio administrador logado ou remover o último admin ativo
    const existing = await repositories.users.listAll(this.database);
    if (
      current.role === 'Administrador' &&
      (parsed.role !== 'Administrador' || parsed.status !== 'Ativo')
    ) {
      const otherActiveAdmins = existing.filter(
        (u) => u.id !== id && u.role === 'Administrador' && u.status === 'Ativo'
      );
      if (otherActiveAdmins.length === 0) {
        throw new DomainRuleError(
          'Não é possível desativar ou alterar o perfil do único Administrador ativo.'
        );
      }
    }

    const empNorm = parsed.employeeId.trim().toLowerCase();
    const emailNorm = parsed.email.trim().toLowerCase();

    if (
      existing.some(
        (u) => u.id !== id && u.employeeId.trim().toLowerCase() === empNorm
      )
    ) {
      throw new DomainRuleError(`Já existe outro usuário com a matrícula "${parsed.employeeId}".`);
    }
    if (
      existing.some((u) => u.id !== id && u.email.trim().toLowerCase() === emailNorm)
    ) {
      throw new DomainRuleError(`Já existe outro usuário com o e-mail "${parsed.email}".`);
    }

    const nowIso = new Date().toISOString();
    const statusChanged = current.status !== parsed.status;

    const updated: User = {
      ...current,
      fullName: parsed.fullName,
      employeeId: parsed.employeeId,
      email: emailNorm,
      department: parsed.department,
      jobTitle: parsed.jobTitle,
      role: parsed.role,
      status: parsed.status,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    const { record: saved } = await commitChange(
      {
        entity: 'users',
        operation: statusChanged ? 'status_change' : 'update',
        record: updated,
        before: current,
        userId: session.userId,
      },
      this.database
    );

    return toPublicUser(saved);
  }

  async toggleStatus(session: LocalSession, id: string): Promise<PublicUser> {
    assertPermission(session.role, 'users', 'deactivate');
    const current = await repositories.users.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Usuário não encontrado.');
    }
    const nextStatus: UserStatus = current.status === 'Ativo' ? 'Inativo' : 'Ativo';
    return this.update(session, id, {
      fullName: current.fullName,
      employeeId: current.employeeId,
      email: current.email,
      department: current.department,
      jobTitle: current.jobTitle,
      role: current.role,
      status: nextStatus,
    });
  }

  async resetPassword(
    session: LocalSession,
    id: string,
    newPassword: string,
    confirmPassword: string
  ): Promise<void> {
    assertPermission(session.role, 'users', 'edit');
    const parsed = resetPasswordSchema.parse({ newPassword, confirmPassword });

    const current = await repositories.users.getById(id, this.database);
    if (!current || current.deletedAt) {
      throw new DomainRuleError('Usuário não encontrado.');
    }

    const { hash, salt, iterations } = await hashPassword(
      parsed.newPassword,
      PBKDF2_ITERATIONS
    );
    const nowIso = new Date().toISOString();

    const updated: User = {
      ...current,
      passwordHash: hash,
      passwordSalt: salt,
      iterations,
      updatedAt: nowIso,
      updatedBy: session.userId,
      version: current.version + 1,
    };

    await commitChange(
      {
        entity: 'users',
        operation: 'update',
        record: updated,
        before: current,
        userId: session.userId,
        justification: 'Redefinição de senha pelo Administrador',
      },
      this.database
    );
  }
}

export const userService = new UserService();

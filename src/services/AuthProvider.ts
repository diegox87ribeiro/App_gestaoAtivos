import { commitChange } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import { PBKDF2_ITERATIONS } from '../domain/enums';
import { computeLoginBackoffMs } from '../domain/rules';
import { loginSchema, setupAdminSchema } from '../domain/schemas';
import type { LocalSession, PersistentStorageInfo, User } from '../domain/types';
import { hashPassword, verifyPassword } from './crypto';

export interface SetupAdminInput {
  fullName: string;
  employeeId: string;
  email: string;
  department?: string;
  jobTitle?: string;
  password: string;
  confirmPassword: string;
}

export interface AuthSessionStatus {
  hasAnyUser: boolean;
  session: LocalSession | null;
  expired: boolean;
  expiredIdentifier?: string;
}

export interface AuthProvider {
  getSessionStatus(): Promise<AuthSessionStatus>;
  setupFirstAdmin(input: SetupAdminInput): Promise<LocalSession>;
  login(identifier: string, password: string): Promise<LocalSession>;
  logout(): Promise<void>;
  requestPersistentStorage(): Promise<PersistentStorageInfo>;
}

export class AuthError extends Error {
  public readonly retryAfterSeconds?: number;
  constructor(message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'AuthError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const LOCAL_LOGIN_DISCLAIMER =
  'Login local da Etapa 1 — não substitui autenticação de servidor';

export class LocalAuthProvider implements AuthProvider {
  private readonly database: IMSDatabase;

  constructor(database: IMSDatabase = db) {
    this.database = database;
  }

  async getSessionStatus(now: Date = new Date()): Promise<AuthSessionStatus> {
    const userCount = await repositories.users.countAll(this.database);
    const settings = await getOrCreateSettings(this.database);

    if (userCount === 0) {
      return { hasAnyUser: false, session: null, expired: false };
    }

    const session = settings.session;
    if (!session) {
      return { hasAnyUser: true, session: null, expired: false };
    }

    const expiresMs = new Date(session.expiresAt).getTime();
    if (Number.isNaN(expiresMs) || now.getTime() >= expiresMs) {
      await this.database.settings.put({
        ...settings,
        session: null,
      });
      return {
        hasAnyUser: true,
        session: null,
        expired: true,
        expiredIdentifier: session.employeeId || session.email,
      };
    }

    // Verifica se o usuário ainda existe e está ativo
    const user = await repositories.users.getById(session.userId, this.database);
    if (!user || user.deletedAt || user.status !== 'Ativo') {
      await this.database.settings.put({
        ...settings,
        session: null,
      });
      return { hasAnyUser: true, session: null, expired: false };
    }

    // Reflete eventuais alterações de perfil/nome do usuário
    const refreshedSession: LocalSession = {
      ...session,
      role: user.role,
      fullName: user.fullName,
      employeeId: user.employeeId,
      email: user.email,
    };

    return { hasAnyUser: true, session: refreshedSession, expired: false };
  }

  async setupFirstAdmin(input: SetupAdminInput): Promise<LocalSession> {
    const existingCount = await repositories.users.countAll(this.database);
    if (existingCount > 0) {
      throw new AuthError('O Administrador inicial já foi configurado neste dispositivo.');
    }

    const parsed = setupAdminSchema.parse({
      ...input,
      department: input.department || 'Engenharia',
      jobTitle: input.jobTitle || 'Administrador de Sistema',
    });

    const settings = await getOrCreateSettings(this.database);
    const { hash, salt, iterations } = await hashPassword(parsed.password, PBKDF2_ITERATIONS);
    const nowIso = new Date().toISOString();
    const userId = crypto.randomUUID();

    const adminUser: User = {
      id: userId,
      fullName: parsed.fullName,
      employeeId: parsed.employeeId,
      email: parsed.email.toLowerCase(),
      department: parsed.department,
      jobTitle: parsed.jobTitle,
      role: 'Administrador',
      status: 'Ativo',
      passwordHash: hash,
      passwordSalt: salt,
      iterations,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: userId,
      updatedBy: userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    await commitChange(
      {
        entity: 'users',
        operation: 'create',
        record: adminUser,
        before: null,
        userId,
        justification: 'Configuração inicial do primeiro Administrador local',
      },
      this.database
    );

    const session = await this.createSession(adminUser);
    await this.requestPersistentStorage().catch(() => undefined);
    return session;
  }

  async login(identifier: string, password: string, now: Date = new Date()): Promise<LocalSession> {
    const parsed = loginSchema.parse({ identifier, password });
    const settings = await getOrCreateSettings(this.database);

    // Verifica bloqueio temporário por tentativas seguidas
    if (settings.loginThrottle.lockedUntil) {
      const lockMs = new Date(settings.loginThrottle.lockedUntil).getTime();
      if (now.getTime() < lockMs) {
        const remainingSec = Math.ceil((lockMs - now.getTime()) / 1000);
        throw new AuthError(
          `Muitas tentativas inválidas. Aguarde ${remainingSec} segundo(s) para tentar novamente.`,
          remainingSec
        );
      }
    }

    const user = await repositories.users.findByIdentifier(parsed.identifier, this.database);
    let valid = false;

    if (user && user.status === 'Ativo' && !user.deletedAt) {
      valid = await verifyPassword(
        parsed.password,
        user.passwordHash,
        user.passwordSalt,
        user.iterations
      );
    }

    if (!valid || !user) {
      const nextFailures = settings.loginThrottle.consecutiveFailures + 1;
      const delayMs = computeLoginBackoffMs(nextFailures);
      const lockedUntil =
        delayMs > 0 ? new Date(now.getTime() + delayMs).toISOString() : null;

      await this.database.settings.put({
        ...settings,
        loginThrottle: {
          consecutiveFailures: nextFailures,
          lockedUntil,
        },
      });

      if (user && user.status === 'Inativo') {
        throw new AuthError('Usuário inativo. Contate o Administrador.');
      }

      if (delayMs > 0) {
        const sec = Math.ceil(delayMs / 1000);
        throw new AuthError(
          `Credenciais inválidas. Aguarde ${sec} segundo(s) antes de tentar novamente.`,
          sec
        );
      }

      throw new AuthError('Matrícula/e-mail ou senha inválidos.');
    }

    const session = await this.createSession(user, now);

    // Solicita armazenamento persistente no primeiro login
    if (settings.persistentStorage.checkedAt === null) {
      await this.requestPersistentStorage().catch(() => undefined);
    }

    return session;
  }

  private async createSession(user: User, now: Date = new Date()): Promise<LocalSession> {
    const settings = await getOrCreateSettings(this.database);
    const expiresAt = new Date(
      now.getTime() + settings.sessionExpirationHours * 60 * 60 * 1000
    ).toISOString();

    const session: LocalSession = {
      userId: user.id,
      role: user.role,
      fullName: user.fullName,
      employeeId: user.employeeId,
      email: user.email,
      createdAt: now.toISOString(),
      expiresAt,
    };

    await this.database.settings.put({
      ...settings,
      session,
      loginThrottle: {
        consecutiveFailures: 0,
        lockedUntil: null,
      },
    });

    return session;
  }

  async logout(): Promise<void> {
    const settings = await getOrCreateSettings(this.database);
    await this.database.settings.put({
      ...settings,
      session: null,
    });
  }

  async requestPersistentStorage(): Promise<PersistentStorageInfo> {
    const settings = await getOrCreateSettings(this.database);
    let persisted: boolean | null = null;
    let usageBytes: number | null = null;
    let quotaBytes: number | null = null;

    if (typeof navigator !== 'undefined' && navigator.storage) {
      try {
        if (typeof navigator.storage.persisted === 'function') {
          const already = await navigator.storage.persisted();
          if (already) {
            persisted = true;
          } else if (typeof navigator.storage.persist === 'function') {
            persisted = await navigator.storage.persist();
          }
        }
      } catch {
        persisted = false;
      }

      try {
        if (typeof navigator.storage.estimate === 'function') {
          const estimate = await navigator.storage.estimate();
          usageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
          quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
        }
      } catch {
        usageBytes = null;
        quotaBytes = null;
      }
    }

    const info: PersistentStorageInfo = {
      persisted,
      usageBytes,
      quotaBytes,
      checkedAt: new Date().toISOString(),
    };

    await this.database.settings.put({
      ...settings,
      persistentStorage: info,
    });

    return info;
  }
}

export const authProvider = new LocalAuthProvider();

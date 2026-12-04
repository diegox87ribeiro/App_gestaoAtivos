import { commitChange, commitChangeBatch } from '../data/commitChange';
import { db, getOrCreateSettings, type IMSDatabase } from '../data/db';
import { repositories } from '../data/repositories';
import type { PermissionModule, UserStatus } from '../domain/enums';
import { assertPermission, type PermissionAction } from '../domain/permissions';
import type { CustomRole, LocalSession, Team, TeamMember } from '../domain/types';

export interface SaveTeamInput {
  code: string;
  name: string;
  description: string;
  unit: string;
  sector: string;
  leaderId: string | null;
  status: UserStatus;
}

export interface AddTeamMemberInput {
  teamId: string;
  userId: string;
  roleInTeam: string;
}

export interface SaveCustomRoleInput {
  name: string;
  description: string;
  scopeUnit: string;
  scopeSector: string;
  permissions: Partial<Record<PermissionModule, PermissionAction[]>>;
  status: UserStatus;
}

export const teamService = {
  async listTeams(session: LocalSession, database: IMSDatabase = db): Promise<Team[]> {
    assertPermission(session.role, 'teams', 'view');
    const items = await repositories.teams.listActive(database);
    return items.sort((a, b) => a.name.localeCompare(b.name));
  },

  async listMembers(session: LocalSession, database: IMSDatabase = db): Promise<TeamMember[]> {
    assertPermission(session.role, 'teams', 'view');
    return repositories.teams.listMembersActive(database);
  },

  async listCustomRoles(
    session: LocalSession,
    database: IMSDatabase = db
  ): Promise<CustomRole[]> {
    assertPermission(session.role, 'teams', 'view');
    const items = await repositories.customRoles.listActive(database);
    return items.sort((a, b) => a.name.localeCompare(b.name));
  },

  async createTeam(
    session: LocalSession,
    input: SaveTeamInput,
    database: IMSDatabase = db
  ): Promise<Team> {
    assertPermission(session.role, 'teams', 'create');

    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code) throw new Error('Informe o código da equipe.');
    if (!name) throw new Error('Informe o nome da equipe.');

    const existing = await repositories.teams.listActive(database);
    if (existing.some((t) => t.code.trim().toUpperCase() === code)) {
      throw new Error(`Já existe uma equipe ativa com o código "${code}".`);
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const record: Team = {
      id: crypto.randomUUID(),
      code,
      name,
      description: input.description.trim(),
      unit: input.unit.trim() || 'Unidade Principal',
      sector: input.sector.trim(),
      leaderId: input.leaderId || null,
      status: input.status,
      createdAt: now,
      updatedAt: now,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const result = await commitChange(
      {
        entity: 'teams',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      database
    );
    return result.record;
  },

  async updateTeam(
    session: LocalSession,
    id: string,
    input: SaveTeamInput,
    database: IMSDatabase = db
  ): Promise<Team> {
    assertPermission(session.role, 'teams', 'edit');

    const current = await repositories.teams.getById(id, database);
    if (!current || current.deletedAt) {
      throw new Error('Equipe não encontrada.');
    }

    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    if (!code) throw new Error('Informe o código da equipe.');
    if (!name) throw new Error('Informe o nome da equipe.');

    const existing = await repositories.teams.listActive(database);
    if (existing.some((t) => t.id !== id && t.code.trim().toUpperCase() === code)) {
      throw new Error(`Já existe outra equipe ativa com o código "${code}".`);
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const updated: Team = {
      ...current,
      code,
      name,
      description: input.description.trim(),
      unit: input.unit.trim() || 'Unidade Principal',
      sector: input.sector.trim(),
      leaderId: input.leaderId || null,
      status: input.status,
      updatedAt: now,
      updatedBy: session.userId,
      version: current.version + 1,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
    };

    const result = await commitChange(
      {
        entity: 'teams',
        operation: 'update',
        record: updated,
        before: current,
        userId: session.userId,
      },
      database
    );
    return result.record;
  },

  async deleteTeam(
    session: LocalSession,
    id: string,
    justification: string,
    database: IMSDatabase = db
  ): Promise<void> {
    assertPermission(session.role, 'teams', 'delete');
    const cleanJustification = justification.trim();
    if (cleanJustification.length < 3) {
      throw new Error('Informe uma justificativa para excluir a equipe.');
    }

    const current = await repositories.teams.getById(id, database);
    if (!current || current.deletedAt) {
      throw new Error('Equipe não encontrada.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const activeMembers = (await repositories.teams.listMembersActive(database)).filter(
      (m) => m.teamId === id
    );

    const batch = [
      {
        entity: 'teams' as const,
        operation: 'delete' as const,
        record: {
          ...current,
          deletedAt: now,
          deletedBy: session.userId,
          updatedAt: now,
          updatedBy: session.userId,
          version: current.version + 1,
          deviceId: settings.deviceId,
          syncStatus: 'pending' as const,
        },
        before: current,
        userId: session.userId,
        justification: cleanJustification,
      },
      ...activeMembers.map((member) => ({
        entity: 'teamMembers' as const,
        operation: 'delete' as const,
        record: {
          ...member,
          deletedAt: now,
          deletedBy: session.userId,
          updatedAt: now,
          updatedBy: session.userId,
          version: member.version + 1,
          deviceId: settings.deviceId,
          syncStatus: 'pending' as const,
        },
        before: member,
        userId: session.userId,
        justification: `Cascata da exclusão da equipe ${current.code}: ${cleanJustification}`,
      })),
    ];

    await commitChangeBatch(batch, database);
  },

  async addMember(
    session: LocalSession,
    input: AddTeamMemberInput,
    database: IMSDatabase = db
  ): Promise<TeamMember> {
    assertPermission(session.role, 'teams', 'edit');

    const team = await repositories.teams.getById(input.teamId, database);
    if (!team || team.deletedAt) {
      throw new Error('Equipe não encontrada.');
    }

    const user = await repositories.users.getById(input.userId, database);
    if (!user || user.deletedAt) {
      throw new Error('Usuário selecionado não encontrado.');
    }

    const activeMembers = await repositories.teams.listMembersActive(database);
    if (
      activeMembers.some((m) => m.teamId === input.teamId && m.userId === input.userId)
    ) {
      throw new Error('Este usuário já pertence à equipe selecionada.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const record: TeamMember = {
      id: crypto.randomUUID(),
      teamId: input.teamId,
      userId: input.userId,
      roleInTeam: input.roleInTeam.trim() || 'Integrante',
      createdAt: now,
      updatedAt: now,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const result = await commitChange(
      {
        entity: 'teamMembers',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      database
    );
    return result.record;
  },

  async removeMember(
    session: LocalSession,
    memberId: string,
    database: IMSDatabase = db
  ): Promise<void> {
    assertPermission(session.role, 'teams', 'edit');

    const current = await database.teamMembers.get(memberId);
    if (!current || current.deletedAt) {
      throw new Error('Vínculo de membro não encontrado.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    await commitChange(
      {
        entity: 'teamMembers',
        operation: 'delete',
        record: {
          ...current,
          deletedAt: now,
          deletedBy: session.userId,
          updatedAt: now,
          updatedBy: session.userId,
          version: current.version + 1,
          deviceId: settings.deviceId,
          syncStatus: 'pending',
        },
        before: current,
        userId: session.userId,
        justification: 'Remoção de membro da equipe',
      },
      database
    );
  },

  async createCustomRole(
    session: LocalSession,
    input: SaveCustomRoleInput,
    database: IMSDatabase = db
  ): Promise<CustomRole> {
    assertPermission(session.role, 'teams', 'manageAll');

    const name = input.name.trim();
    if (!name) throw new Error('Informe o nome do perfil customizado.');

    const existing = await repositories.customRoles.listActive(database);
    if (existing.some((r) => r.name.trim().toLowerCase() === name.toLowerCase())) {
      throw new Error(`Já existe um perfil customizado chamado "${name}".`);
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    const record: CustomRole = {
      id: crypto.randomUUID(),
      name,
      description: input.description.trim(),
      scopeUnit: input.scopeUnit.trim() || 'Todas as unidades',
      scopeSector: input.scopeSector.trim() || 'Todos os setores',
      permissionsJson: JSON.stringify(input.permissions),
      isSystem: false,
      status: input.status,
      createdAt: now,
      updatedAt: now,
      createdBy: session.userId,
      updatedBy: session.userId,
      version: 1,
      deletedAt: null,
      deletedBy: null,
      deviceId: settings.deviceId,
      syncStatus: 'pending',
      isDemo: false,
    };

    const result = await commitChange(
      {
        entity: 'customRoles',
        operation: 'create',
        record,
        before: null,
        userId: session.userId,
      },
      database
    );
    return result.record;
  },

  async deleteCustomRole(
    session: LocalSession,
    id: string,
    justification: string,
    database: IMSDatabase = db
  ): Promise<void> {
    assertPermission(session.role, 'teams', 'manageAll');
    const current = await database.customRoles.get(id);
    if (!current || current.deletedAt) {
      throw new Error('Perfil customizado não encontrado.');
    }
    if (current.isSystem) {
      throw new Error('Perfis padrão do sistema não podem ser removidos.');
    }
    const cleanJustification = justification.trim();
    if (cleanJustification.length < 3) {
      throw new Error('Informe uma justificativa para excluir o perfil.');
    }

    const settings = await getOrCreateSettings(database);
    const now = new Date().toISOString();
    await commitChange(
      {
        entity: 'customRoles',
        operation: 'delete',
        record: {
          ...current,
          deletedAt: now,
          deletedBy: session.userId,
          updatedAt: now,
          updatedBy: session.userId,
          version: current.version + 1,
          deviceId: settings.deviceId,
          syncStatus: 'pending',
        },
        before: current,
        userId: session.userId,
        justification: cleanJustification,
      },
      database
    );
  },
};

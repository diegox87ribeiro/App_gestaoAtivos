import type { AuditOperation, EntityType, UserRole } from './enums.ts';
import {
  canResolveSyncConflict,
  getPermissionActionForOperation,
  getPermissionModuleForEntity,
  hasPermission,
} from './permissions.ts';

export interface IncomingSyncEvaluationInput {
  operationId: string;
  entity: EntityType;
  recordId: string;
  baseVersion: number;
  incomingVersion: number;
  incomingDeviceId: string;
  incomingUpdatedAt: string;
  existingRecord: {
    version: number;
    deviceId: string;
    updatedAt: string;
  } | null;
  processedOperationIds: ReadonlySet<string>;
}

export type IncomingSyncDecision =
  | { action: 'duplicate' }
  | { action: 'apply' }
  | { action: 'conflict'; reason: string };

/**
 * Regras puras de idempotência e detecção de conflitos entre dois dispositivos.
 * Nunca adota última gravação cegamente quando outro dispositivo já avançou a versão.
 */
export function evaluateIncomingOperation(
  input: IncomingSyncEvaluationInput
): IncomingSyncDecision {
  if (input.processedOperationIds.has(input.operationId)) {
    return { action: 'duplicate' };
  }

  if (!input.existingRecord) {
    return { action: 'apply' };
  }

  const { version: serverVersion, deviceId: serverDeviceId, updatedAt: serverUpdatedAt } =
    input.existingRecord;

  // Se o servidor já possui uma versão maior do que a baseVersion que o cliente editou,
  // e a alteração no servidor veio de outro dispositivo (ou conteúdo divergente), registra conflito.
  const editedFromStaleBase = input.baseVersion > 0 && serverVersion > input.baseVersion;
  const concurrentDifferentDevice =
    serverVersion >= input.incomingVersion &&
    serverDeviceId !== input.incomingDeviceId &&
    serverUpdatedAt !== input.incomingUpdatedAt;

  if (editedFromStaleBase && serverDeviceId !== input.incomingDeviceId) {
    return {
      action: 'conflict',
      reason: `Conflito de versão: dispositivo ${input.incomingDeviceId.slice(0, 8)} editou a partir da v${input.baseVersion}, mas o servidor já está na v${serverVersion} (dispositivo ${serverDeviceId.slice(0, 8)}).`,
    };
  }

  if (concurrentDifferentDevice) {
    return {
      action: 'conflict',
      reason: `Alteração concorrente detectada na v${serverVersion} por outro dispositivo (${serverDeviceId.slice(0, 8)}).`,
    };
  }

  if (input.incomingVersion < serverVersion) {
    return {
      action: 'conflict',
      reason: `Versão recebida (v${input.incomingVersion}) é anterior à versão vigente no servidor (v${serverVersion}).`,
    };
  }

  return { action: 'apply' };
}

export interface ServerRbacCheckInput {
  actorRole: UserRole | null;
  actorStatus: string | null;
  entity: EntityType;
  operation: AuditOperation;
  isInitialBootstrap: boolean;
}

export interface ServerRbacResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validação de permissões no servidor compartilhada com a matriz RBAC do domínio.
 */
export function evaluateServerOperationPermission(
  input: ServerRbacCheckInput
): ServerRbacResult {
  if (input.isInitialBootstrap) {
    return { allowed: true };
  }

  if (!input.actorRole) {
    return {
      allowed: false,
      reason: 'Operador local não identificado ou sem perfil válido para esta operação.',
    };
  }

  if (input.actorStatus && input.actorStatus !== 'Ativo') {
    return {
      allowed: false,
      reason: 'Operador inativo não tem permissão para gravar alterações no servidor.',
    };
  }

  const module = getPermissionModuleForEntity(input.entity);
  const action = getPermissionActionForOperation(input.operation);

  if (!hasPermission(input.actorRole, module, action)) {
    return {
      allowed: false,
      reason: `Permissão negada no servidor: perfil "${input.actorRole}" não pode executar "${action}" em "${module}".`,
    };
  }

  return { allowed: true };
}

export function evaluateConflictResolutionPermission(
  actorRole: UserRole | null,
  actorStatus: string | null
): ServerRbacResult {
  if (!actorRole || (actorStatus && actorStatus !== 'Ativo')) {
    return {
      allowed: false,
      reason: 'Operador ativo obrigatório para resolver conflitos de sincronização.',
    };
  }
  if (!canResolveSyncConflict(actorRole)) {
    return {
      allowed: false,
      reason: `Apenas Administrador ou Gestor pode resolver conflitos de sincronização (perfil atual: ${actorRole}).`,
    };
  }
  return { allowed: true };
}

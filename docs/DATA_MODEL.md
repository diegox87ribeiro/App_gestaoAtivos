# Modelo de Dados — IMS (Etapa 1)

## 1. Campos comuns a toda entidade de negócio (`BaseEntity`)

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | `UUID v4` | Identificador imutável gerado via `crypto.randomUUID()`. |
| `createdAt` / `updatedAt` | `ISO 8601 UTC` | Data/hora do dispositivo (exibida como `dd/mm/aaaa`). |
| `createdBy` / `updatedBy` | `UUID` | Sempre preenchidos a partir da sessão ativa, nunca de formulários. |
| `version` | `number` | Inteiro iniciando em `1`, incrementado em `+1` a cada mutação. |
| `deletedAt` / `deletedBy` | `string \| null` | Nulos enquanto o registro está ativo; preenchidos na exclusão lógica. |
| `deviceId` | `UUID` | Gerado na primeira execução e mantido na store `settings`. |
| `syncStatus` | `SyncStatus` | Tipo completo (`synced`, `pending`, `syncing`, `failed`, `conflict`); na Etapa 1 sempre `pending`. |
| `isDemo` | `boolean` | Identifica registros de demonstração; exibe faixa fixa no topo enquanto ativos. |

## 2. Stores locais (IndexedDB / Dexie v1)

1. **`users`**: `fullName`, `employeeId` (único), `email` (único), `department`, `jobTitle`, `role`, `status` (`Ativo`/`Inativo`), `passwordHash`, `passwordSalt`, `iterations`.
2. **`equipment`**: `code` (único entre ativos), `tag`, `name`, `description`, `manufacturer`, `model`, `serialNumber`, `productionLine`, `sector`, `location`, `ipAddress`, `operatingSystem`, `status` (`Ativo`/`Inativo`/`Em manutenção`).
3. **`workOrders`**: `provisionalNumber` (`OT-L-<DEV>-0001`), `number` (`null` na Etapa 1), `title`, `description`, `interventionType`, `priority`, `requesterId`, `responsibleId`, `openedAt`, `plannedStart`, `plannedEnd`, `actualEnd`, `status`.
4. **`activities`**: `workOrderId` (obrigatório), `title`, `description`, `responsibleId`, `priority`, `status`, `plannedStart`, `plannedDeadline`, `actualStart`, `actualEnd`, `progress` (`0..100`).
5. **`subactivities`**: `activityId` (obrigatório, 1 nível), `title`, `description`, `responsibleId`, `status`, `plannedDeadline`, `progress` (`0..100`).
6. **`activityEquipment`**: `activityId`, `equipmentId`. Vínculo N:N independente da OT; remoção = exclusão lógica.
7. **`auditLogs`** (append-only): `id`, `userId`, `timestamp`, `entity`, `recordId`, `operation`, `before` (JSON), `after` (JSON), `justification`, `origin` (`local`), `operationId`.
8. **`syncQueue`**: `operationId` (UUID), `entity`, `recordId`, `operation`, `payload`, `baseVersion`, `userId`, `deviceId`, `createdAt`, `status` (`pending`), `attempts` (`0`).
9. **`settings`**: `deviceId`, `deviceShortCode`, `schemaVersion`, `workOrderCounter`, `sessionExpirationHours`, `session`, `persistentStorage`, `loginThrottle`.

## 3. Regras de negócio aplicadas em `src/domain/rules.ts` e serviços

1. Código do equipamento único entre ativos (`deletedAt === null`).
2. Atividade exige OT ativa; subatividade exige atividade ativa (sem órfãs).
3. Data final sempre maior ou igual à inicial (planejada e real).
4. Iniciar atividade preenche `actualStart` se vazio; concluir define `progress = 100` e `actualEnd` editável; reabrir concluída exige `Gestor` ou `Administrador` e justificativa obrigatória.
5. OT só pode ir para `Concluída` se todas as suas atividades ativas estiverem `Concluída` ou `Cancelada`; caso contrário bloqueia e lista as pendentes.
6. `Atrasada` (`plannedDeadline < hoje` e não concluída/cancelada) e `Próxima do vencimento` (`hoje <= plannedDeadline <= hoje + 7 dias`) são calculadas em tempo real, nunca gravadas.
7. Exclusão lógica somente por `Administrador` com justificativa obrigatória: excluir OT exclui em cascata atividades, subatividades e vínculos na mesma transação; excluir equipamento exibe atividades afetadas e remove vínculos logicamente na mesma transação.
8. Edição de múltiplos equipamentos grava apenas o diff (adicionados e removidos), sem recriar os inalterados.
9. Numeração provisória sequencial por dispositivo em transação atômica; `number` permanece nulo até a Etapa 3.

## 4. Ordem futura de sincronização e PostgreSQL

- Ordem de envio na Etapa 3: `users` / `equipment` / `workOrders` → `activities` → `subactivities` / `activityEquipment`.
- Espelho SQL de referência disponível em `database/migrations/0001_core.sql`.

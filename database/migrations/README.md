# Migrações PostgreSQL (Referência — Etapa 1)

Este diretório contém o esquema SQL versionado de referência para o banco PostgreSQL corporativo que será conectado a partir da **Etapa 3** (Sincronização e API).

> **Importante:** Na Etapa 1 o aplicativo opera **100% local via IndexedDB** e **não se conecta a nenhum PostgreSQL**. Este script não é executado automaticamente pelo aplicativo.

## Como aplicar no futuro (PostgreSQL 14+)

1. Crie o banco corporativo:
   ```bash
   createdb ims_production
   ```
2. Aplique a migração inicial:
   ```bash
   psql -d ims_production -v ON_ERROR_STOP=1 -f database/migrations/0001_core.sql
   ```
3. (Etapa 3) Popule os perfis base na tabela `roles` (`Administrador`, `Gestor`, `Técnico`, `Compras`, `Consulta`) e suas respectivas permissões em `role_permissions` espelhando `src/domain/permissions.ts`.

## Garantias estruturais incluídas em `0001_core.sql`

- Chaves primárias `UUID` (`pgcrypto`) em todas as tabelas de negócio.
- Colunas comuns (`version`, `created_at/by`, `updated_at/by`, `deleted_at/by`, `origin_device_id`).
- Chaves estrangeiras com `ON DELETE RESTRICT` (sem deleção física em cascata).
- Restrições `CHECK` para enumerações, progresso (`0..100`) e coerência de datas.
- Índices únicos parciais (`WHERE deleted_at IS NULL`) para `equipment.code`, `users.employee_id`, `users.email` e `(activity_id, equipment_id)`.
- `work_orders.number` único atribuído por `SEQUENCE` no servidor, preservando `provisional_number`.
- `audit_logs` somente inserção protegido por trigger bloqueando `UPDATE` e `DELETE`.
- `sync_operations.operation_id` com `UNIQUE` como base para idempotência na Etapa 3.

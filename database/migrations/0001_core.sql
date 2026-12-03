-- =============================================================================
-- IMS — Industrial Management System
-- Migration 0001_core.sql — Esquema PostgreSQL de referência (Etapa 1)
-- ATENÇÃO: Este script é referência arquitetural e NÃO é executado na Etapa 1.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Perfis e permissões (roles, role_permissions)
-- -----------------------------------------------------------------------------
CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_roles_code CHECK (
        code IN ('Administrador', 'Gestor', 'Técnico', 'Compras', 'Consulta')
    )
);

CREATE TABLE role_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    module VARCHAR(60) NOT NULL,
    action VARCHAR(60) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_role_permissions UNIQUE (role_id, module, action)
);

-- -----------------------------------------------------------------------------
-- 2. Usuários (users)
-- -----------------------------------------------------------------------------
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(180) NOT NULL,
    employee_id VARCHAR(60) NOT NULL,
    email VARCHAR(180) NOT NULL,
    department VARCHAR(120) NOT NULL DEFAULT '',
    job_title VARCHAR(120) NOT NULL DEFAULT '',
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'Ativo',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_iterations INTEGER NOT NULL CHECK (password_iterations >= 210000),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT chk_users_status CHECK (status IN ('Ativo', 'Inativo'))
);

CREATE UNIQUE INDEX uq_users_employee_id_active
    ON users (LOWER(employee_id))
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX uq_users_email_active
    ON users (LOWER(email))
    WHERE deleted_at IS NULL;

CREATE INDEX idx_users_role_id ON users (role_id);
CREATE INDEX idx_users_status ON users (status) WHERE deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- 3. Equipamentos (equipment)
-- -----------------------------------------------------------------------------
CREATE TABLE equipment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(80) NOT NULL,
    tag VARCHAR(100) NOT NULL DEFAULT '',
    name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    manufacturer VARCHAR(140) NOT NULL DEFAULT '',
    model VARCHAR(140) NOT NULL DEFAULT '',
    serial_number VARCHAR(140) NOT NULL DEFAULT '',
    production_line VARCHAR(120) NOT NULL DEFAULT '',
    sector VARCHAR(120) NOT NULL DEFAULT '',
    location VARCHAR(200) NOT NULL DEFAULT '',
    ip_address VARCHAR(64) NOT NULL DEFAULT '',
    operating_system VARCHAR(140) NOT NULL DEFAULT '',
    status VARCHAR(30) NOT NULL DEFAULT 'Ativo',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT chk_equipment_status CHECK (
        status IN ('Ativo', 'Inativo', 'Em manutenção')
    )
);

CREATE UNIQUE INDEX uq_equipment_code_active
    ON equipment (LOWER(code))
    WHERE deleted_at IS NULL;

CREATE INDEX idx_equipment_tag ON equipment (tag);
CREATE INDEX idx_equipment_name ON equipment (name);
CREATE INDEX idx_equipment_line_sector ON equipment (production_line, sector);
CREATE INDEX idx_equipment_status ON equipment (status) WHERE deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- 4. Ordens de trabalho (work_orders)
-- -----------------------------------------------------------------------------
CREATE SEQUENCE work_orders_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

CREATE TABLE work_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provisional_number VARCHAR(80) NOT NULL,
    number VARCHAR(40) UNIQUE DEFAULT (
        'OT-' || LPAD(nextval('work_orders_number_seq')::TEXT, 6, '0')
    ),
    title VARCHAR(240) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    intervention_type VARCHAR(80) NOT NULL,
    priority VARCHAR(20) NOT NULL,
    requester_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    responsible_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    planned_start TIMESTAMPTZ,
    planned_end TIMESTAMPTZ,
    actual_end TIMESTAMPTZ,
    status VARCHAR(30) NOT NULL DEFAULT 'Aberta',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT chk_work_orders_intervention_type CHECK (
        intervention_type IN (
            'Manutenção corretiva',
            'Manutenção preventiva',
            'Atualização de programação',
            'Instalação de componentes',
            'Melhoria de processo',
            'Desenvolvimento de novo modelo',
            'Modificação de equipamento',
            'Inspeção técnica',
            'Teste funcional',
            'Outros'
        )
    ),
    CONSTRAINT chk_work_orders_priority CHECK (
        priority IN ('Baixa', 'Média', 'Alta', 'Crítica')
    ),
    CONSTRAINT chk_work_orders_status CHECK (
        status IN ('Aberta', 'Em andamento', 'Concluída', 'Cancelada')
    ),
    CONSTRAINT chk_work_orders_planned_dates CHECK (
        planned_start IS NULL OR planned_end IS NULL OR planned_end >= planned_start
    ),
    CONSTRAINT chk_work_orders_actual_dates CHECK (
        actual_end IS NULL OR actual_end >= opened_at
    )
);

CREATE INDEX idx_work_orders_provisional ON work_orders (provisional_number);
CREATE INDEX idx_work_orders_requester_id ON work_orders (requester_id);
CREATE INDEX idx_work_orders_responsible_id ON work_orders (responsible_id);
CREATE INDEX idx_work_orders_status ON work_orders (status) WHERE deleted_at IS NULL;
CREATE INDEX idx_work_orders_priority ON work_orders (priority);
CREATE INDEX idx_work_orders_planned_end ON work_orders (planned_end);

-- -----------------------------------------------------------------------------
-- 5. Atividades (activities)
-- -----------------------------------------------------------------------------
CREATE TABLE activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_order_id UUID NOT NULL REFERENCES work_orders(id) ON DELETE RESTRICT,
    title VARCHAR(240) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    responsible_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    priority VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Pendente',
    planned_start TIMESTAMPTZ,
    planned_deadline TIMESTAMPTZ,
    actual_start TIMESTAMPTZ,
    actual_end TIMESTAMPTZ,
    progress SMALLINT NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT chk_activities_priority CHECK (
        priority IN ('Baixa', 'Média', 'Alta', 'Crítica')
    ),
    CONSTRAINT chk_activities_status CHECK (
        status IN ('Pendente', 'Em andamento', 'Concluída', 'Cancelada')
    ),
    CONSTRAINT chk_activities_progress CHECK (progress >= 0 AND progress <= 100),
    CONSTRAINT chk_activities_planned_dates CHECK (
        planned_start IS NULL OR planned_deadline IS NULL OR planned_deadline >= planned_start
    ),
    CONSTRAINT chk_activities_actual_dates CHECK (
        actual_start IS NULL OR actual_end IS NULL OR actual_end >= actual_start
    )
);

CREATE INDEX idx_activities_work_order_id ON activities (work_order_id);
CREATE INDEX idx_activities_responsible_id ON activities (responsible_id);
CREATE INDEX idx_activities_status ON activities (status) WHERE deleted_at IS NULL;
CREATE INDEX idx_activities_planned_deadline ON activities (planned_deadline);

-- -----------------------------------------------------------------------------
-- 6. Subatividades (subactivities)
-- -----------------------------------------------------------------------------
CREATE TABLE subactivities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE RESTRICT,
    title VARCHAR(240) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    responsible_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status VARCHAR(30) NOT NULL DEFAULT 'Pendente',
    planned_deadline TIMESTAMPTZ,
    progress SMALLINT NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT chk_subactivities_status CHECK (
        status IN ('Pendente', 'Em andamento', 'Concluída', 'Cancelada')
    ),
    CONSTRAINT chk_subactivities_progress CHECK (progress >= 0 AND progress <= 100)
);

CREATE INDEX idx_subactivities_activity_id ON subactivities (activity_id);
CREATE INDEX idx_subactivities_responsible_id ON subactivities (responsible_id);

-- -----------------------------------------------------------------------------
-- 7. Vínculo N:N Atividade <-> Equipamento (activity_equipment)
-- -----------------------------------------------------------------------------
CREATE TABLE activity_equipment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE RESTRICT,
    equipment_id UUID NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX uq_activity_equipment_active
    ON activity_equipment (activity_id, equipment_id)
    WHERE deleted_at IS NULL;

CREATE INDEX idx_activity_equipment_activity_id ON activity_equipment (activity_id);
CREATE INDEX idx_activity_equipment_equipment_id ON activity_equipment (equipment_id);

-- -----------------------------------------------------------------------------
-- 8. Auditoria somente inserção (audit_logs)
-- -----------------------------------------------------------------------------
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    entity VARCHAR(60) NOT NULL,
    record_id UUID NOT NULL,
    operation VARCHAR(30) NOT NULL,
    before_data JSONB,
    after_data JSONB,
    justification TEXT,
    origin VARCHAR(20) NOT NULL DEFAULT 'local',
    operation_id UUID NOT NULL,
    origin_device_id UUID NOT NULL,
    CONSTRAINT chk_audit_logs_operation CHECK (
        operation IN ('create', 'update', 'delete', 'status_change')
    ),
    CONSTRAINT chk_audit_logs_origin CHECK (origin IN ('local', 'server'))
);

CREATE INDEX idx_audit_logs_user_id ON audit_logs (user_id);
CREATE INDEX idx_audit_logs_entity_record ON audit_logs (entity, record_id);
CREATE INDEX idx_audit_logs_timestamp ON audit_logs (timestamp DESC);
CREATE INDEX idx_audit_logs_operation_id ON audit_logs (operation_id);

CREATE OR REPLACE FUNCTION prevent_audit_logs_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs é somente inserção (append-only): % não é permitido.', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_block_update_delete
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_mutation();

-- -----------------------------------------------------------------------------
-- 9. Operações de sincronização recebidas (sync_operations — idempotência)
-- -----------------------------------------------------------------------------
CREATE TABLE sync_operations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    operation_id UUID NOT NULL UNIQUE,
    entity VARCHAR(60) NOT NULL,
    record_id UUID NOT NULL,
    operation VARCHAR(30) NOT NULL,
    payload JSONB NOT NULL,
    base_version INTEGER NOT NULL CHECK (base_version >= 0),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    origin_device_id UUID NOT NULL,
    client_created_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    CONSTRAINT chk_sync_operations_operation CHECK (
        operation IN ('create', 'update', 'delete', 'status_change')
    ),
    CONSTRAINT chk_sync_operations_status CHECK (
        status IN ('synced', 'pending', 'syncing', 'failed', 'conflict')
    )
);

CREATE INDEX idx_sync_operations_entity_record ON sync_operations (entity, record_id);
CREATE INDEX idx_sync_operations_user_id ON sync_operations (user_id);
CREATE INDEX idx_sync_operations_device_id ON sync_operations (origin_device_id);

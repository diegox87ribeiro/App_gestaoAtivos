import { z } from 'zod';
import {
  ACTIVITY_STATUSES,
  EQUIPMENT_STATUSES,
  INTERVENTION_TYPES,
  PRIORITIES,
  USER_ROLES,
  USER_STATUSES,
  WORK_ORDER_STATUSES,
} from './enums';
import { isValidDateOrder } from './rules';

const optionalDateStr = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const setupAdminSchema = z
  .object({
    fullName: z.string().trim().min(3, 'Informe o nome completo (mínimo 3 caracteres).'),
    employeeId: z.string().trim().min(2, 'Informe a matrícula (mínimo 2 caracteres).'),
    email: z.string().trim().email('Informe um e-mail válido.'),
    department: z.string().trim().min(2, 'Informe o departamento.').default('Engenharia'),
    jobTitle: z.string().trim().min(2, 'Informe o cargo.').default('Administrador de Sistema'),
    password: z.string().min(8, 'A senha deve ter no mínimo 8 caracteres.'),
    confirmPassword: z.string().min(8, 'Confirme a senha.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'As senhas não conferem.',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Informe sua matrícula ou e-mail.'),
  password: z.string().min(1, 'Informe sua senha.'),
});

export const userCreateSchema = z.object({
  fullName: z.string().trim().min(3, 'Nome completo obrigatório (mínimo 3 caracteres).'),
  employeeId: z.string().trim().min(2, 'Matrícula obrigatória.'),
  email: z.string().trim().email('E-mail inválido.'),
  department: z.string().trim().min(1, 'Departamento obrigatório.'),
  jobTitle: z.string().trim().min(1, 'Cargo obrigatório.'),
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES).default('Ativo'),
  password: z.string().min(8, 'A senha deve ter no mínimo 8 caracteres.'),
});

export const userUpdateSchema = z.object({
  fullName: z.string().trim().min(3, 'Nome completo obrigatório (mínimo 3 caracteres).'),
  employeeId: z.string().trim().min(2, 'Matrícula obrigatória.'),
  email: z.string().trim().email('E-mail inválido.'),
  department: z.string().trim().min(1, 'Departamento obrigatório.'),
  jobTitle: z.string().trim().min(1, 'Cargo obrigatório.'),
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES),
});

export const resetPasswordSchema = z
  .object({
    newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres.'),
    confirmPassword: z.string().min(8, 'Confirme a nova senha.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'As senhas não conferem.',
    path: ['confirmPassword'],
  });

export const equipmentSchema = z.object({
  parentEquipmentId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  code: z.string().trim().min(2, 'Código obrigatório (mínimo 2 caracteres).'),
  tag: z.string().trim().default(''),
  name: z.string().trim().min(2, 'Nome do equipamento obrigatório.'),
  description: z.string().trim().default(''),
  manufacturer: z.string().trim().default(''),
  model: z.string().trim().default(''),
  serialNumber: z.string().trim().default(''),
  productionLine: z.string().trim().default(''),
  sector: z.string().trim().default(''),
  location: z.string().trim().default(''),
  ipAddress: z
    .string()
    .trim()
    .default('')
    .refine(
      (v) =>
        v === '' ||
        /^(\d{1,3}\.){3}\d{1,3}$/.test(v) ||
        /^[a-fA-F0-9:]+$/.test(v),
      'Endereço IP inválido.'
    ),
  operatingSystem: z.string().trim().default(''),
  status: z.enum(EQUIPMENT_STATUSES).default('Ativo'),
});

export const workOrderSchema = z
  .object({
    title: z.string().trim().min(3, 'Título da OT obrigatório (mínimo 3 caracteres).'),
    description: z.string().trim().default(''),
    interventionType: z.enum(INTERVENTION_TYPES),
    priority: z.enum(PRIORITIES),
    requesterId: z.string().trim().min(1, 'Selecione o solicitante.'),
    responsibleId: z.string().trim().min(1, 'Selecione o responsável.'),
    openedAt: optionalDateStr,
    plannedStart: optionalDateStr,
    plannedEnd: optionalDateStr,
    actualEnd: optionalDateStr,
    status: z.enum(WORK_ORDER_STATUSES).default('Aberta'),
  })
  .refine((data) => isValidDateOrder(data.plannedStart, data.plannedEnd), {
    message: 'A data final planejada deve ser maior ou igual ao início planejado.',
    path: ['plannedEnd'],
  })
  .refine((data) => isValidDateOrder(data.openedAt, data.actualEnd), {
    message: 'A data de encerramento real deve ser maior ou igual à abertura.',
    path: ['actualEnd'],
  });

export const activitySchema = z
  .object({
    workOrderId: z.string().trim().min(1, 'Selecione uma Ordem de Trabalho.'),
    title: z.string().trim().min(3, 'Título da atividade obrigatório (mínimo 3 caracteres).'),
    description: z.string().trim().default(''),
    responsibleId: z.string().trim().min(1, 'Selecione o responsável.'),
    priority: z.enum(PRIORITIES),
    status: z.enum(ACTIVITY_STATUSES).default('Pendente'),
    plannedStart: optionalDateStr,
    plannedDeadline: optionalDateStr,
    actualStart: optionalDateStr,
    actualEnd: optionalDateStr,
    progress: z.coerce.number().int().min(0, 'Mínimo 0%').max(100, 'Máximo 100%'),
    equipmentIds: z.array(z.string().uuid()).default([]),
    justification: z.string().trim().optional().nullable(),
  })
  .refine((data) => isValidDateOrder(data.plannedStart, data.plannedDeadline), {
    message: 'O prazo planejado deve ser maior ou igual ao início planejado.',
    path: ['plannedDeadline'],
  })
  .refine((data) => isValidDateOrder(data.actualStart, data.actualEnd), {
    message: 'A conclusão real deve ser maior ou igual ao início real.',
    path: ['actualEnd'],
  });

export const subactivitySchema = z.object({
  activityId: z.string().trim().min(1, 'Atividade pai obrigatória.'),
  title: z.string().trim().min(2, 'Título da subatividade obrigatório.'),
  description: z.string().trim().default(''),
  responsibleId: z.string().trim().min(1, 'Selecione o responsável.'),
  status: z.enum(ACTIVITY_STATUSES).default('Pendente'),
  plannedDeadline: optionalDateStr,
  progress: z.coerce.number().int().min(0, 'Mínimo 0%').max(100, 'Máximo 100%'),
});

export const justificationSchema = z.object({
  justification: z
    .string()
    .trim()
    .min(5, 'A justificativa é obrigatória (mínimo 5 caracteres).'),
});

export const sessionExpirationSchema = z.object({
  sessionExpirationHours: z.coerce
    .number()
    .int('Informe um número inteiro de horas.')
    .min(1, 'Mínimo de 1 hora.')
    .max(168, 'Máximo de 168 horas (7 dias).'),
});

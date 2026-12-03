import React from 'react';
import { ArrowRight, Check, Lock, ShieldCheck } from 'lucide-react';
import { USER_ROLES } from '../../domain/enums';
import { canReopenCompletedActivity, hasPermission } from '../../domain/permissions';

interface TransitionRow {
  from: string;
  to: string;
  action: string;
  effect: string;
  guard: string;
}

const WORK_ORDER_TRANSITION_ROWS: readonly TransitionRow[] = [
  {
    from: 'Aberta',
    to: 'Em andamento',
    action: 'Iniciar execução',
    effect: 'Atualiza status da OT com registro em auditoria e fila local.',
    guard: 'Perfis Administrador ou Gestor.',
  },
  {
    from: 'Em andamento',
    to: 'Concluída',
    action: 'Concluir OT',
    effect: 'Define conclusão real (se vazia) e encerra a ordem.',
    guard: 'Regra 5: bloqueada enquanto houver atividade ativa Pendente ou Em andamento.',
  },
  {
    from: 'Aberta / Em andamento',
    to: 'Cancelada',
    action: 'Cancelar OT',
    effect: 'Mantém registro no banco local com histórico preservado.',
    guard: 'Perfis Administrador ou Gestor.',
  },
  {
    from: 'Concluída / Cancelada',
    to: 'Em andamento / Aberta',
    action: 'Reabrir / Reativar OT',
    effect: 'Retoma o fluxo operacional com incremento de versão.',
    guard: 'Perfis Administrador ou Gestor.',
  },
];

const ACTIVITY_TRANSITION_ROWS: readonly TransitionRow[] = [
  {
    from: 'Pendente',
    to: 'Em andamento',
    action: 'Iniciar',
    effect: 'Regra 4: preenche automaticamente o início real (actualStart) se vazio.',
    guard: 'Administrador, Gestor ou Técnico.',
  },
  {
    from: 'Em andamento',
    to: 'Concluída',
    action: 'Concluir 100%',
    effect: 'Regra 4: define progresso = 100% e preenche conclusão real (actualEnd).',
    guard: 'Administrador, Gestor ou Técnico.',
  },
  {
    from: 'Concluída',
    to: 'Em andamento',
    action: 'Reabrir',
    effect: 'Retorna progresso para 50% (se 100%) e registra justificativa na auditoria.',
    guard: 'Regra 4: exclusivo para Administrador ou Gestor + justificativa obrigatória.',
  },
  {
    from: 'Pendente / Em andamento',
    to: 'Cancelada',
    action: 'Cancelar',
    effect: 'Retira a atividade do bloqueio de conclusão da OT pai.',
    guard: 'Administrador, Gestor ou Técnico.',
  },
];

const StateFlowBar: React.FC<{
  title: string;
  subtitle: string;
  steps: ReadonlyArray<{ label: string; detail: string }>;
  branchLabel: string;
}> = ({ title, subtitle, steps, branchLabel }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
    <div>
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
    </div>

    <div className="flex flex-col gap-3 md:flex-row md:items-stretch">
      {steps.map((step, idx) => (
        <React.Fragment key={step.label}>
          <div className="flex-1 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="font-mono text-[11px] font-semibold text-[#0E5A6D] tabular-nums">
              0{idx + 1}. Etapa
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">{step.label}</p>
            <p className="mt-1 text-xs text-slate-600">{step.detail}</p>
          </div>
          {idx < steps.length - 1 && (
            <div className="flex items-center justify-center text-slate-400">
              <ArrowRight className="h-4 w-4 rotate-90 md:rotate-0" aria-hidden="true" />
            </div>
          )}
        </React.Fragment>
      ))}
    </div>

    <p className="text-xs text-slate-500">
      Desvio lateral auditado: <span className="font-medium text-slate-700">{branchLabel}</span>
    </p>
  </section>
);

export const WorkflowRulesDiagram: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <StateFlowBar
          title="Fluxo de Ordens de Trabalho (OT)"
          subtitle="Ciclo de vida gerencial com numeração provisória sequencial e trava de encerramento."
          steps={[
            {
              label: 'Aberta',
              detail: 'OT criada com numeração local (OT-L-XXXX-0001) e planejamento.',
            },
            {
              label: 'Em andamento',
              detail: 'Execução iniciada com progresso médio das atividades ativas.',
            },
            {
              label: 'Concluída',
              detail: 'Permitida somente quando 100% das atividades estiverem encerradas.',
            },
          ]}
          branchLabel="Cancelada (pode ser reativada para Aberta por Gestor ou Administrador)"
        />

        <StateFlowBar
          title="Fluxo de Atividades"
          subtitle="Execução técnica vinculada a múltiplos equipamentos (N:N) e subatividades."
          steps={[
            {
              label: 'Pendente',
              detail: 'Alocada na OT com prazo planejado e equipamentos vinculados.',
            },
            {
              label: 'Em andamento',
              detail: 'Preenche início real automaticamente e acompanha progresso (%).',
            },
            {
              label: 'Concluída',
              detail: 'Define 100% e data real. Reabertura exige Gestor/Admin + justificativa.',
            },
          ]}
          branchLabel="Cancelada (não bloqueia o encerramento da Ordem de Trabalho pai)"
        />
      </div>

      {/* Tabelas de transições */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Transições de Ordens de Trabalho
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Transição</th>
                  <th className="px-4 py-2.5 font-semibold">Efeito automático</th>
                  <th className="px-4 py-2.5 font-semibold">Regra / Guarda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {WORK_ORDER_TRANSITION_ROWS.map((row) => (
                  <tr key={`${row.from}-${row.to}`}>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                      <span>{row.from}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="text-[#0E5A6D]">{row.to}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.effect}</td>
                    <td className="px-4 py-3 text-slate-700">{row.guard}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Transições de Atividades</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Transição</th>
                  <th className="px-4 py-2.5 font-semibold">Efeito automático</th>
                  <th className="px-4 py-2.5 font-semibold">Regra / Guarda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ACTIVITY_TRANSITION_ROWS.map((row) => (
                  <tr key={`${row.from}-${row.to}`}>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                      <span>{row.from}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="text-[#0E5A6D]">{row.to}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.effect}</td>
                    <td className="px-4 py-3 text-slate-700">{row.guard}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Matriz RBAC aplicada ao Workflow */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Permissões do Workflow por perfil
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Aplicadas na camada de serviços (commitChange atômico + auditoria + fila local).
            </p>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-[#0E5A6D]" aria-hidden="true" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-4 py-2.5 font-semibold">Perfil</th>
                <th className="px-4 py-2.5 font-semibold">Visualizar quadro</th>
                <th className="px-4 py-2.5 font-semibold">Transicionar OTs</th>
                <th className="px-4 py-2.5 font-semibold">Transicionar Atividades</th>
                <th className="px-4 py-2.5 font-semibold">Reabrir Atividade Concluída</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {USER_ROLES.map((role) => {
                const canWo = hasPermission(role, 'workOrders', 'edit');
                const canAct = hasPermission(role, 'activities', 'edit');
                const canReopen = canReopenCompletedActivity(role);
                return (
                  <tr key={role}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{role}</td>
                    <td className="px-4 py-3 text-emerald-700">
                      <span className="inline-flex items-center gap-1">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Permitido
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {canWo ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Permitido
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Somente leitura
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canAct ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Permitido
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Somente leitura
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canReopen ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Com justificativa
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Bloqueado
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

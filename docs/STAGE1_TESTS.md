# Testes e Critérios de Aceite — IMS (Etapa 1)

## 1. Testes automatizados (Vitest)

Execute toda a suíte automatizada com:

```bash
npm test
```

Cobertura implementada em `tests/stage1.test.ts`:

1. Atomicidade de `commitChange` (falha antes da auditoria ou da fila reverte toda a transação — nada é gravado).
2. Garantia de que toda escrita gera simultaneamente registro, auditoria (`auditLogs`) e item na fila (`syncQueue`).
3. Matriz completa de permissões por perfil (`Administrador`, `Gestor`, `Técnico`, `Compras`, `Consulta`) e módulo/operação.
4. Regras de negócio: ordem de datas, bloqueio de conclusão de OT com atividades pendentes, cálculo de atraso, vencimento próximo e reabertura de atividade concluída.
5. Exclusão lógica: registro ocultado das listas ativas, preservado na auditoria, cascata transacional em OT (atividades + subatividades + vínculos) e em equipamento (vínculos).
6. Seleção múltipla de equipamentos: persistência ao editar e gravação estrita de diferenças (sem recriar vínculos inalterados).
7. Hash e verificação de senha PBKDF2-SHA-256 (≥ 210.000 iterações) e expiração absoluta de sessão.
8. Numeração provisória sequencial de OTs sem duplicidade em criações consecutivas (`number` sempre `null`).
9. Carga demonstrativa idempotente (executar duas vezes não duplica) e remoção lógica auditada.

## 2. Roteiro manual de aceite (Seção 12)

Para validar completamente o comportamento PWA e offline, execute em build local (`npm run build && npm run preview`) ou em ambiente HTTPS publicado:

1. **Configuração inicial:** Abrir com internet, criar o primeiro Administrador na tela de setup e entrar. Em **Configurações**, verificar o estado de `navigator.storage.persist()` e a estimativa de uso.
2. **Criação manual do fluxo vertical (sem usar carregador demo):**
   - Cadastrar equipamentos `MQ-001`, `MQ-002` e `MQ-003`.
   - Criar a OT `OT-TESTE-001 — Atualização de modelos industriais`.
   - Criar `AT-001` vinculada a `MQ-001`, `AT-002` vinculada a `MQ-002` e `MQ-003`, e `AT-003` vinculada a `MQ-001`, `MQ-002` e `MQ-003`.
3. **Dashboard:** Conferir `3` equipamentos ativos, `1` OT aberta e `3` atividades.
4. **Modo offline:** Ativar modo avião ou DevTools → Network → Offline. Confirmar mudança do indicador no cabeçalho para **Offline**.
5. **Operações offline:** Criar `AT-004`; trocar o responsável de `AT-002`; adicionar uma subatividade a `AT-001`; atualizar progresso de `AT-003` para `50%`. Confirmar aumento do contador de operações pendentes.
6. **Navegação reversa por equipamento:** Abrir a página individual de `MQ-002` e confirmar exibição navegável de `AT-002` e `AT-003`.
7. **Fechar e reabrir offline:** Fechar totalmente o navegador (ou PWA instalado) e reabrir ainda offline. Confirmar que o app abre, a sessão permanece válida e todos os dados estão presentes.
8. **Recarga forçada offline:** Executar Hard Reload (`Ctrl+Shift+R`) offline e confirmar carregamento do app shell pelo Service Worker.
9. **Auditoria:** Abrir **Histórico**, inspecionar operações e confirmar usuário, data/hora e valores Antes e Depois legíveis.
10. **Exclusão lógica:** Como Administrador, excluir logicamente `AT-004` informando justificativa. Confirmar desaparecimento das listas ativas e permanência no Histórico.
11. **Perfis de acesso:** Criar usuários `Consulta` e `Técnico` em **Usuários**, sair e testar: `Consulta` não vê ações de criar/editar nem Histórico/Usuários; `Técnico` pode criar equipamento/atividade, mas não pode criar OT.
12. **Reconexão:** Restaurar a internet. Confirmar que o indicador muda para **Online**, o contador de pendentes permanece igual e nada aparece como “Sincronizado”.
13. **Integridade final:** Conferir ausência de perdas ou duplicidades, integridade dos vínculos OT ↔ atividade ↔ equipamento e correspondência entre escritas realizadas e operações registradas na fila local.

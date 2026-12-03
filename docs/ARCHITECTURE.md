# Arquitetura — IMS (Etapa 1: Fundação)

## 1. Camadas e separação de responsabilidades

```
Interface (src/features, src/components)
        │  (nunca acessa Dexie diretamente)
        ▼
Serviços (src/services)  ──►  Domínio puro (src/domain — sem React/Dexie)
        │
        ▼
Persistência (src/data: db.ts, repositories.ts, commitChange.ts)
        │
        ▼
IndexedDB (Dexie v1)
```

### Regras arquiteturais aplicadas

1. **Zero acesso direto ao Dexie em componentes:** todas as leituras reativas (`useLiveQuery`) e mutações passam por `src/services/`.
2. **Escrita atômica única (`commitChange` / `commitChangeBatch`):** toda criação, atualização, mudança de status e exclusão lógica ocorre dentro de uma única transação `rw` do Dexie gravando simultaneamente:
   - `(a)` o registro na store da entidade;
   - `(b)` a entrada append-only em `auditLogs` (`origin: 'local'`);
   - `(c)` a operação pendente em `syncQueue` (`status: 'pending'`, `attempts: 0`).
   Se qualquer uma dessas etapas falhar, a transação inteira é revertida.
3. **Interfaces preparadas para a Etapa 3:**
   - `AuthProvider` (`src/services/AuthProvider.ts`): implementação atual `LocalAuthProvider`. Poderá ser substituída por `RemoteAuthProvider` sem alterar os fluxos de UI.
   - `SyncProvider` (`src/sync/SyncProvider.ts`): implementação atual `LocalOnlySyncProvider` (somente leitura da fila local, sempre informando `"Sincronização ainda não habilitada nesta versão"`).
4. **Domínio desacoplado (`src/domain/`):** tipos, enumerações, matriz de permissões (`permissions.ts`), regras de negócio (`rules.ts`) e validações Zod (`schemas.ts`) sem nenhuma dependência de React.

## 2. Estrutura de diretórios

- `src/app/` — `AuthContext.tsx`, `router.tsx` (rotas com guarda de permissão).
- `src/components/ui/` — Modais, toasts, estados vazio/carregamento/erro, seções recolhíveis, indicadores semânticos de status.
- `src/components/layout/` — `AppShell.tsx` (sidebar recolhível, barra inferior mobile, cabeçalho com pesquisa global, conectividade e fila), `PendingQueueModal.tsx`.
- `src/components/shared/` — `EquipmentMultiSelect.tsx`.
- `src/features/` — `auth`, `dashboard`, `equipment`, `work-orders`, `activities`, `history`, `users`, `settings`.
- `src/domain/` — `enums.ts`, `types.ts`, `permissions.ts`, `rules.ts`, `schemas.ts`.
- `src/services/` — `crypto.ts`, `AuthProvider.ts`, `EquipmentService.ts`, `WorkOrderService.ts`, `ActivityService.ts`, `UserService.ts`, `AuditService.ts`, `DashboardService.ts`, `queries.ts`.
- `src/data/` — `db.ts`, `commitChange.ts`, `repositories.ts`, `seed.ts`.
- `src/sync/` — `SyncProvider.ts`, `LocalOnlySyncProvider.ts`, `useOnlineStatus.ts`.
- `src/pwa/` — `registerSW.ts`, `usePWAInstall.ts`, `PWAInstallButton.tsx`.
- `database/migrations/` — `0001_core.sql` e `README.md`.
- `tests/` — Suíte automatizada Vitest com `fake-indexeddb`.

## 3. Riscos e limitações conhecidas na Etapa 1

- **Stack React:** o template base utiliza React 19 (compatível com React 18, `react-router-dom`, `dexie-react-hooks` e `vite-plugin-pwa`).
- **Autenticação local:** senhas usam PBKDF2-SHA-256 (210.000 iterações) com salt individual via Web Crypto API. Como o banco reside no navegador do usuário, a proteção destina-se à identificação operacional e aplicação de perfis locais — não substitui autenticação de servidor.
- **Web Crypto API (`crypto.subtle`):** exige contexto seguro (`https://` ou `http://localhost`). Em IP de rede local sem HTTPS, navegadores bloqueiam `crypto.subtle`.
- **Service Worker em ambientes de preview/iframe:** o preview do AI Studio pode restringir o registro ou controle de Service Worker. O teste definitivo de hard reload offline deve ser feito em build publicado (`npm run build && npm run preview` ou HTTPS).
- **Armazenamento persistente (`navigator.storage.persist()`):** a concessão depende da heurística do navegador (instalação como PWA ou engajamento do site). O app exibe claramente se foi concedido ou permanece em modo melhor esforço.
- **Relógio do dispositivo:** timestamps (`createdAt`, `updatedAt`, `openedAt`, `actualStart`, `actualEnd`) usam o relógio local do dispositivo; na Etapa 3 o servidor registrará horários oficiais.

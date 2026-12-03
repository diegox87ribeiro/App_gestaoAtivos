# IMS — Industrial Management System (Etapa 1: Fundação)

Plataforma PWA offline-first de gestão técnica industrial (equipamentos, ordens de trabalho, atividades e subatividades, auditoria e fila local).

## Escopo entregue na Etapa 1

- **100% local no dispositivo** via **IndexedDB (Dexie)** com versionamento de esquema (`v1`).
- **Nenhum servidor, API ou PostgreSQL em execução** (e nenhuma simulação deles).
- **Zero recursos externos em tempo de execução** (sem CDNs de fontes, ícones ou scripts; fontes do sistema e ícones empacotados no build).
- **Autenticação local (Web Crypto PBKDF2-SHA-256, 210.000 iterações)** com configuração inicial do primeiro Administrador, expiração absoluta configurável (padrão 12h), bloqueio progressivo após 5 falhas e matriz de permissões por perfil (`Administrador`, `Gestor`, `Técnico`, `Compras`, `Consulta`).
- **Escrita atômica única (`commitChange`)**: toda gravação de negócio grava em uma única transação Dexie o registro, a auditoria (`auditLogs`) e a operação pendente (`syncQueue`).
- **Módulos ativos (8)**: Dashboard, Equipamentos, Ordens de Trabalho, Atividades/Subatividades (com `EquipmentMultiSelect`), Workflow Operacional (Kanban/Pipeline com regras de reabertura e bloqueio), Histórico (somente leitura), Usuários e Configurações.
- **Módulos futuros (7)**: exibidos no menu apenas como entradas desabilitadas (`aria-disabled="true"`) com selo da etapa (Etapas 4, 5 e 6).
- **Esquema PostgreSQL de referência**: `database/migrations/0001_core.sql`.

## Como rodar localmente

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`.

## Como rodar os testes automatizados (Vitest)

```bash
npm test
```

Para verificação de tipos TypeScript (modo `strict`):

```bash
npm run lint
```

## Como gerar build e testar PWA / Offline

```bash
npm run build
npm run preview
```

> **Nota sobre o Service Worker no preview do AI Studio:** ambientes em iframe ou proxy podem restringir o registro do Service Worker ou `navigator.storage.persist()`. Para validação completa de PWA instalado e recarga forçada offline, execute `npm run build && npm run preview` em `localhost` ou publique em HTTPS.

## Build automático de APK Android (GitHub Actions + Capacitor 9)

O workflow `.github/workflows/build-android-apk.yml` gera automaticamente `app-debug.apk` (Node 24, Java 21, Android SDK, Gradle 9 e Capacitor 9) a cada push em `main`/`master`, tag `v*` ou execução manual.

Para preparar o projeto Android localmente (requer Node.js 24+):

```bash
npm run android:prepare
```

## Documentação técnica

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Camadas, interfaces substituíveis e limitações conhecidas.
- [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) — Modelo local IndexedDB, regras de negócio e mapeamento PostgreSQL.
- [`docs/STAGE1_TESTS.md`](docs/STAGE1_TESTS.md) — Roteiro manual de aceite (Seção 12) e cobertura Vitest.
- [`docs/ANDROID_APK_BUILD.md`](docs/ANDROID_APK_BUILD.md) — Pipeline GitHub Actions para compilação automática do APK Android.
- [`database/migrations/README.md`](database/migrations/README.md) — Esquema PostgreSQL de referência.

# Build Automático de APK Android via GitHub Actions

O repositório está configurado com **Capacitor** (`capacitor.config.json`) e o workflow **`.github/workflows/build-android-apk.yml`** para compilar automaticamente o IMS e disponibilizar o arquivo `.apk` para download.

## Como funciona

A cada `push` nas branches `main` ou `master` (ou acionamento manual), o GitHub Actions executa automaticamente:

1. Validação TypeScript (`npm run lint`) e testes automatizados (`npm test`).
2. Build de produção Vite/PWA (`npm run build`).
3. Geração do projeto Android com Capacitor (`npx cap add android && npx cap sync android`) com esquema `https://localhost` (garantindo funcionamento offline completo de IndexedDB e Web Crypto PBKDF2-SHA-256).
4. Aplicação dos ícones e cores do IMS (`scripts/configure-android-app.mjs`).
5. Compilação do APK via Gradle (`assembleDebug` e, quando solicitado ou em tags `v*`, `assembleRelease`).
6. Publicação do `.apk` na aba **Actions → Artifacts** (retenção de 30 dias) e, ao criar uma tag `v*`, anexado automaticamente em **Releases**.

## Como baixar o APK no GitHub

### Opção 1 — Pelo histórico de builds (Actions)
1. Envie o código para o seu repositório no GitHub (`main` ou `master`).
2. Abra a aba **Actions** → clique em **Build Android APK (IMS Industrial)**.
3. Para disparar manualmente a qualquer momento, clique em **Run workflow**.
4. Ao concluir o build, role até a seção **Artifacts** na parte inferior e clique em **`IMS-Industrial-APK-v...`** para baixar o `.zip` contendo o arquivo `.apk`.

### Opção 2 — Pela aba Releases (recomendado para distribuição interna)
Crie e envie uma tag semântica:

```bash
git tag v1.0.0
git push origin v1.0.0
```

O workflow criará automaticamente uma Release em **Releases** com o arquivo `.apk` pronto para download direto.

## Assinatura opcional de Release (produção / Play Store)

O APK `debug` já funciona para instalação direta em dispositivos Android. Caso queira gerar APK `release` assinado com sua própria chave, configure estes 4 segredos em **Settings → Secrets and variables → Actions**:

| Secret | Descrição |
| :--- | :--- |
| `ANDROID_KEYSTORE_BASE64` | Arquivo `.jks` codificado em base64 (`base64 -w 0 release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | Senha do keystore |
| `ANDROID_KEY_ALIAS` | Alias da chave |
| `ANDROID_KEY_PASSWORD` | Senha da chave |

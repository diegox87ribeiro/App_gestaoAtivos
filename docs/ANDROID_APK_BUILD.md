# Build Automático de APK Debug via GitHub Actions

O repositório utiliza **Capacitor 9** (`capacitor.config.json`) e o workflow **`.github/workflows/build-android-apk.yml`** (`Gerar APK Debug (IMS Industrial)`) rodando em `ubuntu-24.04` com **Node.js 24** (`actions/setup-node@v6`), **Java 21** (`actions/setup-java@v5`), Android SDK nativo do runner e **Gradle 9.8.2** (`gradle/actions/setup-gradle@v6`, compatível com o Android Gradle Plugin `9.4.1` do Capacitor 9).

## Etapas executadas automaticamente

A cada `push` em `main`/`master`, envio de tag `v*` ou acionamento manual (**Run workflow**):

1. Valida tipos (`npm run lint`) e executa a suíte de testes (`npm test`).
2. Executa `npm run android:prepare` (compila `dist/` com Vite 8, gera/sincroniza `android/` via Capacitor 9 com `androidScheme: "https"` e aplica ícones, tema `#0E5A6D` e `versionCode` sequencial).
3. Restaura opcionalmente `debug.keystore` a partir de `debug.keystore.base64` (caso presente na raiz do repositório).
4. Compila `gradle :app:assembleDebug --no-daemon` com Gradle 9.8.2 + AGP 9.4.1 (target/compile SDK 37, min SDK 26).
5. Disponibiliza `android/app/build/outputs/apk/debug/app-debug.apk` no artefato **`ims-industrial-debug-apk`** (`actions/upload-artifact@v6`) por 30 dias e anexa automaticamente na aba **Releases** ao enviar uma tag `v*`.

## Como baixar o APK

1. Envie o repositório para o GitHub (`main` ou `master`).
2. Abra a aba **Actions → Gerar APK Debug (IMS Industrial)** (ou clique em **Run workflow**).
3. Ao finalizar, baixe o artefato **`ims-industrial-debug-apk`** em **Artifacts** e instale o arquivo `app-debug.apk` no dispositivo Android.

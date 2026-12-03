# Build Automático de APK Debug via GitHub Actions

O repositório utiliza **Capacitor** (`capacitor.config.json`) e o workflow **`.github/workflows/build-android-apk.yml`** (`Gerar APK Debug (IMS Industrial)`) rodando em `ubuntu-24.04` com Java 21, Android SDK nativo do runner e `gradle/actions/setup-gradle@v6`.

## Etapas executadas automaticamente

A cada `push` em `main`/`master`, envio de tag `v*` ou acionamento manual (**Run workflow**):

1. Valida tipos (`npm run lint`) e executa a suíte de testes (`npm test`).
2. Executa `npm run android:prepare` (compila `dist/` com Vite, gera/sincroniza `android/` via Capacitor com `androidScheme: "https"` e aplica ícones, tema `#0E5A6D` e `versionCode` sequencial).
3. Restaura opcionalmente `debug.keystore` a partir de `debug.keystore.base64` (caso presente na raiz do repositório).
4. Compila `./gradlew :app:assembleDebug --no-daemon` (usando o Gradle Wrapper compatível com o Android Gradle Plugin do Capacitor).
5. Disponibiliza `android/app/build/outputs/apk/debug/app-debug.apk` no artefato **`ims-industrial-debug-apk`** por 30 dias (e anexa automaticamente na aba **Releases** ao enviar uma tag `v*`).

## Como baixar o APK

1. Envie o repositório para o GitHub (`main` ou `master`).
2. Abra a aba **Actions → Gerar APK Debug (IMS Industrial)** (ou clique em **Run workflow**).
3. Ao finalizar, baixe o artefato **`ims-industrial-debug-apk`** em **Artifacts** e instale o arquivo `app-debug.apk` no dispositivo Android.

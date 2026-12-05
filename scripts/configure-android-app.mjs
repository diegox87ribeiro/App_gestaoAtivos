import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
const buildGradleGroovy = path.join(androidDir, 'app', 'build.gradle');
const buildGradleKts = path.join(androidDir, 'app', 'build.gradle.kts');
const stylesXmlPath = path.join(resDir, 'values', 'styles.xml');
const colorsXmlPath = path.join(resDir, 'values', 'colors.xml');
const launcherBgXmlPath = path.join(resDir, 'values', 'ic_launcher_background.xml');

if (!fs.existsSync(androidDir)) {
  console.error('Diretório android/ não encontrado. Execute "npx cap add android" antes.');
  process.exit(1);
}

// 1. Atualiza versionCode e versionName no app/build.gradle (ou .kts) e garante compatibilidade AGP 9
const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER ?? '1', 10);
const versionCode = Number.isFinite(runNumber) && runNumber > 0 ? runNumber : 1;
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const rawTag = (process.env.GITHUB_REF_NAME ?? '').trim();
const versionName = rawTag.startsWith('v')
  ? rawTag.slice(1)
  : pkg.version && pkg.version !== '0.0.0'
    ? pkg.version
    : `1.0.${versionCode}`;

const activeBuildGradle = fs.existsSync(buildGradleGroovy)
  ? buildGradleGroovy
  : fs.existsSync(buildGradleKts)
    ? buildGradleKts
    : null;

if (activeBuildGradle) {
  let gradle = fs.readFileSync(activeBuildGradle, 'utf8');
  if (activeBuildGradle.endsWith('.kts')) {
    gradle = gradle.replace(/versionCode\s*=\s*\d+/, `versionCode = ${versionCode}`);
    gradle = gradle.replace(/versionName\s*=\s*"[^"]+"/, `versionName = "${versionName}"`);
  } else {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
  }
  // AGP 9 removeu proguard-android.txt; converte defensivamente para proguard-android-optimize.txt
  gradle = gradle.replaceAll('proguard-android.txt', 'proguard-android-optimize.txt');
  fs.writeFileSync(activeBuildGradle, gradle, 'utf8');
  console.log(`Android ${path.basename(activeBuildGradle)} atualizado: versionCode=${versionCode}, versionName="${versionName}"`);
}

// 2. Aplica os ícones locais do IMS (public/pwa-512x512.png e public/pwa-192x192.png) nos diretórios mipmap
const icon512 = path.join(rootDir, 'public', 'pwa-512x512.png');
const icon192 = path.join(rootDir, 'public', 'pwa-192x192.png');

if (fs.existsSync(icon512) && fs.existsSync(resDir)) {
  const mipmapDirs = [
    { dir: 'mipmap-mdpi', src: fs.existsSync(icon192) ? icon192 : icon512 },
    { dir: 'mipmap-hdpi', src: fs.existsSync(icon192) ? icon192 : icon512 },
    { dir: 'mipmap-xhdpi', src: icon512 },
    { dir: 'mipmap-xxhdpi', src: icon512 },
    { dir: 'mipmap-xxxhdpi', src: icon512 },
  ];

  for (const { dir, src } of mipmapDirs) {
    const targetDir = path.join(resDir, dir);
    if (!fs.existsSync(targetDir)) continue;
    for (const fileName of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const dest = path.join(targetDir, fileName);
      if (fs.existsSync(dest)) {
        fs.copyFileSync(src, dest);
      }
    }
  }

  // Remove ícones adaptativos XML padrão se existirem para exibir o PNG IMS diretamente com nitidez
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  if (fs.existsSync(anydpiDir)) {
    fs.rmSync(anydpiDir, { recursive: true, force: true });
  }
  console.log('Ícones IMS aplicados em android/app/src/main/res/mipmap-*.');
}

// 3. Configura cores de tema IMS (#0E5A6D) sem duplicar ic_launcher_background.xml
if (fs.existsSync(path.dirname(colorsXmlPath))) {
  const colorsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#0E5A6D</color>
    <color name="colorPrimaryDark">#0B4A5B</color>
    <color name="colorAccent">#0E5A6D</color>
</resources>
`;
  fs.writeFileSync(colorsXmlPath, colorsXml, 'utf8');

  const launcherBgXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0E5A6D</color>
</resources>
`;
  fs.writeFileSync(launcherBgXmlPath, launcherBgXml, 'utf8');
}

if (fs.existsSync(stylesXmlPath)) {
  const styles = fs.readFileSync(stylesXmlPath, 'utf8');
  if (!styles.includes('android:statusBarColor')) {
    const updated = styles.replace(
      /(<style name="AppTheme\.NoActionBar"[^>]*>)/,
      '$1\n        <item name="android:statusBarColor">#0E5A6D</item>'
    );
    fs.writeFileSync(stylesXmlPath, updated, 'utf8');
  }
}

// 4. Garante permissão de câmera e gravação em Downloads (Android <= 9) no AndroidManifest.xml
const manifestXmlPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestXmlPath)) {
  let manifest = fs.readFileSync(manifestXmlPath, 'utf8');
  const additions = [];
  if (!manifest.includes('android.permission.CAMERA')) {
    additions.push('    <uses-permission android:name="android.permission.CAMERA" />');
  }
  if (!manifest.includes('android.hardware.camera')) {
    additions.push(
      '    <uses-feature android:name="android.hardware.camera" android:required="false" />'
    );
  }
  if (!manifest.includes('android.permission.WRITE_EXTERNAL_STORAGE')) {
    additions.push(
      '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />'
    );
  }
  if (additions.length > 0 && manifest.includes('<application')) {
    manifest = manifest.replace('<application', `${additions.join('\n')}\n\n    <application`);
    fs.writeFileSync(manifestXmlPath, manifest, 'utf8');
    console.log('Permissões de câmera e armazenamento adicionadas ao AndroidManifest.xml.');
  }
}

// 5. Injeta ponte nativa MediaStore.Downloads (IMSAndroidDownloads) na MainActivity.java para salvar PDF/CSV/JSON diretamente na pasta Downloads pública (Android 10-15 sem popup de permissão)
const mainActivityJavaPath = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'java',
  'com',
  'ims',
  'industrial',
  'MainActivity.java'
);
if (fs.existsSync(mainActivityJavaPath)) {
  const mainActivitySource = `package com.ims.industrial;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new IMSDownloadsBridge(), "IMSAndroidDownloads");
        }
    }

    public class IMSDownloadsBridge {
        @JavascriptInterface
        public String saveToDownloads(String base64Data, String fileName, String mimeType) {
            JSONObject response = new JSONObject();
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                String safeName = fileName.replaceAll("[\\\\\\\\/:*?\\"<>|]", "_");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType != null && !mimeType.isEmpty() ? mimeType : "application/octet-stream");
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new IllegalStateException("Falha ao criar arquivo em MediaStore.Downloads");
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            throw new IllegalStateException("Fluxo de saída indisponível");
                        }
                        out.write(bytes);
                        out.flush();
                    }
                    response.put("ok", true);
                    response.put("uri", uri.toString());
                } else {
                    File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!downloadsDir.exists()) {
                        downloadsDir.mkdirs();
                    }
                    File outFile = new File(downloadsDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    response.put("ok", true);
                    response.put("uri", Uri.fromFile(outFile).toString());
                }
            } catch (Exception e) {
                try {
                    response.put("ok", false);
                    response.put("error", e.getMessage());
                } catch (Exception ignored) {
                }
            }
            return response.toString();
        }
    }
}
`;
  fs.writeFileSync(mainActivityJavaPath, mainActivitySource, 'utf8');
  console.log('Ponte nativa IMSAndroidDownloads (MediaStore.Downloads) configurada em MainActivity.java.');
}

console.log('Configuração Android do IMS concluída com sucesso.');

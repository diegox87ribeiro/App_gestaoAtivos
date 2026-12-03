import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
const buildGradlePath = path.join(androidDir, 'app', 'build.gradle');
const stylesXmlPath = path.join(resDir, 'values', 'styles.xml');
const colorsXmlPath = path.join(resDir, 'values', 'colors.xml');

if (!fs.existsSync(androidDir)) {
  console.error('Diretório android/ não encontrado. Execute "npx cap add android" antes.');
  process.exit(1);
}

// 1. Atualiza versionCode e versionName no build.gradle usando GITHUB_RUN_NUMBER (se disponível)
const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER ?? '1', 10);
const versionCode = Number.isFinite(runNumber) && runNumber > 0 ? runNumber : 1;
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const rawTag = (process.env.GITHUB_REF_NAME ?? '').trim();
const versionName = rawTag.startsWith('v')
  ? rawTag.slice(1)
  : pkg.version && pkg.version !== '0.0.0'
    ? pkg.version
    : `1.0.${versionCode}`;

if (fs.existsSync(buildGradlePath)) {
  let gradle = fs.readFileSync(buildGradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
  fs.writeFileSync(buildGradlePath, gradle, 'utf8');
  console.log(`Android build.gradle atualizado: versionCode=${versionCode}, versionName="${versionName}"`);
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

// 3. Configura cores de tema IMS (#0E5A6D) no Android
if (fs.existsSync(path.dirname(colorsXmlPath))) {
  const colorsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#0E5A6D</color>
    <color name="colorPrimaryDark">#0B4A5B</color>
    <color name="colorAccent">#0E5A6D</color>
    <color name="ic_launcher_background">#0E5A6D</color>
</resources>
`;
  fs.writeFileSync(colorsXmlPath, colorsXml, 'utf8');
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

console.log('Configuração Android do IMS concluída com sucesso.');

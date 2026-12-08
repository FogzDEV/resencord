'use strict';
// Roda depois de "npx cap add android": coloca o código nativo, os ícones, as permissões e a versão no projeto gerado.
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, 'android', 'app');
const MAIN = path.join(APP, 'src', 'main');
const PACOTE = path.join(MAIN, 'java', 'org', 'duckdns', 'resencord');

function copiarPasta(de, para) {
  for (const nome of fs.readdirSync(de)) {
    const a = path.join(de, nome);
    const b = path.join(para, nome);
    if (fs.statSync(a).isDirectory()) { fs.mkdirSync(b, { recursive: true }); copiarPasta(a, b); } else fs.copyFileSync(a, b);
  }
}
function trocar(arquivo, antes, depois) {
  const txt = fs.readFileSync(arquivo, 'utf8');
  if (!antes.test(txt)) throw new Error(`não achei ${antes} em ${arquivo}`);
  fs.writeFileSync(arquivo, txt.replace(antes, depois));
}

// 1) código nativo (plugin da call + serviço em primeiro plano)
fs.mkdirSync(PACOTE, { recursive: true });
copiarPasta(path.join(__dirname, 'nativo'), PACOTE);

// 2) ícones
copiarPasta(path.join(__dirname, 'res'), path.join(MAIN, 'res'));

// 3) permissões e o serviço
const manifesto = path.join(MAIN, 'AndroidManifest.xml');
const PERMISSOES = [
  'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MICROPHONE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION', 'android.permission.WAKE_LOCK',
  'android.permission.ACCESS_WIFI_STATE', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.BLUETOOTH_CONNECT', 'android.permission.VIBRATE',
];
let xml = fs.readFileSync(manifesto, 'utf8');
const faltando = PERMISSOES.filter((p) => !xml.includes(`"${p}"`));
xml = xml.replace(/(\s*)<\/manifest>/, `${faltando.map((p) => `\n    <uses-permission android:name="${p}" />`).join('')}\n</manifest>`);
if (!xml.includes('ChamadaServico')) {
  xml = xml.replace(/<\/application>/, `    <service android:name=".ChamadaServico" android:exported="false" android:foregroundServiceType="microphone|mediaProjection" />\n    </application>`);
}
// teclado empurra o conteúdo (a caixa de mensagem fica acima do teclado)
xml = xml.replace(/android:windowSoftInputMode="[^"]*"/, '').replace(/(<activity\b)/, '$1\n            android:windowSoftInputMode="adjustResize"');
fs.writeFileSync(manifesto, xml);

// 4) versão: a do package.json + número do build
const pkg = require('./package.json');
const build = Number(process.env.GITHUB_RUN_NUMBER) || 1;
const gradle = path.join(APP, 'build.gradle');
trocar(gradle, /versionCode \d+/, `versionCode ${build}`);
trocar(gradle, /versionName "[^"]*"/, `versionName "${pkg.version}"`);
// canal binário de mensagens com a página (quadros da transmissão de tela) e lint que não trava o build
let g = fs.readFileSync(gradle, 'utf8');
if (!g.includes('androidx.webkit:webkit')) {
  g = g.replace(/dependencies\s*\{/, (m) => `${m}\n    implementation "androidx.webkit:webkit:1.12.1"`);
}
if (!g.includes('checkReleaseBuilds')) g += `\nandroid {\n    lint {\n        checkReleaseBuilds false\n        abortOnError false\n    }\n}\n`;
fs.writeFileSync(gradle, g);

console.log(`Android preparado: versão ${pkg.version} (${build}), ${faltando.length} permissões adicionadas`);

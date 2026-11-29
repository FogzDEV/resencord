'use strict';
/*
 * Resencord para computador (Electron).
 * O app abre o site do Resencord numa janela própria. Por isso o chat, a call e o visual
 * atualizam sozinhos junto com o servidor. Este arquivo só cuida do que o navegador não faz:
 * seletor de tela com miniaturas, som do PC na transmissão (Windows), atalhos que funcionam
 * dentro de jogos (mudo, ensurdecer, clipe e aperte-para-falar), bandeja do sistema,
 * "jogando agora", notificações e atualização do próprio programa.
 */
const {
  app, BrowserWindow, session, desktopCapturer, ipcMain, Tray, Menu, shell,
  globalShortcut, nativeImage, Notification,
} = require('electron');
const path = require('path');
const { iniciarDeteccao } = require('./jogos');

// teclado e mouse no sistema todo (pro aperte-para-falar funcionar com o jogo na frente)
let uio = null;
try { ({ uIOhook: uio } = require('uiohook-napi')); } catch (e) { console.warn('Aperte-para-falar global indisponível:', e.message); }

const SERVIDOR = process.env.RESENCORD_URL || 'https://resencord.duckdns.org';
const ORIGEM = new URL(SERVIDOR).origin;
const ICONE = path.join(__dirname, 'build', 'icon.png');
const ICONE_BANDEJA = path.join(__dirname, 'build', 'tray.png');
const PERMISSOES = new Set(['media', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'display-capture', 'speaker-selection']);

app.setAppUserModelId('com.fogzdev.resencord');
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
// call e transmissão continuam lisas com a janela minimizada ou na bandeja
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

let janela = null;
let bandeja = null;
let saindo = false;

const daOrigem = (url) => { try { return new URL(url).origin === ORIGEM; } catch { return false; } };
const abrirFora = (url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); };

function mostrar() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

function executar(funcao) {
  if (!janela) return;
  janela.webContents.executeJavaScript(`typeof ${funcao} === 'function' && ${funcao}()`).catch(() => {});
}

function criarJanela(oculta) {
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 560,
    title: 'Resencord',
    backgroundColor: '#313338',
    icon: ICONE,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  janela.webContents.setUserAgent(`${janela.webContents.getUserAgent()} ResencordDesktop/${app.getVersion()}`);
  janela.loadURL(SERVIDOR);
  janela.once('ready-to-show', () => { if (!oculta) janela.show(); });

  // links de fora abrem no navegador
  janela.webContents.setWindowOpenHandler(({ url }) => { abrirFora(url); return { action: 'deny' }; });
  janela.webContents.on('will-navigate', (e, url) => {
    if (!daOrigem(url) && !url.startsWith('file:')) { e.preventDefault(); abrirFora(url); }
  });
  // sem internet / servidor fora do ar: tela de "tentando de novo"
  janela.webContents.on('did-fail-load', (e, codigo, desc, url, principal) => {
    if (principal && codigo !== -3) janela.loadFile(path.join(__dirname, 'offline.html'), { query: { url: SERVIDOR } });
  });
  // pisca na barra de tarefas quando chega mensagem com a janela sem foco
  janela.on('page-title-updated', (e, titulo) => {
    if (/^\(\d+\)/.test(titulo) && !janela.isFocused()) janela.flashFrame(true);
  });
  janela.on('focus', () => janela.flashFrame(false));
  // botões laterais do mouse e teclas "voltar/avançar" do teclado (Windows): troca de conversa no app
  janela.on('app-command', (e, comando) => {
    if (comando === 'browser-backward') enviarPagina('navegar', 'voltar');
    if (comando === 'browser-forward') enviarPagina('navegar', 'frente');
  });
  // fechar = esconder na bandeja (igual ao Discord)
  janela.on('close', (e) => {
    if (!saindo) { e.preventDefault(); janela.hide(); }
  });
}

function criarBandeja() {
  bandeja = new Tray(nativeImage.createFromPath(ICONE_BANDEJA));
  bandeja.setToolTip('Resencord');
  const atualizarMenu = () => {
    const login = app.getLoginItemSettings();
    bandeja.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir o Resencord', click: mostrar },
      { label: 'Silenciar / ativar microfone', click: () => executar('alternarMudo') },
      { label: 'Ensurdecer / voltar a ouvir', click: () => executar('alternarSurdo') },
      { label: 'Salvar clipe da transmissão (Ctrl+Shift+X)', click: () => enviarPagina('clipe') },
      { type: 'separator' },
      {
        label: 'Iniciar com o Windows', type: 'checkbox', checked: login.openAtLogin,
        click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--oculto'] }); atualizarMenu(); },
      },
      { type: 'separator' },
      { label: 'Sair', click: () => { saindo = true; app.quit(); } },
    ]));
  };
  atualizarMenu();
  bandeja.on('click', mostrar);
}

// ---------------------------------------------------------------- seletor de tela
function abrirSeletor(fontes, podeAudio) {
  return new Promise((resolve) => {
    const dados = fontes.map((f) => ({
      id: f.id,
      nome: f.name,
      tipo: f.id.startsWith('screen') ? 'tela' : 'janela',
      miniatura: f.thumbnail.isEmpty() ? null : f.thumbnail.toDataURL(),
      icone: f.appIcon && !f.appIcon.isEmpty() ? f.appIcon.toDataURL() : null,
    }));
    const w = new BrowserWindow({
      parent: janela, modal: true, width: 820, height: 600, resizable: true, minimizable: false,
      title: 'Compartilhar tela', backgroundColor: '#313338', autoHideMenuBar: true, icon: ICONE,
      webPreferences: { preload: path.join(__dirname, 'seletor-preload.js'), contextIsolation: true, sandbox: true },
    });
    let respondido = false;
    ipcMain.removeHandler('seletor:listar');
    ipcMain.removeAllListeners('seletor:escolher');
    ipcMain.handle('seletor:listar', () => ({ fontes: dados, podeAudio }));
    ipcMain.once('seletor:escolher', (e, escolha) => {
      respondido = true;
      resolve(escolha || null);
      if (!w.isDestroyed()) w.close();
    });
    w.on('closed', () => {
      ipcMain.removeHandler('seletor:listar');
      ipcMain.removeAllListeners('seletor:escolher');
      if (!respondido) resolve(null);
    });
    w.loadFile(path.join(__dirname, 'seletor.html'));
  });
}

function configurarSessao() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permissao, responder, detalhes) => {
    responder(PERMISSOES.has(permissao) && daOrigem(detalhes.requestingUrl || wc.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permissao, origem) => PERMISSOES.has(permissao) && origem === ORIGEM);

  ses.setDisplayMediaRequestHandler(async (pedido, responder) => {
    try {
      const fontes = await desktopCapturer.getSources({
        types: ['screen', 'window'], thumbnailSize: { width: 352, height: 198 }, fetchWindowIcons: true,
      });
      const podeAudio = process.platform === 'win32' && !!pedido.audioRequested;
      const escolha = await abrirSeletor(fontes, podeAudio);
      const fonte = escolha && fontes.find((f) => f.id === escolha.id);
      if (!fonte) return responder(null);
      const resposta = { video: fonte };
      if (podeAudio && escolha.audio) resposta.audio = 'loopback';
      responder(resposta);
    } catch (e) {
      console.error('Erro no seletor de tela:', e);
      responder(null);
    }
  });
}

// ---------------------------------------------------------------- ponte com a página
function enviarPagina(canal, ...dados) {
  if (janela && !janela.isDestroyed()) janela.webContents.send(canal, ...dados);
}
const daJanela = (e) => !!janela && e.sender === janela.webContents && daOrigem(e.senderFrame?.url || e.sender.getURL());

// ---- aperte-para-falar global
let uioLigado = false;
let pttAlvo = null; // { tipo: 'tecla', codigo } | { tipo: 'mouse', botao }
let pttApertado = false;
let capturaPendente = null;
function ligarUio() {
  if (!uio) return false;
  if (uioLigado) return true;
  try {
    uio.on('keydown', (e) => {
      if (capturaPendente) { const r = capturaPendente; capturaPendente = null; return r({ tipo: 'tecla', codigo: e.keycode }); }
      if (pttAlvo?.tipo === 'tecla' && e.keycode === pttAlvo.codigo && !pttApertado) { pttApertado = true; enviarPagina('ptt', true); }
    });
    uio.on('keyup', (e) => {
      if (pttAlvo?.tipo === 'tecla' && e.keycode === pttAlvo.codigo && pttApertado) { pttApertado = false; enviarPagina('ptt', false); }
    });
    uio.on('mousedown', (e) => {
      if (e.button === 1 || e.button === 2) return; // clique esquerdo e direito nunca
      if (capturaPendente) { const r = capturaPendente; capturaPendente = null; return r({ tipo: 'mouse', botao: e.button }); }
      if (pttAlvo?.tipo === 'mouse' && e.button === pttAlvo.botao && !pttApertado) { pttApertado = true; enviarPagina('ptt', true); }
    });
    uio.on('mouseup', (e) => {
      if (pttAlvo?.tipo === 'mouse' && e.button === pttAlvo.botao && pttApertado) { pttApertado = false; enviarPagina('ptt', false); }
    });
    uio.start();
    uioLigado = true;
  } catch (e) {
    console.error('uiohook:', e);
    uio = null;
  }
  return uioLigado;
}
ipcMain.handle('ptt:capturar', (e) => new Promise((resolve) => {
  if (!daJanela(e) || !ligarUio()) return resolve(null);
  capturaPendente?.(null);
  capturaPendente = resolve;
  setTimeout(() => { if (capturaPendente === resolve) { capturaPendente = null; resolve(null); } }, 20000);
}));
ipcMain.on('ptt:cancelar', (e) => { if (daJanela(e) && capturaPendente) { capturaPendente(null); capturaPendente = null; } });
ipcMain.handle('ptt:definir', (e, alvo) => {
  if (!daJanela(e)) return false;
  pttApertado = false;
  const ok = alvo && ((alvo.tipo === 'tecla' && Number.isInteger(alvo.codigo)) || (alvo.tipo === 'mouse' && [3, 4, 5].includes(alvo.botao)));
  pttAlvo = ok ? { tipo: alvo.tipo, codigo: alvo.codigo, botao: alvo.botao } : null;
  return pttAlvo ? ligarUio() : false;
});

// ---- jogo aberto agora
let jogoAtual = null;
let pararJogos = null;
ipcMain.on('jogo:ativar', (e) => {
  if (!daJanela(e)) return;
  if (!pararJogos) pararJogos = iniciarDeteccao((jogo) => { jogoAtual = jogo; enviarPagina('jogo', jogo); });
  else enviarPagina('jogo', jogoAtual);
});

// ---- atalhos globais configuráveis: { mudo, surdo, clipe } -> combinação no formato do Electron
const RE_ATALHO = /^((CommandOrControl|Control|Alt|Shift|Super)\+){1,3}([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|num[0-9]|Insert|Delete|Home|End|PageUp|PageDown|Up|Down|Left|Right|Space|Tab|Plus|-|=|,|\.|\/|;|'|\[|\]|\\|`)$|^F([1-9]|1[0-9]|2[0-4])$/;
ipcMain.handle('atalhos:definir', (e, mapa) => {
  if (!daJanela(e)) return {};
  globalShortcut.unregisterAll();
  const res = {};
  for (const acao of ['mudo', 'surdo', 'clipe']) {
    const tecla = typeof mapa?.[acao] === 'string' ? mapa[acao] : '';
    if (!tecla) { res[acao] = 'vazio'; continue; }
    if (!RE_ATALHO.test(tecla)) { res[acao] = 'invalido'; continue; }
    try {
      res[acao] = globalShortcut.register(tecla, () => enviarPagina('atalho', acao)) ? 'ok' : 'ocupado';
    } catch { res[acao] = 'invalido'; }
  }
  return res;
});

// ---- contador de não lidas em cima do ícone na barra de tarefas (igual ao Discord)
ipcMain.on('badge', (e, png, n) => {
  if (!daJanela(e) || !janela || janela.isDestroyed()) return;
  const ok = typeof png === 'string' && png.startsWith('data:image/png;base64,') && png.length < 64 * 1024;
  const img = ok ? nativeImage.createFromDataURL(png) : null;
  if (process.platform === 'win32') janela.setOverlayIcon(img && !img.isEmpty() ? img : null, img ? (n ? `${n} menções não lidas` : 'Mensagens não lidas') : '');
  else if (process.platform === 'darwin') app.dock?.setBadge(img ? (n ? String(n) : '•') : '');
  else app.setBadgeCount?.(n);
  bandeja?.setToolTip(img ? (n ? `Resencord — ${n} menção(ões)` : 'Resencord — mensagens novas') : 'Resencord');
});

// ---- notificação simples (ex: clipe salvo com o jogo na frente)
ipcMain.on('aviso', (e, titulo, corpo) => {
  if (!daJanela(e) || !Notification.isSupported()) return;
  const n = new Notification({ title: String(titulo).slice(0, 80), body: String(corpo || '').slice(0, 200), icon: ICONE, silent: true });
  n.on('click', mostrar);
  n.show();
});

// ---------------------------------------------------------------- atualização do programa
function configurarAtualizacao() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  autoUpdater.autoInstallOnAppQuit = true;
  const conferir = () => autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  conferir();
  setInterval(conferir, 4 * 60 * 60 * 1000);
}

// ---------------------------------------------------------------- inicialização
app.on('second-instance', mostrar);

app.whenReady().then(() => {
  configurarSessao();
  criarJanela(process.argv.includes('--oculto'));
  criarBandeja();
  // atalhos que funcionam dentro dos jogos: a página manda quais são (Configurações → Voz).
  // Antes eram fixos (Ctrl+Shift+M / Ctrl+Shift+D) e disparavam sem querer no jogo (agachar + correr + andar).
  configurarAtualizacao();
});

app.on('before-quit', () => { saindo = true; });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  pararJogos?.();
  if (uioLigado) { try { uio.stop(); } catch { /* ok */ } }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && saindo) app.quit(); });

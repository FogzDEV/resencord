'use strict';
/* global $, voz, estado, cfg, embrulhar, aviso, mostrarToastSom, icone, esc, autorDe, infoCanal, resumoMsg, fecharFormulario, abrirFormulario, navegar */
// ================================================================== celular (navegador e app de Android)
// Gavetas de canais e membros com deslizar o dedo, botão "voltar" do Android, call em segundo plano,
// notificações nativas e alto-falante. No app de Android (Capacitor) o site roda dentro de um WebView
// e fala com o código nativo pelo plugin "Chamada" (celular/nativo/ChamadaPlugin.java).

const cap = window.Capacitor;
const NO_ANDROID = !!(cap && (cap.isNativePlatform?.() || cap.platform === 'android' || cap.getPlatform?.() === 'android')) || /ResencordAndroid/.test(navigator.userAgent);
const TOQUE = matchMedia('(hover: none) and (pointer: coarse)').matches;
document.documentElement.classList.toggle('toque', TOQUE);
document.documentElement.classList.toggle('app-android', NO_ANDROID);

// chama um método nativo; fora do app (ou se der erro) devolve null
function nativo(plugin, metodo, dados = {}) {
  try {
    const p = cap?.Plugins?.[plugin];
    if (p && typeof p[metodo] === 'function') return Promise.resolve(p[metodo](dados)).catch(() => null);
    if (typeof cap?.nativePromise === 'function') return cap.nativePromise(plugin, metodo, dados).catch(() => null);
  } catch { /* sem ponte */ }
  return Promise.resolve(null);
}
// eventos do Android: o caminho direto da ponte (nativeCallback) funciona sem o @capacitor/core na página;
// o addListener dos plugins depende dele, então fica de reserva
function ouvirNativo(plugin, evento, cb) {
  try {
    if (typeof cap?.nativeCallback === 'function') return cap.nativeCallback(plugin, 'addListener', { eventName: evento }, (dados) => cb(dados));
  } catch { /* tenta o outro jeito */ }
  try {
    const p = cap?.Plugins?.[plugin];
    if (p?.addListener) return p.addListener(evento, cb);
  } catch { /* sem ponte */ }
  return null;
}

// ---------------------------------------------------------------- gavetas (canais à esquerda, membros à direita)
const lateral = $('#lateral');
const membros = $('#membros');
const sombra = $('#sombra');
const celularPequeno = () => matchMedia('(max-width: 700px)').matches;
const membrosEmGaveta = () => matchMedia('(max-width: 1000px)').matches;
function gavetaAberta() {
  if (lateral.classList.contains('aberta')) return 'canais';
  if (membros.classList.contains('aberta')) return 'membros';
  return null;
}
function abrirGaveta(qual) {
  lateral.classList.toggle('aberta', qual === 'canais');
  membros.classList.toggle('aberta', qual === 'membros');
  sombra.classList.toggle('ativa', !!qual && (qual === 'membros' || celularPequeno()));
}
const fecharGavetas = () => abrirGaveta(null);
$('#btn-membros').addEventListener('click', () => abrirGaveta(gavetaAberta() === 'membros' ? null : 'membros'));
sombra.addEventListener('click', fecharGavetas);
// o botão de menu e a troca de canal já mexem na lateral (app.js); a sombra acompanha
new MutationObserver(() => sombra.classList.toggle('ativa', !!gavetaAberta() && (gavetaAberta() === 'membros' || celularPequeno())))
  .observe(lateral, { attributes: true, attributeFilter: ['class'] });
// tocar numa pessoa abre o cartão por cima: a gaveta de membros pode fechar
membros.addEventListener('click', (e) => { if (e.target.closest('[data-uid], .membro') && membrosEmGaveta()) setTimeout(fecharGavetas, 50); });

// deslizar o dedo: pra direita abre os canais (ou fecha os membros), pra esquerda abre os membros (ou fecha os canais)
const toque = { x: 0, y: 0, t: 0, ativo: false, arraste: null };
const NAO_DESLIZA = 'input[type=range], textarea, input, .yt-seek, .menu-ctx, dialog, .gif-pop, .seletor-emoji, .sons-grade, pre, code, .tile-tela.foco, .fila-itens';
document.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || !membrosEmGaveta()) { toque.ativo = false; return; }
  const alvo = e.target;
  if (alvo.closest?.(NAO_DESLIZA) || document.querySelector('dialog[open]')) { toque.ativo = false; return; }
  // dentro de algo que rola de lado, o dedo rola o conteúdo
  for (let el = alvo; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) { toque.ativo = false; return; }
  }
  Object.assign(toque, { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), ativo: true });
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!toque.ativo) return;
  toque.ativo = false;
  const t = e.changedTouches[0];
  const dx = t.clientX - toque.x;
  const dy = t.clientY - toque.y;
  if (Date.now() - toque.t > 700 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
  if (getSelection()?.toString()) return;
  const aberta = gavetaAberta();
  if (dx > 0) {
    if (aberta === 'membros') fecharGavetas();
    else if (!aberta && celularPequeno()) abrirGaveta('canais');
  } else if (aberta === 'canais') fecharGavetas();
  else if (!aberta) abrirGaveta('membros');
}, { passive: true });
addEventListener('resize', () => { if (!membrosEmGaveta()) fecharGavetas(); });

// ---------------------------------------------------------------- botão "voltar" do Android
// fecha o que estiver por cima (diálogo, menu, gaveta, chat da call); senão volta a conversa anterior; senão minimiza
function voltarAndroid() {
  const dlg = [...document.querySelectorAll('dialog[open]')].pop();
  if (dlg) {
    if (dlg.id === 'dlg-form' && typeof fecharFormulario === 'function') fecharFormulario(); else dlg.close();
    return true;
  }
  const menu = document.querySelector('.menu-ctx:not([hidden]), .gif-pop:not([hidden]), .seletor-emoji:not([hidden]), .cartao-perfil:not([hidden])');
  if (menu) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (menu.isConnected && !menu.hidden) menu.hidden = true; return true; }
  if (gavetaAberta()) { fecharGavetas(); return true; }
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return true; }
  const lado = $('#lado-chat');
  if (lado && !lado.hidden && celularPequeno()) { $('#btn-fechar-chat-call')?.click(); return true; }
  if (typeof navegar === 'function' && navegar(-1) === true) return true;
  return false;
}
if (NO_ANDROID) {
  // igual ao Discord: da conversa o voltar leva pra lista de canais; da lista de canais, minimiza (a call continua)
  ouvirNativo('App', 'backButton', () => {
    const soCanais = gavetaAberta() === 'canais' && !document.querySelector('dialog[open], .menu-ctx:not([hidden])');
    if (soCanais) return nativo('App', 'minimizeApp');
    if (!voltarAndroid()) {
      if (celularPequeno()) abrirGaveta('canais');
      else nativo('App', 'minimizeApp');
    }
  });
}

// ---------------------------------------------------------------- call em segundo plano (app de Android)
// Com a call ativa roda um serviço em primeiro plano: microfone e áudio continuam com a tela apagada.
let salaNativa = null;
function nomeSala(id) {
  const c = estado.canais?.voz?.find((x) => x.id === id);
  return c?.nome || 'Call';
}
async function acompanharCall() {
  const sala = voz.canal && voz.mic ? voz.canal : null;
  if (sala === salaNativa) return;
  salaNativa = sala;
  if (sala) {
    const r = await nativo('Chamada', 'iniciar', { sala: nomeSala(sala) });
    if (r === null && salaNativa === sala) salaNativa = null; // tenta de novo daqui a pouco (ex: permissão do microfone chegando)
    altoFalante.ligado = true;
    atualizarAltoFalante();
  } else {
    nativo('Chamada', 'parar');
  }
  $('#btn-alto-falante').hidden = !sala;
}
if (NO_ANDROID) setInterval(acompanharCall, 1000);

const altoFalante = { ligado: true };
function atualizarAltoFalante() {
  const b = $('#btn-alto-falante');
  b.classList.toggle('ativo', altoFalante.ligado);
  b.title = altoFalante.ligado ? 'Alto-falante ligado (toque pra usar o fone/auricular)' : 'Auricular (toque pra ligar o alto-falante)';
}
$('#btn-alto-falante').addEventListener('click', async () => {
  const r = await nativo('Chamada', 'altoFalante', { ligado: !altoFalante.ligado });
  altoFalante.ligado = r ? !!r.ligado : !altoFalante.ligado;
  atualizarAltoFalante();
  mostrarToastSom(altoFalante.ligado ? '🔊 Alto-falante' : '📱 Auricular / fone');
});

// ---------------------------------------------------------------- notificações nativas (o WebView não tem a de navegador)
if (NO_ANDROID) {
  let pediu = false;
  embrulhar('notificar', (orig) => function (msg) {
    if (!document.hidden) return;
    if (localStorage.getItem('notificacoes') === '0') return;
    try {
      const p = autorDe(msg);
      const info = infoCanal(msg.canal);
      nativo('Chamada', 'notificar', {
        titulo: info.tipo === 'dm' ? p.nome : `${p.nome} em ${info.rotulo}`,
        texto: resumoMsg(msg).slice(0, 300),
        grupo: String(msg.canal),
      });
    } catch { /* ok */ }
  });
  // pede a permissão de notificação uma vez, depois que a pessoa entrou
  const pedir = () => {
    if (pediu || !estado.uid) return;
    pediu = true;
    nativo('Chamada', 'pedirNotificacoes');
  };
  setTimeout(pedir, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) nativo('Chamada', 'limparNotificacoes'); });
}

// ---------------------------------------------------------------- diagnóstico do app (vai pro log do servidor)
function diag(evento, dados) {
  console.log('[diag]', evento, dados ?? '');
  try { if (typeof enviar === 'function' && estado.uid) enviar({ t: 'diag', evento, dados }); } catch { /* ok */ }
}
// versão do APK instalado (o site atualiza sozinho, o APK não)
const app = { versao: null, build: null };
const VERSAO_TELA = [1, 1, 0]; // primeira versão do APK com transmissão de tela
const versaoMenor = (v, min) => {
  const a = String(v || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== min[i]) return (a[i] || 0) < min[i]; }
  return false;
};
if (NO_ANDROID) {
  nativo('App', 'getInfo').then((i) => {
    app.versao = i?.version || null;
    app.build = i?.build || null;
    setTimeout(() => diag('app', { versao: app.versao, build: app.build, webview: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1], plugins: Object.keys(cap?.Plugins || {}).join(','), nativePromise: typeof cap?.nativePromise, nativeCallback: typeof cap?.nativeCallback, addListener: typeof cap?.addListener }), 4000);
  });
}
function pedirAtualizarApp() {
  abrirFormulario({
    titulo: 'Atualize o app pra transmitir a tela',
    ok: 'Baixar o app novo',
    corpo: `<div class="form-campos"><p>A transmissão de tela precisa do app de Android mais novo${app.versao ? ` (você está com o ${esc(app.versao)})` : ''}.</p>
      <p>Toque em <b>Baixar o app novo</b>, abra o arquivo e instale por cima. Não precisa desinstalar.</p></div>`,
    aoEnviar: () => { location.href = LINK_APK; },
  });
}

// ---------------------------------------------------------------- transmissão de tela no app de Android
// O WebView do Android não tem getDisplayMedia. No app, o código nativo (TelaCaptura.java) captura a tela e manda
// cada quadro em JPEG por um canal de mensagens; aqui ele é desenhado num canvas, e o canvas vira o vídeo da tela
// que vai pro WebRTC. O resto do app (botão, quadro da tela, parar) usa isso sem saber da diferença.
if (NO_ANDROID && navigator.mediaDevices) {
  let telaAtual = null;
  addEventListener('message', (e) => {
    if (e.data === 'resencord-tela' && e.ports && e.ports[0] && telaAtual) telaAtual.ligarPorta(e.ports[0]);
  });
  ouvirNativo('Chamada', 'telaParou', (d) => telaAtual?.encerrar(d && d.erro));
  ouvirNativo('Chamada', 'telaQuadro', (d) => telaAtual?.quadroBase64(d && d.jpeg));
  navigator.mediaDevices.getDisplayMedia = async (op = {}) => {
    const altura = Number(op.video?.height?.ideal) || 720;
    const fps = Math.min(Number(op.video?.frameRate?.ideal) || 15, 15); // JPEG por quadro: 15 por segundo é o que o celular aguenta
    telaAtual?.encerrar();
    if (!app.versao) { const i = await nativo('App', 'getInfo'); app.versao = i?.version || null; }
    if (app.versao && versaoMenor(app.versao, VERSAO_TELA)) {
      diag('tela-app-velho', { versao: app.versao });
      pedirAtualizarApp();
      throw new DOMException('app desatualizado', 'AbortError');
    }
    diag('tela-pedir', { versao: app.versao, altura, fps });
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const c2d = canvas.getContext('2d');
    c2d.fillStyle = '#000';
    c2d.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(fps);
    const track = stream.getVideoTracks()[0];
    const pararTrack = track.stop.bind(track);
    let ativo = true;
    let desenhando = false;
    let quadros = 0;
    let porta = false;
    const desenhar = async (blob) => {
      if (!ativo || desenhando) return; // se a decodificação atrasar, pula quadro em vez de acumular
      desenhando = true;
      try {
        const bmp = await createImageBitmap(blob);
        if (!quadros++) diag('tela-primeiro-quadro', { largura: bmp.width, altura: bmp.height, porta });
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) { canvas.width = bmp.width; canvas.height = bmp.height; }
        c2d.drawImage(bmp, 0, 0);
        bmp.close();
      } catch { /* quadro com defeito: segue */ } finally { desenhando = false; }
    };
    const sessao = {
      ligarPorta(p) {
        porta = true;
        diag('tela-canal', 'porta');
        p.onmessage = (e) => { if (e.data instanceof ArrayBuffer) desenhar(new Blob([e.data], { type: 'image/jpeg' })); else if (!quadros) diag('tela-dado-estranho', typeof e.data); };
      },
      quadroBase64(b64) {
        if (!b64) return;
        const bin = atob(b64);
        const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        desenhar(new Blob([u], { type: 'image/jpeg' }));
      },
      encerrar(erro) {
        if (!ativo) return;
        diag('tela-parou-android', { erro: erro || null, quadros });
        ativo = false;
        if (telaAtual === sessao) telaAtual = null;
        pararTrack();
        track.dispatchEvent(new Event('ended'));
        if (erro) aviso('A transmissão de tela parou: ' + erro);
      },
    };
    // parar pelo app (botão de tela, sair da call): avisa o Android
    track.stop = () => {
      if (ativo) {
        ativo = false;
        if (telaAtual === sessao) telaAtual = null;
        nativo('Chamada', 'telaParar');
      }
      pararTrack();
    };
    telaAtual = sessao;
    let r = null;
    let falhou = null;
    try {
      r = await (cap?.Plugins?.Chamada?.telaIniciar ? cap.Plugins.Chamada.telaIniciar({ maxLado: Math.round((altura * 16) / 9), fps }) : cap.nativePromise('Chamada', 'telaIniciar', { maxLado: Math.round((altura * 16) / 9), fps }));
    } catch (e) { falhou = e?.message || String(e); }
    diag('tela-resposta', { r, falhou });
    if (!r || !r.ok) {
      ativo = false;
      if (telaAtual === sessao) telaAtual = null;
      pararTrack();
      if (r?.cancelado) throw new DOMException('cancelado', 'NotAllowedError'); // a pessoa tocou em "Cancelar" no Android
      if (falhou && /not implemented|não implementado|unimplemented/i.test(falhou)) { pedirAtualizarApp(); throw new DOMException('app desatualizado', 'AbortError'); }
      throw new Error(r?.erro || falhou || 'o Android não respondeu');
    }
    // se em 5 s não chegar nenhuma imagem, avisa (e manda o motivo pro log)
    setTimeout(() => {
      if (ativo && !quadros) {
        diag('tela-sem-quadros', { porta, canal: r.canal });
        aviso('A transmissão começou, mas a imagem da tela não chegou do Android. Tente parar e começar de novo.', 8000);
      }
    }, 5000);
    return stream;
  };
}

// ---------------------------------------------------------------- link pro app de Android (no navegador do celular)
// iPhone/iPad (o iPad se apresenta como Mac, mas tem tela de toque)
const NO_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const NA_TELA_INICIAL = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function explicarInstalarIOS() {
  abrirFormulario({
    titulo: 'Instalar no iPhone',
    ok: 'Entendi',
    corpo: `<div class="form-campos instalar-ios">
      <p>No iPhone não tem app da loja, mas dá pra colocar o Resencord na Tela de Início e ele abre em tela cheia, igual app:</p>
      <ol><li>Abra este site no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (o quadrado com a seta pra cima).</li>
      <li>Toque em <b>Adicionar à Tela de Início</b> e depois em <b>Adicionar</b>.</li><li>Abra pelo ícone novo.</li></ol>
      <small>No iPhone, a call cai se você sair do app ou bloquear a tela (o iOS corta o microfone de sites), e não dá pra transmitir a tela.</small></div>`,
  });
}
if (NO_IOS && !NA_TELA_INICIAL) {
  // uma vez só, depois de entrar: sugere instalar (espera fechar qualquer janela aberta, ex: o código de recuperação)
  const dica = () => {
    if (localStorage.getItem('dicaIOS')) return;
    if (!estado.uid || document.querySelector('dialog[open]')) return setTimeout(dica, 3000);
    localStorage.setItem('dicaIOS', '1');
    explicarInstalarIOS();
  };
  setTimeout(dica, 5000);
}
const LINK_APK = 'https://github.com/FogzDEV/resencord/releases/download/android/Resencord.apk';
if (!NO_ANDROID && /Android/i.test(navigator.userAgent) && !window.resencordDesktop) {
  const a = $('#link-app');
  embrulhar('abrirConfig', (orig) => async function (...args) {
    const r = await orig.apply(this, args);
    a.href = LINK_APK;
    a.textContent = '⬇ Baixar app para Android';
    a.hidden = false;
    return r;
  });
} else if (NO_IOS && !NA_TELA_INICIAL) {
  const a = $('#link-app');
  embrulhar('abrirConfig', (orig) => async function (...args) {
    const r = await orig.apply(this, args);
    a.removeAttribute('href');
    a.textContent = '📲 Instalar no iPhone';
    a.hidden = false;
    a.onclick = (e) => { e.preventDefault(); $('#dlg-config').close(); explicarInstalarIOS(); };
    return r;
  });
} else if (NO_ANDROID || NA_TELA_INICIAL) {
  embrulhar('abrirConfig', (orig) => async function (...args) {
    const r = await orig.apply(this, args);
    $('#link-app').hidden = true;
    return r;
  });
}

// ---------------------------------------------------------------- call: tocar num quadradinho mostra o volume dele
$('#pessoas').addEventListener('click', (e) => {
  if (!TOQUE || e.target.closest('.controles-tile')) return;
  const tile = e.target.closest('.tile-pessoa');
  document.querySelectorAll('.tile-pessoa.mostrar-controles').forEach((t) => { if (t !== tile) t.classList.remove('mostrar-controles'); });
  tile?.classList.toggle('mostrar-controles');
});

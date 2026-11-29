'use strict';
/*
 * Resencord — novidades do cliente (carrega depois do extras.js e usa as mesmas funções):
 * - sons do app: volume, som ao enviar e prévia de cada efeito
 * - contador de não lidas no ícone (barra de tarefas do Windows, ícone do app e da aba)
 * - GIFs: busca na internet (KLIPY ou GIPHY, pelo servidor), em alta, categorias e favoritos
 * - perfil estilo Discord: banner, bio, pronomes, tema de cores e cartão ao clicar na pessoa
 * - voltar e avançar entre conversas: botões laterais do mouse (M4/M5) e Alt+← / Alt+→
 * - monitor do servidor (admin): CPU, memória, disco, rede, quem está online, salas e logs
 */

// ================================================================== utilidades
const fmtBytes = (b) => {
  if (!Number.isFinite(b)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b >= 100 || i === 0 ? Math.round(b) : b.toFixed(1)} ${u[i]}`;
};
const fmtDur = (s) => {
  s = Math.max(0, Math.floor(s));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}min` : `${m}min`;
};
const fmtMembro = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
function embrulhar(nome, envoltorio) {
  const original = window[nome];
  if (typeof original !== 'function') return;
  window[nome] = envoltorio(original);
}
function posicionar(el, x, y, { aDireita = true } = {}) {
  el.style.left = '0px';
  el.style.top = '0px';
  const r = el.getBoundingClientRect();
  let left = aDireita ? x : x - r.width;
  left = Math.max(8, Math.min(left, innerWidth - r.width - 8));
  const top = Math.max(8, Math.min(y, innerHeight - r.height - 8));
  el.style.left = left + 'px';
  el.style.top = top + 'px';
}

// ================================================================== sons do app (configurações)
const NOMES_EFEITOS = [
  ['entrar', 'Entrar na call'], ['sair', 'Sair da call'], ['outro_entrou', 'Alguém entrou'], ['outro_saiu', 'Alguém saiu'],
  ['msg', 'Mensagem'], ['mencao', 'Menção'], ['dm', 'Mensagem direta'], ['enviada', 'Enviar'],
  ['tela_on', 'Abrir tela'], ['tela_off', 'Fechar tela'], ['tela_outro', 'Alguém abriu a tela'],
  ['mudo', 'Mutar'], ['desmudo', 'Desmutar'], ['surdo', 'Ensurdecer'], ['desurdo', 'Voltar a ouvir'],
];
$('#previa-sons').innerHTML = `<span class="rotulo-campo">Ouvir os sons:</span>` +
  NOMES_EFEITOS.map(([id, nome]) => `<button type="button" class="btn pequeno link" data-sfx="${id}">▶ ${nome}</button>`).join('');
$('#previa-sons').addEventListener('click', (e) => {
  const id = e.target.closest('[data-sfx]')?.dataset.sfx;
  if (id) { ultimoSfx[id] = 0; som(id); }
});
$('#rng-efeitos').addEventListener('input', (e) => {
  cfg.volEfeitos = Number(e.target.value) / 100;
  localStorage.setItem('volEfeitos', String(e.target.value));
});
$('#rng-efeitos').addEventListener('change', () => { ultimoSfx.msg = 0; som('msg'); });
$('#chk-som-enviar').addEventListener('change', (e) => {
  cfg.somEnviar = e.target.checked;
  localStorage.setItem('somEnviar', cfg.somEnviar ? '1' : '0');
  if (cfg.somEnviar) som('enviada');
});

// ================================================================== contador no ícone (barra de tarefas)
let chaveBadge = '';
let imgFavicon = null;
function desenharBadge(tam, n, base) {
  const c = document.createElement('canvas');
  c.width = c.height = tam;
  const g = c.getContext('2d');
  if (base) g.drawImage(base, 0, 0, tam, tam);
  const r = base ? tam * 0.3 : tam / 2;
  const cx = base ? tam - r : tam / 2;
  const cy = base ? tam - r : tam / 2;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = '#f23f43';
  g.fill();
  if (base) { g.lineWidth = tam * 0.06; g.strokeStyle = '#1e1f22'; g.stroke(); }
  if (n > 0) {
    const txt = n > 9 ? '9+' : String(n);
    g.fillStyle = '#fff';
    g.font = `bold ${Math.round(r * (txt.length > 1 ? 1.05 : 1.35))}px system-ui, "Segoe UI", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(txt, cx, cy + r * 0.08);
  }
  return c.toDataURL('image/png');
}
function atualizarBadge() {
  if (!estado.uid) return;
  let n = 0;
  let ponto = false;
  for (const [id, q] of Object.entries(estado.mencoesN)) n += q || 0;
  for (const [id, q] of Object.entries(estado.naoLidas)) if (q && !canalSilenciado(id) && !ehDM(id)) ponto = true;
  if (estado.meuStatus === 'ocupado') ponto = false;
  const chave = `${n}|${ponto}`;
  if (chave === chaveBadge) return;
  chaveBadge = chave;
  // app de Windows: bolinha vermelha em cima do ícone na barra de tarefas
  if (desk.badge) desk.badge(n || ponto ? desenharBadge(32, n) : '', n);
  // app instalado pelo navegador (PWA)
  try { if (n) navigator.setAppBadge?.(n); else if (ponto) navigator.setAppBadge?.(); else navigator.clearAppBadge?.(); } catch { /* sem suporte */ }
  // ícone da aba
  const links = [...document.querySelectorAll('link[rel~="icon"]')];
  if (!links.length) return;
  if (!n && !ponto) { links.forEach((l) => { l.href = l.dataset.original || l.href; }); return; }
  links.forEach((l) => { l.dataset.original ||= l.href; });
  const aplicar = () => { const url = desenharBadge(64, n, imgFavicon); links.forEach((l) => { l.href = url; }); };
  if (imgFavicon?.complete) aplicar();
  else {
    imgFavicon = new Image();
    imgFavicon.onload = aplicar;
    imgFavicon.src = '/icones/favicon-64.png';
  }
}
embrulhar('renderCanais', (orig) => function (...a) { const r = orig.apply(this, a); atualizarBadge(); return r; });

// ================================================================== mensagens novas do servidor
embrulhar('tratar', (orig) => function (m) {
  if (m.t === 'bemvindo') {
    estado.gifsAtivos = !!m.gifs;
    estado.gifsFav = Array.isArray(m.gifsFav) ? m.gifsFav : [];
  }
  return orig.call(this, m);
});
embrulhar('tratarExtra', (orig) => function (m) {
  if (m.t === 'gifs-fav') {
    estado.gifsFav = m.lista || [];
    if (gifPop.aberto && gifPop.aba === 'fav') renderGifs(true);
    return;
  }
  if (m.t === 'gifs-config') {
    estado.gifsAtivos = !!m.gifs;
    if (gifPop.aberto) carregarGifs(true);
    return;
  }
  return orig.call(this, m);
});

// ================================================================== GIFs
const CATEGORIAS_GIF = ['Rindo', 'Feliz', 'Triste', 'Bravo', 'Chocado', 'Ok', 'Dançando', 'Comemorando', 'Facepalm', 'Obrigado', 'Tchau', 'Bom dia', 'Gato', 'Cachorro', 'Anime', 'Meme'];
const gifPop = { aberto: false, aba: 'alta', q: '', pagina: 1, mais: false, carregando: false, lista: [], pedido: 0, timer: null };
const ehFav = (url) => (estado.gifsFav || []).some((g) => g.url === url);
const iconeEstrela = (cheia) => `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="${cheia ? 'M12 17.3l6.2 3.7-1.6-7 5.4-4.7-7.2-.6L12 2 9.2 8.7 2 9.3l5.4 4.7-1.6 7z' : 'M22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2l5.5 4.7L5.8 21 12 17.3 18.2 21l-1.6-7.1L22 9.2zm-10 6.2l-3.8 2.3 1-4.3-3.3-2.9 4.4-.4L12 6.1l1.7 4.1 4.4.4-3.3 2.9 1 4.3-3.8-2.4z'}"/></svg>`;

// botão "GIF" no compositor (antes do emoji)
const btnGif = document.createElement('button');
btnGif.type = 'button';
btnGif.id = 'btn-gif';
btnGif.className = 'icone comp-btn btn-gif';
btnGif.title = 'GIFs';
btnGif.innerHTML = '<span>GIF</span>';
$('#btn-emoji').before(btnGif);

const elGif = document.createElement('div');
elGif.id = 'gif-pop';
elGif.className = 'gif-pop';
elGif.hidden = true;
elGif.innerHTML = `
  <div class="gif-topo">
    <div class="gif-busca">${icone('buscar')}<input type="search" id="gif-q" placeholder="Pesquisar GIFs" autocomplete="off" maxlength="60"></div>
    <div class="gif-abas"><button type="button" data-aba="alta" class="ativa">Em alta</button><button type="button" data-aba="fav">${iconeEstrela(true)} Favoritos</button></div>
  </div>
  <div class="gif-cats" id="gif-cats">${CATEGORIAS_GIF.map((c) => `<button type="button" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
  <div class="gif-corpo" id="gif-corpo"><div class="gif-colunas"><div></div><div></div></div><div class="gif-estado" id="gif-estado"></div></div>
  <div class="gif-rodape" id="gif-rodape"></div>`;
document.body.appendChild(elGif);
const gifQ = $('#gif-q');

function abrirGifs() {
  if (gifPop.aberto) return fecharGifs();
  fecharMenu();
  gifPop.aberto = true;
  elGif.hidden = false;
  const r = $('#form-msg').getBoundingClientRect();
  const larg = Math.min(440, innerWidth - 16);
  elGif.style.width = larg + 'px';
  elGif.style.left = Math.max(8, Math.min(r.right - larg, innerWidth - larg - 8)) + 'px';
  elGif.style.bottom = Math.max(8, innerHeight - r.top + 8) + 'px';
  btnGif.classList.add('ativo');
  if (!gifPop.lista.length || gifPop.aba !== 'alta' || gifPop.q) { gifPop.q = ''; gifQ.value = ''; trocarAba('alta'); } else renderGifs(true);
  if (matchMedia('(min-width: 701px)').matches) gifQ.focus();
}
function fecharGifs() {
  gifPop.aberto = false;
  elGif.hidden = true;
  btnGif.classList.remove('ativo');
}
function trocarAba(aba) {
  gifPop.aba = aba;
  elGif.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === aba));
  $('#gif-cats').hidden = aba !== 'alta' || !!gifPop.q;
  if (aba === 'fav') renderGifs(true);
  else carregarGifs(true);
}
async function carregarGifs(novo) {
  if (novo) { gifPop.pagina = 1; gifPop.lista = []; gifPop.mais = false; $('#gif-corpo').scrollTop = 0; }
  if (!estado.gifsAtivos) return renderSemChave();
  const pedido = ++gifPop.pedido;
  gifPop.carregando = true;
  renderGifs(novo);
  let r;
  try {
    r = await postar('/api/gifs', { q: gifPop.q, pagina: gifPop.pagina });
  } catch (e) { r = { erro: e.message }; }
  if (pedido !== gifPop.pedido) return;
  gifPop.carregando = false;
  if (r.erro) {
    if (r.erro === 'sem-chave') { estado.gifsAtivos = false; return renderSemChave(); }
    $('#gif-estado').innerHTML = `<p>${r.erro === 'limite' ? 'Muitas buscas seguidas. Espere um pouquinho.' : r.erro === 'chave-invalida' ? 'A chave de GIFs do servidor parou de funcionar. Avise um admin.' : 'Não consegui buscar GIFs agora.'}</p>`;
    return;
  }
  gifPop.lista.push(...r.lista);
  gifPop.mais = !!r.mais && r.lista.length > 0;
  renderGifs(novo);
}
function renderSemChave() {
  const cols = elGif.querySelectorAll('.gif-colunas > div');
  cols.forEach((c) => { c.innerHTML = ''; });
  $('#gif-cats').hidden = true;
  if (gifPop.aba === 'fav') return renderGifs(true);
  $('#gif-estado').innerHTML = eu().admin
    ? `<div class="gif-config"><b>Ligar os GIFs</b>
        <p>Os GIFs vêm da internet por um serviço grátis. Crie uma chave em <a href="https://klipy.com/developers" target="_blank" rel="noopener">klipy.com/developers</a> (ou no GIPHY) e cole aqui. Ela fica guardada só no servidor.</p>
        <div class="gif-config-linha"><select id="gif-prov"><option value="klipy">KLIPY</option><option value="giphy">GIPHY</option></select>
        <input id="gif-chave" placeholder="Cole a chave da API" autocomplete="off"><button type="button" class="btn pequeno primario" id="gif-salvar">Ativar</button></div>
        <small id="gif-config-msg"></small></div>`
    : '<p>Os GIFs ainda não foram ligados neste servidor. Peça pra um admin ativar em Configurações → Administração.</p>';
  $('#gif-rodape').textContent = '';
  $('#gif-salvar')?.addEventListener('click', salvarChaveGif);
}
async function salvarChaveGif() {
  const chave = ($('#gif-chave') || $('#adm-gif-chave'))?.value.trim();
  const provedor = ($('#gif-prov') || $('#adm-gif-prov'))?.value;
  const msg = $('#gif-config-msg') || $('#adm-gif-msg');
  if (msg) msg.textContent = 'Testando a chave…';
  try {
    const r = await postar('/api/gif-chave', { chave, provedor });
    estado.gifsAtivos = !!r.provedor;
    if (msg) msg.textContent = r.provedor ? 'GIFs ativados pra todo mundo!' : 'GIFs desligados.';
    renderAdminGifs();
    if (gifPop.aberto && r.provedor) carregarGifs(true);
  } catch (e) { if (msg) msg.textContent = e.message; }
}
function htmlGif(g) {
  const prop = g.w && g.h ? Math.max(0.4, Math.min(2.5, g.h / g.w)) : 0.75;
  return `<div class="gif-item" data-url="${esc(g.url)}" style="aspect-ratio:1/${prop.toFixed(3)}" title="${esc(g.titulo || '')}">
    <img src="${esc(g.previa || g.url)}" alt="${esc(g.titulo || 'GIF')}" loading="lazy">
    <button type="button" class="gif-estrela${ehFav(g.url) ? ' fav' : ''}" data-fav title="${ehFav(g.url) ? 'Tirar dos favoritos' : 'Favoritar'}">${iconeEstrela(ehFav(g.url))}</button></div>`;
}
function renderGifs(limpar) {
  const fav = gifPop.aba === 'fav';
  const lista = fav ? estado.gifsFav || [] : gifPop.lista;
  const cols = elGif.querySelectorAll('.gif-colunas > div');
  if (limpar) { cols.forEach((c) => { c.innerHTML = ''; c.dataset.h = '0'; c.dataset.n = '0'; }); }
  // distribui na coluna mais baixa (grade em "alvenaria", igual ao Discord)
  const jaTem = Number(cols[0].dataset.n || 0) + Number(cols[1].dataset.n || 0);
  for (const g of lista.slice(jaTem)) {
    const prop = g.w && g.h ? Math.max(0.4, Math.min(2.5, g.h / g.w)) : 0.75;
    const alvo = Number(cols[0].dataset.h) <= Number(cols[1].dataset.h) ? cols[0] : cols[1];
    alvo.insertAdjacentHTML('beforeend', htmlGif(g));
    alvo.dataset.h = String(Number(alvo.dataset.h) + prop);
    alvo.dataset.n = String(Number(alvo.dataset.n) + 1);
  }
  const est = $('#gif-estado');
  if (fav && !lista.length) est.innerHTML = `<p>${iconeEstrela(false)}<br>Passe o mouse num GIF e clique na estrela pra guardar aqui.</p>`;
  else if (!fav && gifPop.carregando) est.innerHTML = '<div class="gif-carregando"><span></span><span></span><span></span></div>';
  else if (!fav && !lista.length && estado.gifsAtivos) est.innerHTML = `<p>Nenhum GIF${gifPop.q ? ` pra "${esc(gifPop.q)}"` : ''}.</p>`;
  else est.innerHTML = '';
  $('#gif-rodape').textContent = estado.gifsAtivos ? 'GIFs da internet · Shift+clique envia sem fechar' : '';
}
btnGif.addEventListener('click', (e) => { e.stopPropagation(); abrirGifs(); });
elGif.addEventListener('mousedown', (e) => e.stopPropagation());
document.addEventListener('mousedown', (e) => { if (gifPop.aberto && !e.target.closest('#gif-pop, #btn-gif')) fecharGifs(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && gifPop.aberto) { fecharGifs(); inMsg.focus(); } });
elGif.querySelector('.gif-abas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aba]');
  if (b) { gifPop.q = ''; gifQ.value = ''; trocarAba(b.dataset.aba); }
});
$('#gif-cats').addEventListener('click', (e) => {
  const c = e.target.closest('[data-cat]')?.dataset.cat;
  if (c) { gifQ.value = c; gifPop.q = c; trocarAba('alta'); }
});
gifQ.addEventListener('input', () => {
  clearTimeout(gifPop.timer);
  gifPop.timer = setTimeout(() => {
    gifPop.q = gifQ.value.trim();
    if (gifPop.aba !== 'alta') trocarAba('alta'); else { $('#gif-cats').hidden = !!gifPop.q; carregarGifs(true); }
  }, 350);
});
$('#gif-corpo').addEventListener('scroll', () => {
  const c = $('#gif-corpo');
  if (gifPop.aba === 'alta' && gifPop.mais && !gifPop.carregando && c.scrollTop + c.clientHeight > c.scrollHeight - 300) {
    gifPop.pagina++;
    carregarGifs(false);
  }
}, { passive: true });
function gifDaLista(url) {
  return gifPop.lista.find((g) => g.url === url) || (estado.gifsFav || []).find((g) => g.url === url);
}
function alternarFavGif(g) {
  if (!g) return;
  const fav = !ehFav(g.url);
  // muda na hora aqui; o servidor confirma pra todos os aparelhos da conta
  estado.gifsFav = fav ? [g, ...(estado.gifsFav || [])] : (estado.gifsFav || []).filter((x) => x.url !== g.url);
  enviar({ t: 'gif-fav', gif: g, fav });
  aviso(fav ? 'GIF salvo nos favoritos.' : 'GIF tirado dos favoritos.', 2000);
}
elGif.addEventListener('click', (e) => {
  const item = e.target.closest('.gif-item');
  if (!item) return;
  const g = gifDaLista(item.dataset.url);
  if (!g) return;
  if (e.target.closest('[data-fav]')) {
    alternarFavGif(g);
    if (gifPop.aba === 'fav') renderGifs(true);
    else elGif.querySelectorAll(`.gif-item[data-url="${CSS.escape(g.url)}"] .gif-estrela`).forEach((b) => { b.classList.toggle('fav', ehFav(g.url)); b.innerHTML = iconeEstrela(ehFav(g.url)); });
    return;
  }
  if (!ws || ws.readyState !== 1) return aviso('Sem conexão com o servidor.');
  enviar({ t: 'msg', canal: estado.canalAtual, gif: { url: g.url, previa: g.previa, mp4: g.mp4, w: g.w, h: g.h, titulo: g.titulo }, resposta: estado.respondendo?.id });
  if (cfg.somEnviar) som('enviada');
  cancelarResposta();
  if (!e.shiftKey) { fecharGifs(); inMsg.focus(); }
});

// GIF dentro da mensagem
embrulhar('htmlCorpo', (orig) => function (m) {
  let h = orig.call(this, m);
  if (m.gif && m.gif.url) {
    const w = m.gif.w || 300;
    const hh = m.gif.h || 200;
    const larg = Math.min(w, 360, Math.round(300 * (w / hh)));
    h = `<div class="gif-msg" style="width:${Math.max(120, larg)}px;aspect-ratio:${w}/${hh}" data-gif="${esc(m.gif.url)}">
      <img src="${esc(m.gif.url)}" alt="${esc(m.gif.titulo || 'GIF')}" loading="lazy">
      <button type="button" class="gif-estrela${ehFav(m.gif.url) ? ' fav' : ''}" data-fav-msg="${esc(m.id)}" title="Favoritar GIF">${iconeEstrela(ehFav(m.gif.url))}</button><span class="selo-gif">GIF</span></div>` + h;
  }
  return h;
});
embrulhar('resumoMsg', (orig) => function (m) { return !m.texto && m.gif ? 'GIF' : orig.call(this, m); });
$('#mensagens').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fav-msg]');
  if (b) {
    const m = msgPorId(b.dataset.favMsg);
    if (m?.gif) { alternarFavGif(m.gif); b.classList.toggle('fav', ehFav(m.gif.url)); b.innerHTML = iconeEstrela(ehFav(m.gif.url)); }
    e.stopPropagation();
    return;
  }
  const g = e.target.closest('.gif-msg');
  if (g) abrirVisor(g.dataset.gif);
}, true);

// ================================================================== perfil estilo Discord (cartão)
const elCartao = document.createElement('div');
elCartao.id = 'cartao-perfil';
elCartao.className = 'cartao-pop';
elCartao.hidden = true;
document.body.appendChild(elCartao);
const temaValido = (t) => Array.isArray(t) && t.length === 2 && t.every((c) => /^#[0-9a-f]{6}$/i.test(c));
function salaDe(uid) {
  for (const [canal, ps] of Object.entries(estado.voz)) if (ps.some((u) => u.uid === uid)) return estado.canais.voz.find((c) => c.id === canal);
  return null;
}
function htmlCartao(p, { previa = false } = {}) {
  const souEu = p.id === estado.uid;
  const st = previa ? 'online' : statusDe(p.id);
  const tema = temaValido(p.tema) ? p.tema : null;
  const fundoBanner = p.banner && RE_UPLOAD.test(p.banner)
    ? `background:url('${p.banner}') center/cover, ${corSegura(p.bannerCor || p.cor)}`
    : `background:${corSegura(p.bannerCor || p.cor)}`;
  const jogo = !previa && st && estado.jogos.get(p.id);
  const sala = !previa && salaDe(p.id);
  const membro = p.criado ? fmtMembro.format(new Date(p.criado)) : null;
  const estilo = tema ? ` style="--t1:${tema[0]};--t2:${tema[1]}"` : '';
  return `<div class="cartao${tema ? ' com-tema' : ''}"${estilo}>
    <div class="cartao-banner${p.banner ? ' com-imagem' : ''}" style="${fundoBanner}"></div>
    <div class="cartao-topo">
      <div class="cartao-av st-${st || 'offline'}">${htmlAvatar(p, 'av-cartao')}<span class="bolinha-st" title="${st ? NOMES_STATUS[st] : 'Offline'}"></span></div>
      ${!previa && p.statusTexto && st ? `<div class="cartao-balao">${esc(p.statusTexto)}</div>` : ''}
    </div>
    <div class="cartao-corpo">
      <div class="cartao-nome">${esc(p.nome)}</div>
      <div class="cartao-user">@${esc(p.usuario || 'voce')}${p.pronomes ? ` <span class="ponto">•</span> ${esc(p.pronomes)}` : ''}</div>
      ${p.admin ? '<div class="cartao-selos"><span class="selo-cartao" title="Administrador(a) do servidor">👑 Admin</span></div>' : ''}
      ${jogo ? `<div class="cartao-jogo">🎮 Jogando <b>${esc(jogo)}</b></div>` : ''}
      ${sala ? `<div class="cartao-jogo">${icone('alto')} Na call em <b>${esc(sala.nome)}</b></div>` : ''}
      ${p.bio ? `<div class="cartao-secao"><h4>Sobre mim</h4><div class="cartao-bio">${formatar(p.bio)}</div></div>` : ''}
      ${membro ? `<div class="cartao-secao"><h4>Membro desde</h4><div>${esc(membro)}</div></div>` : ''}
      ${previa ? '' : souEu
        ? `<button type="button" class="btn cartao-btn" data-c="editar">${icone('editar')} Editar perfil</button>`
        : p.banida ? '' : `<div class="cartao-conversar"><input type="text" maxlength="4000" placeholder="Conversar com @${esc(p.usuario)}" data-c-msg><button type="button" class="icone" data-c="mais" title="Mais opções">⋯</button></div>`}
    </div>
  </div>`;
}
let cartaoUid = null;
function abrirCartao(uid, x, y, ladoEsquerdo) {
  const p = estado.perfis[uid];
  if (!p) return;
  fecharMenu();
  cartaoUid = uid;
  elCartao.innerHTML = htmlCartao(p);
  elCartao.hidden = false;
  posicionar(elCartao, x, y, { aDireita: !ladoEsquerdo });
  elCartao.querySelector('[data-c-msg]')?.focus({ preventScroll: true });
}
function fecharCartao() { elCartao.hidden = true; elCartao.innerHTML = ''; cartaoUid = null; }
document.addEventListener('mousedown', (e) => { if (!elCartao.hidden && !e.target.closest('#cartao-perfil')) fecharCartao(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !elCartao.hidden) fecharCartao(); });
addEventListener('resize', fecharCartao);
elCartao.addEventListener('click', (e) => {
  const a = e.target.closest('[data-c]')?.dataset.c;
  if (a === 'editar') { fecharCartao(); abrirConfig(true); }
  if (a === 'mais') { const uid = cartaoUid; const r = e.target.getBoundingClientRect(); fecharCartao(); menuUsuario(uid, r.left, r.bottom); }
  const sp = e.target.closest('.spoiler');
  if (sp) sp.classList.add('revelado');
});
elCartao.addEventListener('keydown', (e) => {
  const inp = e.target.closest('[data-c-msg]');
  if (!inp || e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault();
  const texto = inp.value.trim();
  const uid = cartaoUid;
  if (!texto || !uid) return;
  fecharCartao();
  abrirDM(uid);
  enviar({ t: 'msg', canal: idDM(uid), texto });
  if (cfg.somEnviar) som('enviada');
});
// clique numa pessoa abre o cartão (botão direito continua abrindo o menu de volume/DM/banir)
$('#membros').removeEventListener('click', menuNoElemento);
$('#membros').addEventListener('click', (e) => {
  const el = e.target.closest('[data-uid]');
  if (!el || !estado.perfis[el.dataset.uid]) return;
  const r = el.getBoundingClientRect();
  abrirCartao(el.dataset.uid, r.left - 12, r.top, true);
});
$('#lista-voz').addEventListener('click', (e) => {
  const el = e.target.closest('.participante[data-uid]');
  if (!el || !estado.perfis[el.dataset.uid]) return;
  e.stopPropagation();
  const r = el.getBoundingClientRect();
  abrirCartao(el.dataset.uid, r.right + 12, r.top);
}, true);
$('#mensagens').addEventListener('click', (e) => {
  let uid = null;
  let el = e.target.closest('.autor[data-uid], .mencao[data-uid]');
  if (el) uid = el.dataset.uid;
  else {
    el = e.target.closest('.msg > .avatar');
    if (el) uid = msgPorId(el.closest('.msg').dataset.id)?.uid;
  }
  if (!uid || !estado.perfis[uid]) return;
  const r = el.getBoundingClientRect();
  abrirCartao(uid, r.right + 10, r.top);
});
$('#meu-avatar').addEventListener('click', (e) => {
  e.stopPropagation();
  const r = $('#meu-avatar').getBoundingClientRect();
  abrirCartao(estado.uid, r.left, r.top - 420);
});
// o cartão aberto acompanha mudanças (status, jogo, call)
embrulhar('renderMembros', (orig) => function (...a) {
  const r = orig.apply(this, a);
  if (cartaoUid && !elCartao.hidden && !elCartao.contains(document.activeElement)) {
    const p = estado.perfis[cartaoUid];
    if (p) { const { left, top } = elCartao.style; elCartao.innerHTML = htmlCartao(p); elCartao.style.left = left; elCartao.style.top = top; }
  }
  return r;
});

// ---- edição do perfil (nas configurações)
$('#secao-perfil').insertAdjacentHTML('beforeend', `
  <div class="perfil-extra">
    <div class="perfil-extra-campos">
      <div class="rotulo-campo">Banner</div>
      <div class="linha-banner">
        <button type="button" class="btn pequeno" id="btn-banner">Trocar banner</button>
        <button type="button" class="btn pequeno link" id="btn-tirar-banner">Remover imagem</button>
        <label class="cor-inline">Cor <input type="color" id="cfg-banner-cor"></label>
        <input type="file" id="in-banner" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
      </div>
      <label>Pronomes <input id="cfg-pronomes" maxlength="40" placeholder="ex: ele/dele"></label>
      <label>Sobre mim <span class="contador-bio" id="cfg-bio-cont">0/190</span>
        <textarea id="cfg-bio" maxlength="190" rows="3" placeholder="Fale um pouco de você. Dá pra usar **negrito**, *itálico* e links."></textarea>
      </label>
      <div class="rotulo-campo">Tema do perfil</div>
      <div class="linha-tema">
        <label class="check"><input type="checkbox" id="chk-tema"> Usar cores no cartão</label>
        <input type="color" id="cfg-tema1" title="Cor de cima"><input type="color" id="cfg-tema2" title="Cor de baixo">
      </div>
      <div class="temas-prontos" id="temas-prontos"></div>
    </div>
    <div class="perfil-previa"><div class="rotulo-campo">Prévia</div><div id="cfg-previa-cartao"></div></div>
  </div>`);
const TEMAS_PRONTOS = [['#5a0a0f', '#1a0204'], ['#3b1f6e', '#0f0820'], ['#0b3d5c', '#03121c'], ['#0f4d2e', '#04150c'], ['#6b3a0a', '#1c0f02'], ['#5c1047', '#180412'], ['#2b2d31', '#111214'], ['#b3315b', '#3a0c1e']];
$('#temas-prontos').innerHTML = TEMAS_PRONTOS.map(([a, b]) => `<button type="button" data-tema="${a},${b}" style="background:linear-gradient(${a},${b})" title="Usar este tema"></button>`).join('');
const rascunhoExtra = { banner: null, bannerCor: null, bio: '', pronomes: '', tema: null };
function previaPerfil() {
  const p = {
    ...eu(), nome: $('#cfg-nome').value || eu().nome, cor: rascunho.cor, avatar: rascunho.avatar,
    banner: rascunhoExtra.banner, bannerCor: rascunhoExtra.bannerCor, bio: $('#cfg-bio').value, pronomes: $('#cfg-pronomes').value.trim(),
    tema: $('#chk-tema').checked ? [$('#cfg-tema1').value, $('#cfg-tema2').value] : null,
  };
  $('#cfg-previa-cartao').innerHTML = htmlCartao(p, { previa: true });
  $('#cfg-bio-cont').textContent = `${$('#cfg-bio').value.length}/190`;
  $('#btn-tirar-banner').hidden = !rascunhoExtra.banner;
}
embrulhar('abrirConfig', (orig) => async function (...a) {
  const p = eu();
  Object.assign(rascunhoExtra, { banner: p.banner || null, bannerCor: p.bannerCor || null, bio: p.bio || '', pronomes: p.pronomes || '', tema: temaValido(p.tema) ? p.tema : null });
  $('#cfg-bio').value = rascunhoExtra.bio;
  $('#cfg-pronomes').value = rascunhoExtra.pronomes;
  $('#cfg-banner-cor').value = corSegura(rascunhoExtra.bannerCor || p.cor);
  $('#chk-tema').checked = !!rascunhoExtra.tema;
  $('#cfg-tema1').value = rascunhoExtra.tema?.[0] || '#3b1f6e';
  $('#cfg-tema2').value = rascunhoExtra.tema?.[1] || '#0f0820';
  $('#rng-efeitos').value = Math.round(cfg.volEfeitos * 100);
  $('#chk-som-enviar').checked = cfg.somEnviar;
  previaPerfil();
  renderAdminGifs();
  return orig.apply(this, a);
});
embrulhar('renderRascunhoPerfil', (orig) => function (...a) { const r = orig.apply(this, a); if ($('#cfg-previa-cartao')) previaPerfil(); return r; });
for (const id of ['#cfg-bio', '#cfg-pronomes', '#cfg-tema1', '#cfg-tema2', '#chk-tema']) $(id).addEventListener('input', previaPerfil);
$('#chk-tema').addEventListener('change', previaPerfil);
$('#cfg-banner-cor').addEventListener('input', (e) => { rascunhoExtra.bannerCor = e.target.value; previaPerfil(); });
$('#temas-prontos').addEventListener('click', (e) => {
  const t = e.target.closest('[data-tema]')?.dataset.tema;
  if (!t) return;
  const [a, b] = t.split(',');
  $('#cfg-tema1').value = a;
  $('#cfg-tema2').value = b;
  $('#chk-tema').checked = true;
  previaPerfil();
});
$('#btn-banner').addEventListener('click', () => $('#in-banner').click());
$('#btn-tirar-banner').addEventListener('click', () => { rascunhoExtra.banner = null; previaPerfil(); });
// banner no formato do Discord (5:2), 960x384; GIF vai como está pra continuar animado
async function recortarBanner(arquivo) {
  if (arquivo.type === 'image/gif') return arquivo;
  const bmp = await createImageBitmap(arquivo);
  const alvo = 5 / 2;
  let w = bmp.width;
  let h = bmp.height;
  if (w / h > alvo) w = h * alvo; else h = w / alvo;
  const c = document.createElement('canvas');
  c.width = 960;
  c.height = 384;
  c.getContext('2d').drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, 960, 384);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/webp', 0.88));
  return blob && blob.type === 'image/webp' ? blob : new Promise((ok) => c.toBlob(ok, 'image/png'));
}
$('#in-banner').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 8 * 1024 * 1024) return aviso('O banner pode ter no máximo 8 MB.');
  try {
    $('#btn-banner').disabled = true;
    rascunhoExtra.banner = await subirImagem(await recortarBanner(f));
    previaPerfil();
  } catch (err) { aviso('Não deu pra usar essa imagem: ' + err.message); } finally { $('#btn-banner').disabled = false; }
});
// salva junto com o botão "Salvar" das configurações
$('#btn-salvar-config').addEventListener('click', () => {
  const p = eu();
  const tema = $('#chk-tema').checked ? [$('#cfg-tema1').value, $('#cfg-tema2').value] : null;
  const novo = {
    bio: $('#cfg-bio').value.trim(), pronomes: $('#cfg-pronomes').value.trim(),
    banner: rascunhoExtra.banner, bannerCor: rascunhoExtra.bannerCor, tema,
  };
  const mudou = novo.bio !== (p.bio || '') || novo.pronomes !== (p.pronomes || '') || novo.banner !== (p.banner || null) ||
    novo.bannerCor !== (p.bannerCor || null) || JSON.stringify(tema) !== JSON.stringify(temaValido(p.tema) ? p.tema : null);
  if (mudou) enviar({ t: 'perfil', ...novo });
});

// ================================================================== voltar e avançar entre conversas (M4 / M5)
const nav = { pilha: [], i: -1, navegando: false, ultimo: 0 };
function registrarNav(item) {
  if (nav.navegando) return;
  const atual = nav.pilha[nav.i];
  if (atual && atual.tipo === item.tipo && atual.id === item.id) return;
  nav.pilha = nav.pilha.slice(0, nav.i + 1);
  nav.pilha.push(item);
  if (nav.pilha.length > 60) nav.pilha.shift();
  nav.i = nav.pilha.length - 1;
}
function valido(item) {
  if (item.tipo === 'voz') return !!voz.canal;
  return !!estado.mensagens[item.id] || estado.canais.texto.some((c) => c.id === item.id) || ehDM(item.id) || ehVoz(item.id);
}
function navegar(passo) {
  let j = nav.i + passo;
  while (j >= 0 && j < nav.pilha.length && !valido(nav.pilha[j])) j += passo;
  if (j < 0 || j >= nav.pilha.length) return false;
  nav.i = j;
  const item = nav.pilha[j];
  nav.navegando = true;
  try {
    if (item.tipo === 'voz') mostrarVista('voz');
    else if (ehVoz(item.id) && voz.canal === item.id) { mostrarVista('voz'); alternarChatCall(true); }
    else abrirCanal(item.id);
  } finally { nav.navegando = false; }
  return true;
}
embrulhar('abrirCanal', (orig) => function (id, ...a) {
  const r = orig.call(this, id, ...a);
  registrarNav({ tipo: 'canal', id });
  return r;
});
embrulhar('mostrarVista', (orig) => function (v, ...a) {
  const r = orig.call(this, v, ...a);
  if (v === 'voz' && voz.canal) registrarNav({ tipo: 'voz', id: voz.canal });
  return r;
});
const usaBotaoNoPTT = (botao) => cfg.modoEntrada === 'ptt' && cfg.teclaPTT?.code === 'Mouse' + botao;
function navPorBotao(e) {
  if (e.button !== 3 && e.button !== 4) return;
  if (usaBotaoNoPTT(e.button)) return;
  e.preventDefault();
  if (e.type !== 'mouseup') return;
  nav.ultimo = performance.now();
  navegar(e.button === 3 ? -1 : 1);
}
addEventListener('mousedown', navPorBotao, true);
addEventListener('mouseup', navPorBotao, true);
addEventListener('auxclick', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);
addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (campoDeTexto(document.activeElement) && document.activeElement.value) return; // Alt+seta num texto escrito não troca de conversa
  e.preventDefault();
  navegar(e.key === 'ArrowLeft' ? -1 : 1);
});
// app de Windows: botões "voltar/avançar" do mouse e do teclado chegam também por aqui
desk.aoNavegar?.((dir) => {
  if (performance.now() - nav.ultimo < 400) return; // já tratado pelo clique do mouse
  navegar(dir === 'frente' ? 1 : -1);
});
if (estado.canalAtual) registrarNav({ tipo: 'canal', id: estado.canalAtual });

// ================================================================== admin: GIFs e monitor do servidor
$('#secao-admin').insertAdjacentHTML('beforeend', `
  <div class="adm-extra">
    <div class="adm-gifs">
      <div class="rotulo-campo">GIFs <span id="adm-gif-status" class="selo"></span></div>
      <div class="gif-config-linha"><select id="adm-gif-prov"><option value="klipy">KLIPY</option><option value="giphy">GIPHY</option></select>
        <input id="adm-gif-chave" placeholder="Chave da API (klipy.com/developers ou developers.giphy.com)" autocomplete="off">
        <button type="button" class="btn pequeno" id="adm-gif-salvar">Salvar</button></div>
      <small id="adm-gif-msg">A chave fica só no servidor (não vai no backup). Deixe vazio e salve pra desligar.</small>
    </div>
    <button type="button" class="btn" id="adm-monitor">📊 Monitor do servidor</button>
  </div>`);
function renderAdminGifs() {
  const s = $('#adm-gif-status');
  if (!s) return;
  s.textContent = estado.gifsAtivos ? 'LIGADOS' : 'DESLIGADOS';
  s.className = 'selo' + (estado.gifsAtivos ? '' : ' ban');
}
$('#adm-gif-salvar').addEventListener('click', salvarChaveGif);

const dlgMon = document.createElement('dialog');
dlgMon.id = 'dlg-monitor';
dlgMon.className = 'dialogo dlg-monitor';
dlgMon.innerHTML = `<div class="dlg-cab"><h2>📊 Monitor do servidor</h2><span class="mon-atualizado" id="mon-atualizado"></span><button type="button" class="icone fechar" id="mon-fechar" title="Fechar">✕</button></div>
  <div class="dlg-corpo mon-corpo" id="mon-corpo"><p class="mon-carregando">Carregando…</p></div>`;
document.body.appendChild(dlgMon);
const mon = { timer: null, filtro: 'todos', rolarLogs: true, dados: null };
function sparkline(valores, max, cor) {
  if (!valores.length) return '';
  const W = 220;
  const H = 46;
  const m = Math.max(max || 0, ...valores, 1e-9);
  const pts = valores.map((v, i) => `${((i / Math.max(1, valores.length - 1)) * W).toFixed(1)},${(H - (v / m) * (H - 4) - 2).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="0,${H} ${pts} ${W},${H}" fill="${cor}22" stroke="none"/><polyline points="${pts}" fill="none" stroke="${cor}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
const barra = (pct, cor) => `<div class="mon-barra"><div style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%;background:${pct > 90 ? '#f23f43' : pct > 75 ? '#f0b232' : cor}"></div></div>`;
function renderMonitor(d) {
  const a = d.amostras || [];
  const ult = a.at(-1) || {};
  const s = d.sistema;
  const memPct = (s.mem.usada / s.mem.total) * 100;
  const discoPct = s.disco ? ((s.disco.total - s.disco.livre) / s.disco.total) * 100 : null;
  const cartao = (titulo, valor, sub, extra = '') => `<div class="mon-cartao"><div class="mon-titulo">${titulo}</div><div class="mon-valor">${valor}</div><div class="mon-sub">${sub}</div>${extra}</div>`;
  const salas = d.uso.salas.map((x) => `<div class="mon-sala"><b>${esc(x.nome)}</b> <span>${x.pessoas.length ? x.pessoas.map(esc).join(', ') : '<i>vazia</i>'}</span>${x.telas ? ` <span class="selo">${x.telas} TELA${x.telas > 1 ? 'S' : ''}</span>` : ''}${x.assistindo ? ' <span class="selo">ASSISTINDO</span>' : ''}</div>`).join('');
  const linhas = (d.logs || []).filter((l) => mon.filtro === 'todos' || l.nivel !== 'log');
  const ok = (v) => (v ? '<span class="mon-ok">✓</span>' : '<span class="mon-nao">✗</span>');
  $('#mon-corpo').innerHTML = `
    <div class="mon-grade">
      ${cartao('CPU', `${(ult.cpu ?? 0).toFixed(0)}%`, `${s.nucleos} núcleo(s) · carga ${s.carga.map((x) => x.toFixed(2)).join(' / ')}`, sparkline(a.map((x) => x.cpu), 100, '#5865f2'))}
      ${cartao('Memória', `${memPct.toFixed(0)}%`, `${fmtBytes(s.mem.usada)} de ${fmtBytes(s.mem.total)}${s.mem.swapTotal ? ` · swap ${fmtBytes(s.mem.swapUsada)}` : ''}`, sparkline(a.map((x) => x.mem), s.mem.total, '#23a55a'))}
      ${cartao('Rede', `↓ ${fmtBytes(ult.rx || 0)}/s`, `↑ ${fmtBytes(ult.tx || 0)}/s`, sparkline(a.map((x) => (x.rx || 0) + (x.tx || 0)), 0, '#00b0f4'))}
      ${cartao('Disco', discoPct == null ? '—' : `${discoPct.toFixed(0)}%`, s.disco ? `${fmtBytes(s.disco.total - s.disco.livre)} de ${fmtBytes(s.disco.total)} · livre ${fmtBytes(s.disco.livre)}` : 'indisponível', discoPct == null ? '' : barra(discoPct, '#9b84ec'))}
      ${cartao('Online agora', `${d.uso.online}`, `${d.uso.conexoes} conexão(ões) · ${d.uso.contas} conta(s)`)}
      ${cartao('Em call', `${d.uso.emVoz}`, `${d.uso.salas.filter((x) => x.pessoas.length).length} sala(s) ocupada(s)`)}
      ${cartao('Mensagens', `${d.uso.mensagens.toLocaleString('pt-BR')}`, `${d.uso.canais} canais · ${d.uso.dms} conversa(s) direta(s)`)}
      ${cartao('No ar há', fmtDur((d.agora - d.app.inicio) / 1000), `servidor ligado há ${fmtDur(s.uptime)}`)}
    </div>
    <div class="mon-duas">
      <section class="mon-bloco"><h3>Salas de voz</h3>${salas || '<i>nenhuma</i>'}</section>
      <section class="mon-bloco"><h3>App</h3>
        <div class="mon-kv"><span>Versão</span><b>${esc(String(d.app.versao).slice(0, 12))}</b><span>Node.js</span><b>${esc(d.app.node)}</b>
        <span>Memória do app</span><b>${fmtBytes(d.app.rss)} (heap ${fmtBytes(d.app.heap)})</b><span>CPU do app</span><b>${(ult.cpuApp ?? 0).toFixed(1)}%</b>
        <span>Atraso do processamento</span><b>${(ult.loop ?? 0).toFixed(1)} ms</b></div>${sparkline(a.map((x) => x.loop || 0), 50, '#f0b232')}
      </section>
      <section class="mon-bloco"><h3>Máquina</h3>
        <div class="mon-kv"><span>Nome</span><b>${esc(s.host)}</b><span>Sistema</span><b>${esc(s.so)} (${esc(s.arq)})</b><span>Processador</span><b>${esc(s.modeloCpu || '—')}</b></div>
      </section>
      <section class="mon-bloco"><h3>Dados</h3>
        <div class="mon-kv"><span>Arquivos enviados</span><b>${d.dados.uploads ? `${d.dados.uploads.n} · ${fmtBytes(d.dados.uploads.bytes)}` : '—'}</b>
        <span>Banco (JSON)</span><b>${d.dados.json ? fmtBytes(d.dados.json.bytes) : '—'}</b>
        <span>Backups</span><b>${d.dados.backups ? `${d.dados.backups.n} · ${fmtBytes(d.dados.backups.bytes)}` : '—'}</b>
        <span>Último backup</span><b>${d.dados.ultimoBackup ? `há ${fmtDur((d.agora - d.dados.ultimoBackup) / 1000)}` : 'nunca'}${d.dados.backupFora ? ' (cópia fora da VM ✓)' : ''}</b>
        <span>Contas / admins / banidas</span><b>${d.uso.contas} / ${d.uso.admins} / ${d.uso.banidas}</b><span>Sessões abertas</span><b>${d.uso.sessoes}</b></div>
      </section>
      <section class="mon-bloco"><h3>Configuração</h3>
        <div class="mon-kv"><span>TURN (call atrás de firewall)</span><b>${ok(d.config.turn)}</b><span>GIFs</span><b>${d.config.gifs ? esc(d.config.gifs.toUpperCase()) : ok(false)}</b>
        <span>Código de convite</span><b>${ok(d.config.convite)}</b><span>Prévia de links</span><b>${ok(d.config.previas)}</b>
        <span>Soundboard</span><b>${d.uso.sons} som(ns)</b><span>Lembretes marcados</span><b>${d.uso.lembretes}</b></div>
      </section>
    </div>
    <section class="mon-bloco mon-logs-bloco"><h3>Logs do servidor
      <span class="mon-filtros"><button type="button" class="btn pequeno link${mon.filtro === 'todos' ? ' ativo' : ''}" data-filtro="todos">Tudo</button><button type="button" class="btn pequeno link${mon.filtro === 'erros' ? ' ativo' : ''}" data-filtro="erros">Só avisos e erros</button><button type="button" class="btn pequeno link" data-copiar>Copiar</button></span></h3>
      <pre class="mon-logs" id="mon-logs">${linhas.map((l) => `<span class="lg-${l.nivel}">${esc(new Date(l.ts).toLocaleTimeString('pt-BR'))}  ${esc(l.texto)}</span>`).join('\n') || '<i>sem logs ainda</i>'}</pre>
    </section>`;
  const pre = $('#mon-logs');
  if (mon.rolarLogs) pre.scrollTop = pre.scrollHeight;
  pre.addEventListener('scroll', () => { mon.rolarLogs = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20; }, { passive: true });
  $('#mon-atualizado').textContent = 'atualiza a cada 2 s';
}
async function atualizarMonitor() {
  try {
    mon.dados = await postar('/api/monitor', {});
    if (dlgMon.open) renderMonitor(mon.dados);
  } catch (e) {
    $('#mon-corpo').innerHTML = `<p class="mon-carregando">Não consegui ler o monitor: ${esc(e.message)}</p>`;
  }
}
function abrirMonitor() {
  if (!eu().admin) return;
  mon.rolarLogs = true;
  dlgMon.showModal();
  atualizarMonitor();
  clearInterval(mon.timer);
  mon.timer = setInterval(() => { if (dlgMon.open && !document.hidden) atualizarMonitor(); }, 2000);
}
dlgMon.addEventListener('close', () => clearInterval(mon.timer));
$('#mon-fechar').addEventListener('click', () => dlgMon.close());
$('#adm-monitor').addEventListener('click', abrirMonitor);
$('#mon-corpo').addEventListener('click', (e) => {
  const f = e.target.closest('[data-filtro]')?.dataset.filtro;
  if (f) { mon.filtro = f; mon.rolarLogs = true; if (mon.dados) renderMonitor(mon.dados); }
  if (e.target.closest('[data-copiar]') && mon.dados) {
    const txt = (mon.dados.logs || []).map((l) => `${new Date(l.ts).toISOString()} [${l.nivel}] ${l.texto}`).join('\n');
    navigator.clipboard?.writeText(txt).then(() => aviso('Logs copiados.', 2000));
  }
});

// ================================================================== atalhos globais configuráveis (app de PC)
// Antes eram fixos: Ctrl+Shift+M (mutar) e Ctrl+Shift+D (ensurdecer). Dentro do jogo isso é agachar + correr +
// andar, então a pessoa era mutada "do nada". Agora começam desligados e cada um escolhe a combinação.
const atalhos = (() => {
  let salvo = null;
  try { salvo = JSON.parse(localStorage.getItem('atalhosGlobais') || 'null'); } catch { /* ok */ }
  // versão 2: quem tinha os antigos perde mutar/ensurdecer (eram a causa do mudo sozinho); o clipe continua
  if (!salvo || salvo.v !== 2) salvo = { v: 2, mudo: '', surdo: '', clipe: 'CommandOrControl+Shift+X' };
  return salvo;
})();
const NOMES_ATALHO = { mudo: 'Mutar / desmutar', surdo: 'Ensurdecer', clipe: 'Salvar clipe' };
function nomeAtalho(t) {
  if (!t) return 'nenhum';
  return t.replace('CommandOrControl', navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl').replace('Super', 'Win').replace(/\+/g, ' + ').replace(/ \+  \+ $/, ' + +');
}
function teclaElectron(e) {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit[0-9]$/.test(c)) return c.slice(5);
  if (/^Numpad[0-9]$/.test(c)) return 'num' + c.slice(6);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(c)) return c;
  return {
    Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Space: 'Space', Tab: 'Tab',
    Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'",
    BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`',
  }[c] || null;
}
function comboDoEvento(e) {
  const tecla = teclaElectron(e);
  if (!tecla) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  // sozinha só as teclas F (uma letra sozinha travaria a digitação no PC inteiro)
  if (!mods.length && !/^F\d+$/.test(tecla)) return null;
  return [...mods, tecla].join('+');
}
// combinações que quase todo jogo usa: avisar antes de aceitar
function arriscado(combo) {
  const p = combo.split('+');
  const tecla = p.at(-1);
  const soCtrlShift = p.length === 3 && p[0] === 'CommandOrControl' && p[1] === 'Shift';
  const soUm = p.length === 2 && ['CommandOrControl', 'Shift'].includes(p[0]);
  return (soCtrlShift || soUm) && /^([A-Z0-9]|Space|Tab)$/.test(tecla);
}
let resultadoAtalhos = {};
async function aplicarAtalhos() {
  if (!desk.definirAtalhos) return;
  try { resultadoAtalhos = (await desk.definirAtalhos(atalhos)) || {}; } catch { resultadoAtalhos = {}; }
  renderAtalhos();
}
function salvarAtalhos() {
  localStorage.setItem('atalhosGlobais', JSON.stringify(atalhos));
  aplicarAtalhos();
}
function renderAtalhos() {
  const box = $('#atalhos-globais');
  if (!box) return;
  box.hidden = !desk.definirAtalhos;
  for (const linha of box.querySelectorAll('.linha-atalho')) {
    const a = linha.dataset.atalho;
    if (linha.classList.contains('gravando')) continue;
    const kbd = linha.querySelector('kbd');
    kbd.textContent = nomeAtalho(atalhos[a]);
    const r = resultadoAtalhos[a];
    kbd.classList.toggle('erro', r === 'ocupado' || r === 'invalido');
    kbd.title = r === 'ocupado' ? 'Outro programa já usa essa combinação. Escolha outra.' : r === 'invalido' ? 'Combinação inválida' : '';
    linha.querySelector('[data-limpar]').disabled = !atalhos[a];
  }
}
let gravandoAtalho = null;
function pararGravacaoAtalho() {
  if (!gravandoAtalho) return;
  gravandoAtalho.linha.classList.remove('gravando');
  removeEventListener('keydown', gravandoAtalho.ouvir, true);
  gravandoAtalho = null;
  renderAtalhos();
}
function gravarAtalho(linha) {
  pararGravacaoAtalho();
  const a = linha.dataset.atalho;
  linha.classList.add('gravando');
  linha.querySelector('kbd').textContent = 'aperte a combinação… (Esc cancela)';
  const ouvir = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return pararGravacaoAtalho();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const combo = comboDoEvento(e);
    if (!combo) { linha.querySelector('kbd').textContent = 'use Ctrl/Alt + tecla, ou uma tecla F'; return; }
    const repetido = Object.entries(atalhos).find(([k, v]) => k !== a && k !== 'v' && v === combo);
    if (repetido) { linha.querySelector('kbd').textContent = `já usado em "${NOMES_ATALHO[repetido[0]]}"`; return; }
    pararGravacaoAtalho();
    if (arriscado(combo) && !confirm(`${nomeAtalho(combo)} é uma combinação que muitos jogos usam (agachar, correr, andar…). Se apertar no jogo, vai ${a === 'clipe' ? 'salvar um clipe' : 'mutar você'}.\n\nUsar mesmo assim?`)) return;
    atalhos[a] = combo;
    salvarAtalhos();
  };
  gravandoAtalho = { linha, ouvir };
  addEventListener('keydown', ouvir, true);
}
$('#atalhos-globais')?.addEventListener('click', (e) => {
  const linha = e.target.closest('.linha-atalho');
  if (!linha) return;
  if (e.target.closest('[data-gravar]')) gravarAtalho(linha);
  if (e.target.closest('[data-limpar]')) { pararGravacaoAtalho(); atalhos[linha.dataset.atalho] = ''; salvarAtalhos(); }
});
// quando um atalho global dispara, a pessoa fica sabendo (e sabe qual tecla foi)
desk.aoAtalho?.((acao) => {
  if (acao === 'clipe') { if (typeof salvarClipe === 'function') salvarClipe(); return; }
  if (!voz.canal) return;
  if (acao === 'mudo') alternarMudo();
  if (acao === 'surdo') alternarSurdo();
  const estadoTxt = acao === 'mudo' ? (voz.mudo ? 'Microfone mutado' : 'Microfone ligado') : (voz.surdo ? 'Áudio desligado (surdo)' : 'Voltou a ouvir');
  mostrarToastSom(`⌨️ ${estadoTxt} pelo atalho <kbd>${esc(nomeAtalho(atalhos[acao]))}</kbd>`);
});
embrulhar('abrirConfig', (orig) => async function (...a) { const r = await orig.apply(this, a); renderAtalhos(); return r; });
aplicarAtalhos();

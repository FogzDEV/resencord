'use strict';
/*
 * Resencord — recursos extras do cliente. Carrega depois do app.js e usa as mesmas variáveis
 * (estado, cfg, voz, enviar, renderMensagens…). Aqui ficam: menções e não lidas, DMs, edição,
 * reações, fixadas, busca, arquivos, mensagens de voz, prévias, enquetes, eventos, soundboard,
 * assistir junto, chat na call, aperte-para-falar, clipes e "jogando".
 */

const desk = window.resencordDesktop || {};
const RE_ARQUIVO = /^\/uploads\/[a-f0-9]{32}\.[a-z0-9]{1,8}$/;
const normalizar = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const pad2 = (n) => String(n).padStart(2, '0');
function fmtTamanho(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return Math.round(b / 1024) + ' KB';
  return (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
}
function fmtDuracao(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`;
}

// ================================================================== canais, DMs e não lidas
const ehDM = (id) => /^d-[a-f0-9]{16}-[a-f0-9]{16}$/.test(id || '');
const ehVoz = (id) => estado.canais.voz.some((c) => c.id === id);
const outroDaDM = (id) => id.slice(2).split('-').find((u) => u !== estado.uid) || estado.uid;
const idDM = (uid) => 'd-' + [estado.uid, uid].sort().join('-');
function infoCanal(id) {
  const t = estado.canais.texto.find((c) => c.id === id);
  if (t) return { tipo: 'texto', nome: t.nome, rotulo: '#' + t.nome };
  const v = estado.canais.voz.find((c) => c.id === id);
  if (v) return { tipo: 'voz', nome: v.nome, rotulo: '🔊 ' + v.nome };
  if (ehDM(id)) { const p = perfil(outroDaDM(id)); return { tipo: 'dm', nome: p.nome, rotulo: '@' + p.nome }; }
  return { tipo: '?', nome: '', rotulo: '' };
}
const chatAberto = () => estado.vista === 'chat' || (estado.vista === 'voz' && estado.chatNaCall);
const canalVisivel = (id) => chatAberto() && estado.canalAtual === id;
const importante = (m) => m.uid !== estado.uid && (meMenciona(m) || ehDM(m.canal));
const canaisSilenciados = new Set(lerJSON('canaisSilenciados', []));
// o chat de uma sala de voz só avisa quem está na call
const canalSilenciado = (id) => canaisSilenciados.has(id) || (ehVoz(id) && voz.canal !== id);

function recalcularNaoLidas() {
  estado.naoLidas = {};
  estado.mencoesN = {};
  for (const [canal, arr] of Object.entries(estado.mensagens)) {
    const lido = estado.lidas[canal] || 0;
    const novas = arr.filter((m) => m.ts > lido && m.uid !== estado.uid);
    estado.naoLidas[canal] = novas.length;
    estado.mencoesN[canal] = novas.filter(importante).length;
  }
}
const filaLido = new Map();
let timerLido = null;
function marcarLido(canal) {
  if (!canal) return;
  estado.naoLidas[canal] = 0;
  estado.mencoesN[canal] = 0;
  const ultimo = estado.mensagens[canal]?.at(-1)?.ts || 0;
  if (ultimo > (estado.lidas[canal] || 0)) {
    estado.lidas[canal] = ultimo;
    filaLido.set(canal, ultimo);
    clearTimeout(timerLido);
    timerLido = setTimeout(() => { for (const [c, ts] of filaLido) enviar({ t: 'lido', canal: c, ts }); filaLido.clear(); }, 1000);
  }
}
function abrirDM(uid) {
  if (!uid || uid === estado.uid || !estado.perfis[uid]) return;
  const id = idDM(uid);
  estado.mensagens[id] ||= [];
  abrirCanal(id);
}
function menuCanal(id, x, y) {
  const sil = canaisSilenciados.has(id);
  const h = `<button type="button" class="item" data-a="lido">Marcar como lido</button>` +
    (ehDM(id) ? '' : `<button type="button" class="item" data-a="silenciar">${icone(sil ? 'alto' : 'alto_off')} ${sil ? 'Voltar a avisar' : 'Silenciar canal'}<small>${sil ? '' : 'Só menções e respostas avisam'}</small></button>`);
  abrirMenu(x, y, h, (menu) => menu.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    fecharMenu();
    if (a === 'lido') marcarLido(id);
    if (a === 'silenciar') {
      if (sil) canaisSilenciados.delete(id); else canaisSilenciados.add(id);
      localStorage.setItem('canaisSilenciados', JSON.stringify([...canaisSilenciados]));
    }
    renderCanais();
  }));
}

// ================================================================== eventos do servidor (os que o app.js não trata)
function tratarExtra(m) {
  const arr = estado.mensagens[m.canal];
  const x = m.id && arr ? arr.find((y) => y.id === m.id) : null;
  switch (m.t) {
    case 'editada':
      if (!x) return;
      Object.assign(x, { texto: m.texto, editado: m.editado, mencoes: m.mencoes, todos: m.todos });
      if (m.previa) x.previa = m.previa; else delete x.previa;
      atualizarMensagem(m.canal, m.id);
      break;
    case 'reacoes':
      if (x) { x.reacoes = m.reacoes; atualizarMensagem(m.canal, m.id); }
      break;
    case 'fixada':
      if (x) { if (m.fixada) x.fixada = true; else delete x.fixada; atualizarMensagem(m.canal, m.id); }
      if (painel.tipo === 'fixadas' && painel.canal === m.canal) enviar({ t: 'fixadas', canal: m.canal });
      if (m.uid !== estado.uid && canalVisivel(m.canal)) aviso(`${perfil(m.uid).nome} ${m.fixada ? 'fixou' : 'desafixou'} uma mensagem.`);
      break;
    case 'fixadas':
      renderFixadas(m);
      break;
    case 'enquete':
      if (x) { x.enquete = m.enquete; atualizarMensagem(m.canal, m.id); }
      break;
    case 'evento':
      if (x) { x.evento = m.evento; atualizarMensagem(m.canal, m.id); }
      break;
    case 'previa':
      if (x) { x.previa = m.previa; atualizarMensagem(m.canal, m.id); }
      break;
    case 'historico':
      receberHistorico(m);
      break;
    case 'busca':
      renderBusca(m);
      break;
    case 'sons':
      estado.sons = m.sons;
      if (!$('#menu-ctx').hidden && $('#menu-ctx').classList.contains('menu-sons')) desenharSons($('#menu-ctx'));
      break;
    case 'som-tocou':
      tocarSomBoard(m.id, m.uid);
      break;
    case 'assistir':
      tratarAssistir(m);
      break;
  }
}

// ================================================================== histórico antigo e "ir para mensagem"
const pedidosHist = new Map();
function carregarAntigas(canal, ate) {
  if (pedidosHist.has(canal)) return pedidosHist.get(canal).promessa;
  const arr = estado.mensagens[canal] || [];
  let resolver;
  const promessa = new Promise((r) => { resolver = r; });
  pedidosHist.set(canal, { resolver, promessa });
  enviar({ t: 'historico', canal, antes: arr[0]?.id || null, antesTs: arr[0]?.ts || Date.now() + 1e7, ate });
  setTimeout(() => { if (pedidosHist.get(canal)?.promessa === promessa) { pedidosHist.delete(canal); resolver(); } }, 10000);
  return promessa;
}
function receberHistorico(m) {
  const arr = (estado.mensagens[m.canal] ||= []);
  const ids = new Set(arr.map((x) => x.id));
  arr.unshift(...m.msgs.filter((x) => !ids.has(x.id)));
  estado.temMais[m.canal] = m.mais;
  if (canalVisivel(m.canal)) {
    const box = $('#mensagens');
    const doFim = box.scrollHeight - box.scrollTop;
    renderMensagens(true);
    box.scrollTop = box.scrollHeight - doFim;
  }
  const p = pedidosHist.get(m.canal);
  pedidosHist.delete(m.canal);
  p?.resolver();
}
async function irPara(canal, id) {
  if (!canalVisivel(canal)) abrirCanal(canal);
  if (!(estado.mensagens[canal] || []).some((x) => x.id === id) && estado.temMais[canal]) await carregarAntigas(canal, id);
  requestAnimationFrame(() => irParaMensagem(id));
}

// ================================================================== painel lateral (busca e fixadas)
const painel = { tipo: null, canal: null, q: '' };
function abrirPainel(tipo, titulo) {
  painel.tipo = tipo;
  $('#painel').hidden = false;
  $('#membros').hidden = true;
  $('#painel-titulo').textContent = titulo;
  $('#painel-corpo').innerHTML = '<div class="painel-vazio">Carregando…</div>';
}
function fecharPainel() {
  painel.tipo = null;
  $('#painel').hidden = true;
  $('#membros').hidden = false;
}
$('#painel-fechar').addEventListener('click', fecharPainel);
function destacar(texto, termos) {
  let h = esc(texto.length > 300 ? texto.slice(0, 300) + '…' : texto);
  for (const t of termos) {
    if (t.length < 2) continue;
    h = h.replace(new RegExp(esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (x) => `<mark>${x}</mark>`);
  }
  return h;
}
function htmlItemPainel(canal, m, termos) {
  const p = autorDe(m);
  return `<div class="item-painel" data-canal="${esc(canal)}" data-id="${esc(m.id)}">
    <div class="ip-cab"><span class="ip-canal">${esc(infoCanal(canal).rotulo)}</span><span>${esc(rotuloData(m.ts))}</span></div>
    <div class="ip-msg">${avatarDe(m, 'pequeno')}<div class="ip-corpo"><b style="color:${corSegura(p.cor)}">${esc(p.nome)}</b><div class="ip-texto">${destacar(resumoMsg(m), termos)}</div></div></div>
    ${painel.tipo === 'fixadas' ? '<button type="button" class="btn pequeno link" data-desafixar>Desafixar</button>' : ''}</div>`;
}
$('#painel-corpo').addEventListener('click', (e) => {
  const item = e.target.closest('.item-painel');
  if (!item) return;
  if (e.target.closest('[data-desafixar]')) return enviar({ t: 'fixar', canal: item.dataset.canal, id: item.dataset.id, fixada: false });
  irPara(item.dataset.canal, item.dataset.id);
  if (matchMedia('(max-width: 1000px)').matches) fecharPainel();
});
$('#btn-fixadas').addEventListener('click', () => {
  if (painel.tipo === 'fixadas' && painel.canal === estado.canalAtual) return fecharPainel();
  abrirPainel('fixadas', 'Mensagens fixadas');
  painel.canal = estado.canalAtual;
  enviar({ t: 'fixadas', canal: painel.canal });
});
function renderFixadas(m) {
  if (painel.tipo !== 'fixadas' || m.canal !== painel.canal) return;
  $('#painel-titulo').textContent = `Fixadas em ${infoCanal(m.canal).rotulo}`;
  $('#painel-corpo').innerHTML = m.msgs.length ? m.msgs.map((x) => htmlItemPainel(m.canal, x, [])).join('')
    : `<div class="painel-vazio">${icone('fixar')}<p>Nenhuma mensagem fixada aqui ainda.</p><small>Passe o mouse numa mensagem e clique no alfinete. Bom pra guardar IP de servidor, senhas do Wi-Fi e combinados.</small></div>`;
}
$('#form-busca').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#in-busca').value.trim();
  if (!q) return;
  abrirPainel('busca', 'Resultados da busca');
  painel.q = q;
  enviar({ t: 'buscar', q });
});
$('#in-busca').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('#in-busca').value = ''; if (painel.tipo === 'busca') fecharPainel(); $('#in-busca').blur(); }
});
$('#in-busca').title = 'Busca em todas as mensagens. Filtros: de:usuario  em:canal  tem:imagem, arquivo, link, video, audio, enquete ou evento';
function renderBusca(m) {
  if (painel.tipo !== 'busca' || m.q !== painel.q) return;
  const termos = normalizar(m.q).replace(/\b(de|em|tem):\S+/g, ' ').split(/\s+/).filter(Boolean);
  $('#painel-titulo').textContent = m.resultados.length ? `${m.resultados.length === 60 ? '60+' : m.resultados.length} resultado${m.resultados.length === 1 ? '' : 's'}` : 'Nada encontrado';
  $('#painel-corpo').innerHTML = m.resultados.length ? m.resultados.map((r) => htmlItemPainel(r.canal, r.msg, termos)).join('')
    : `<div class="painel-vazio">${icone('buscar')}<p>Nenhuma mensagem com "${esc(m.q)}".</p><small>Filtros: <code>de:usuario</code> <code>em:canal</code> <code>tem:imagem</code> <code>tem:arquivo</code> <code>tem:link</code> <code>tem:video</code> <code>tem:audio</code> <code>tem:enquete</code></small></div>`;
}

// ================================================================== emojis e reações
const REACOES_RAPIDAS = ['👍', '😂', '❤️', '🔥', '😮', '😭'];
const EMOJIS = ['👍', '👎', '😂', '🤣', '😭', '😍', '🥰', '😎', '🤔', '😮', '😱', '😡', '🥺', '😅', '🙏', '👏', '🔥', '💯', '❤️', '💔',
  '💀', '🎉', '✅', '❌', '👀', '🤡', '💩', '🫡', '🤝', '🙌', '😴', '🤯', '🥳', '😈', '👑', '🎮', '⚽', '🍕', '🍺', '☕',
  '⭐', '🤮', '🤨', '😬', '🫠', '🗿', '🐐', '🚀', '😏', '😇', '🥲', '😤', '🤓', '👻', '🙈', '💪', '🤙', '✌️', '🫶', '❓'];
let emojisRecentes = lerJSON('emojisRecentes', []);
function usarEmoji(em) {
  emojisRecentes = [em, ...emojisRecentes.filter((e) => e !== em)].slice(0, 8);
  localStorage.setItem('emojisRecentes', JSON.stringify(emojisRecentes));
}
function escolherEmoji(x, y, cb, acima) {
  const botoes = (lista) => lista.map((em) => `<button type="button" class="em" data-em="${em}">${em}</button>`).join('');
  const h = `<div class="seletor-emoji">${emojisRecentes.length ? `<div class="se-titulo">Usados recentemente</div><div class="se-grade">${botoes(emojisRecentes)}</div>` : ''}
    <div class="se-titulo">Emojis</div><div class="se-grade">${botoes(EMOJIS)}</div></div>`;
  abrirMenu(x, y, h, (menu) => menu.addEventListener('click', (e) => {
    const em = e.target.closest('[data-em]')?.dataset.em;
    if (!em) return;
    fecharMenu();
    usarEmoji(em);
    cb(em);
  }), acima);
}
function reagir(id, emoji) {
  if (!id || !emoji) return;
  usarEmoji(emoji);
  enviar({ t: 'reagir', canal: estado.canalAtual, id, emoji });
}
function htmlReacoes(m) {
  return `<div class="reacoes">${Object.entries(m.reacoes).map(([em, quem]) => {
    const nomes = quem.map((u) => perfil(u).nome).join(', ');
    return `<button type="button" class="reacao${quem.includes(estado.uid) ? ' minha' : ''}" data-reacao="${esc(em)}" title="${esc(nomes)}">${esc(em)}<b>${quem.length}</b></button>`;
  }).join('')}<button type="button" class="reacao add" data-reagir="${esc(m.id)}" title="Adicionar reação">${icone('emoji')}</button></div>`;
}
$('#btn-emoji').addEventListener('click', (e) => {
  e.stopPropagation();
  const r = $('#btn-emoji').getBoundingClientRect();
  escolherEmoji(r.right - 330, r.top, (em) => {
    const ini = inMsg.selectionStart ?? inMsg.value.length;
    inMsg.setRangeText(em, ini, inMsg.selectionEnd ?? ini, 'end');
    inMsg.focus();
    ajustarAltura();
  }, true);
});

// ================================================================== editar e fixar
function iniciarEdicao(m) {
  if (!m || m.uid !== estado.uid) return;
  cancelarResposta();
  if (estado.editando && estado.editando !== m.id) cancelarEdicao();
  estado.editando = m.id;
  estado.editandoTexto = m.texto || '';
  reabrirEdicao(true);
}
function reabrirEdicao(focar) {
  const el = $('#mensagens').querySelector(`.msg[data-id="${CSS.escape(estado.editando)}"]`);
  if (!el) return;
  el.classList.add('editando');
  const conteudo = el.querySelector('.conteudo');
  let caixa = conteudo.querySelector('.edicao');
  if (!caixa) {
    caixa = document.createElement('div');
    caixa.className = 'edicao';
    caixa.innerHTML = '<textarea rows="1" maxlength="4000"></textarea><small>Esc pra <button type="button" class="link-btn" data-ed="cancelar">cancelar</button> · Enter pra <button type="button" class="link-btn" data-ed="salvar">salvar</button></small>';
    const txt = conteudo.querySelector('.texto');
    if (txt) txt.replaceWith(caixa);
    else { const cab = conteudo.querySelector('.cab'); if (cab) cab.after(caixa); else conteudo.prepend(caixa); }
  }
  const ta = caixa.querySelector('textarea');
  ta.value = estado.editandoTexto;
  const altura = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  altura();
  ta.oninput = () => { estado.editandoTexto = ta.value; altura(); };
  ta.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelarEdicao(); inMsg.focus(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); salvarEdicao(); }
  };
  caixa.onclick = (e) => {
    const a = e.target.closest('[data-ed]')?.dataset.ed;
    if (a === 'cancelar') cancelarEdicao();
    if (a === 'salvar') salvarEdicao();
  };
  if (focar) {
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    el.scrollIntoView({ block: 'nearest' });
  }
}
function salvarEdicao() {
  const m = msgPorId(estado.editando);
  const texto = (estado.editandoTexto || '').trim();
  const id = estado.editando;
  cancelarEdicao();
  inMsg.focus();
  if (!m || texto === (m.texto || '')) return;
  if (!texto && !m.imagem && !m.arquivo && !m.enquete && !m.evento) return apagarMensagem(id);
  enviar({ t: 'editar', canal: estado.canalAtual, id, texto });
}
function cancelarEdicao() {
  const id = estado.editando;
  if (!id) return;
  estado.editando = null;
  atualizarMensagem(estado.canalAtual, id);
}
function alternarFixada(m) {
  if (m) enviar({ t: 'fixar', canal: estado.canalAtual, id: m.id, fixada: !m.fixada });
}

// ================================================================== anexos: arquivos, vídeos, áudios e mensagens de voz
function htmlArquivo(a) {
  if (!RE_ARQUIVO.test(a.url || '')) return '';
  const nome = esc(a.nome || 'arquivo');
  const baixar = `<a class="baixar" href="${a.url}" download="${nome}" title="Baixar">${icone('baixar')}</a>`;
  if (a.tipo === 'imagem') return `<a href="${a.url}" class="link-img" target="_blank" rel="noopener"><img class="img-msg" src="${a.url}" loading="lazy" alt="${nome}"></a>`;
  if (a.tipo === 'video') return `<div class="anexo-video"><video src="${a.url}" controls preload="metadata" playsinline></video><div class="anexo-legenda"><span>${nome} · ${fmtTamanho(a.tamanho || 0)}</span>${baixar}</div></div>`;
  if (a.tipo === 'voz') {
    return `<div class="voz-msg" data-src="${a.url}" data-dur="${Number(a.duracao) || 0}"><button type="button" class="voz-play" title="Tocar">${icone('play')}</button>
      <div class="voz-onda"><div class="voz-prog"></div></div><span class="voz-tempo">${fmtDuracao(a.duracao)}</span></div>`;
  }
  if (a.tipo === 'audio') return `<div class="anexo-arquivo audio"><div class="aa-linha">${icone('sons')}<div class="info"><a href="${a.url}" download="${nome}">${nome}</a><small>${fmtTamanho(a.tamanho || 0)}</small></div>${baixar}</div><audio src="${a.url}" controls preload="none"></audio></div>`;
  return `<div class="anexo-arquivo"><div class="aa-linha">${icone('arquivo')}<div class="info"><a href="${a.url}" download="${nome}">${nome}</a><small>${fmtTamanho(a.tamanho || 0)}</small></div>${baixar}</div></div>`;
}
// vídeos e áudios do chat tocam no dispositivo de saída escolhido
$('#mensagens').addEventListener('play', (e) => {
  const el = e.target;
  if (cfg.saida && el.setSinkId) el.setSinkId(cfg.saida).catch(() => {});
}, true);

// player das mensagens de voz (um só pra página toda)
const playerVoz = { audio: new Audio(), src: null };
const elVozAtual = () => (playerVoz.src ? document.querySelector(`.voz-msg[data-src="${CSS.escape(playerVoz.src)}"]`) : null);
function duracaoVoz(el) {
  const d = playerVoz.audio.duration;
  return Number.isFinite(d) && d > 0 ? d : Number(el?.dataset.dur) || 0;
}
function atualizarPlayerVoz() {
  const el = elVozAtual();
  if (!el) return;
  const a = playerVoz.audio;
  const dur = duracaoVoz(el);
  el.classList.toggle('tocando', !a.paused);
  el.querySelector('.voz-play').innerHTML = icone(a.paused ? 'play' : 'pausa');
  el.querySelector('.voz-prog').style.width = (dur ? Math.min(100, (a.currentTime / dur) * 100) : 0) + '%';
  el.querySelector('.voz-tempo').textContent = a.paused && !a.currentTime ? fmtDuracao(dur) : fmtDuracao(a.currentTime);
}
for (const ev of ['timeupdate', 'play', 'pause']) playerVoz.audio.addEventListener(ev, atualizarPlayerVoz);
playerVoz.audio.addEventListener('ended', () => {
  const el = elVozAtual();
  playerVoz.audio.currentTime = 0;
  if (el) { el.classList.remove('tocando'); el.querySelector('.voz-play').innerHTML = icone('play'); el.querySelector('.voz-prog').style.width = '0'; el.querySelector('.voz-tempo').textContent = fmtDuracao(el.dataset.dur); }
});
function clicarPlayerVoz(el, e) {
  const a = playerVoz.audio;
  const src = el.dataset.src;
  const onda = e.target.closest('.voz-onda');
  if (onda && playerVoz.src === src) {
    const r = onda.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duracaoVoz(el);
    return;
  }
  if (!e.target.closest('.voz-play') && !onda) return;
  if (playerVoz.src === src) { if (a.paused) a.play().catch(() => {}); else a.pause(); return; }
  const anterior = elVozAtual();
  a.pause();
  if (anterior) { anterior.classList.remove('tocando'); anterior.querySelector('.voz-play').innerHTML = icone('play'); anterior.querySelector('.voz-prog').style.width = '0'; }
  playerVoz.src = src;
  a.src = src;
  if (cfg.saida && a.setSinkId) a.setSinkId(cfg.saida).catch(() => {});
  a.play().catch(() => aviso('Não consegui tocar esse áudio.'));
}

// envio com barra de progresso
function subirArquivo(blob, nome) {
  return new Promise((ok, erro) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/upload?nome=' + encodeURIComponent(nome || blob.name || 'arquivo'));
    xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
    const mostrar = blob.size > 300 * 1024;
    if (mostrar) {
      $('#envio-nome').textContent = `Enviando ${nome}…`;
      $('#envio-barra').style.width = '0';
      $('#progresso-envio').hidden = false;
    }
    xhr.upload.onprogress = (e) => {
      if (mostrar && e.lengthComputable) {
        $('#envio-barra').style.width = Math.round((e.loaded / e.total) * 100) + '%';
        $('#envio-nome').textContent = `Enviando ${nome}… ${Math.round((e.loaded / e.total) * 100)}%`;
      }
    };
    const fim = () => { if (mostrar) $('#progresso-envio').hidden = true; };
    xhr.onload = () => {
      fim();
      let j = {};
      try { j = JSON.parse(xhr.responseText); } catch { /* vazio */ }
      if (xhr.status === 200 && j.url) ok(j); else erro(new Error(j.erro || 'falha no envio'));
    };
    xhr.onerror = () => { fim(); erro(new Error('sem conexão')); };
    xhr.send(blob);
  });
}
async function enviarArquivos(lista) {
  const canal = estado.canalAtual;
  let texto = inMsg.value.trim();
  let resposta = estado.respondendo?.id;
  for (const f of lista) {
    if (f.size > 50 * 1024 * 1024) { aviso(`"${f.name}" passa de 50 MB.`); continue; }
    const ehImagem = /^image\/(png|jpeg|gif|webp)$/.test(f.type) && f.size <= 10 * 1024 * 1024;
    try {
      const r = await subirArquivo(f, f.name || (ehImagem ? 'imagem.png' : 'arquivo'));
      const msg = { t: 'msg', canal, texto, resposta };
      if (ehImagem) msg.imagem = r.url; else msg.arquivo = { url: r.url, nome: f.name || 'arquivo' };
      enviar(msg);
      if (texto || resposta) { texto = ''; resposta = undefined; limparCompositor(); }
    } catch (err) {
      aviso(`Não deu pra enviar "${f.name}": ${err.message}`);
    }
  }
}

// mensagem de voz: segura o botão, fala, solta pra enviar (arrastar pra fora cancela)
const grav = { rec: null, stream: null, partes: [], inicio: 0, timer: null, soltou: false, cancelar: false };
async function iniciarGravacao() {
  if (grav.rec) return;
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return aviso('Este navegador não grava áudio.');
  grav.soltou = false;
  grav.cancelar = false;
  try {
    grav.stream = await navigator.mediaDevices.getUserMedia({ audio: restricoesMic() });
  } catch (e) {
    return aviso('Não consegui acessar o microfone (' + e.name + ').');
  }
  if (grav.soltou) { grav.stream.getTracks().forEach((t) => t.stop()); return aviso('Segure o botão do microfone enquanto fala.'); }
  const tipo = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  grav.rec = new MediaRecorder(grav.stream, tipo ? { mimeType: tipo, audioBitsPerSecond: 64000 } : undefined);
  grav.partes = [];
  grav.rec.ondataavailable = (e) => { if (e.data.size) grav.partes.push(e.data); };
  grav.rec.onstop = finalizarGravacao;
  grav.rec.start(250);
  grav.inicio = performance.now();
  $('#barra-gravando').hidden = false;
  $('#btn-gravar').classList.add('gravando');
  const tick = () => {
    const s = (performance.now() - grav.inicio) / 1000;
    $('#grav-tempo').textContent = fmtDuracao(s);
    if (s >= 300) pararGravacao(false);
  };
  tick();
  grav.timer = setInterval(tick, 250);
}
function pararGravacao(cancelar) {
  grav.soltou = true;
  grav.cancelar = cancelar;
  if (grav.rec && grav.rec.state !== 'inactive') grav.rec.stop();
}
async function finalizarGravacao() {
  clearInterval(grav.timer);
  const rec = grav.rec;
  grav.rec = null;
  grav.stream?.getTracks().forEach((t) => t.stop());
  $('#barra-gravando').hidden = true;
  $('#btn-gravar').classList.remove('gravando', 'cancelar');
  const dur = (performance.now() - grav.inicio) / 1000;
  if (grav.cancelar) return aviso('Áudio cancelado.', 2000);
  if (dur < 0.7) return aviso('Segure o botão do microfone enquanto fala.');
  const tipo = (rec.mimeType || 'audio/webm').split(';')[0];
  const ext = tipo.includes('ogg') ? 'ogg' : tipo.includes('mp4') ? 'm4a' : 'weba';
  const blob = new Blob(grav.partes, { type: tipo });
  try {
    const r = await subirArquivo(blob, 'mensagem-de-voz.' + ext);
    enviar({ t: 'msg', canal: estado.canalAtual, arquivo: { url: r.url, nome: 'Mensagem de voz.' + ext, voz: true, duracao: dur }, resposta: estado.respondendo?.id });
    cancelarResposta();
  } catch (e) {
    aviso('Não deu pra enviar o áudio: ' + e.message);
  }
}
const botaoGravar = $('#btn-gravar');
botaoGravar.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  botaoGravar.setPointerCapture(e.pointerId);
  iniciarGravacao();
});
botaoGravar.addEventListener('pointermove', (e) => {
  if (!grav.rec) return;
  const r = botaoGravar.getBoundingClientRect();
  const fora = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) > 90;
  botaoGravar.classList.toggle('cancelar', fora);
  $('#grav-dica').textContent = fora ? 'Solte pra cancelar.' : 'Solte pra enviar. Arraste pra fora pra cancelar.';
});
botaoGravar.addEventListener('pointerup', () => pararGravacao(botaoGravar.classList.contains('cancelar')));
botaoGravar.addEventListener('pointercancel', () => pararGravacao(true));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && grav.rec) pararGravacao(true); });

// ================================================================== prévias de links
function htmlPrevia(p) {
  const url = /^https?:\/\//.test(p.url || '') ? esc(p.url) : '#';
  if (p.tipo === 'youtube' && /^[\w-]{11}$/.test(p.video)) {
    return `<div class="previa yt" style="--cor:#ff0033"><small class="pv-site">YouTube${p.autor ? ' · ' + esc(p.autor) : ''}</small>
      ${p.titulo ? `<a class="pv-titulo" href="${url}" target="_blank" rel="noopener noreferrer">${esc(p.titulo)}</a>` : ''}
      <div class="yt-thumb" data-yt-play="${p.video}" style="background-image:url('https://i.ytimg.com/vi/${p.video}/hqdefault.jpg')"><span class="yt-botao">${icone('play')}</span></div>
      <button type="button" class="btn pequeno so-em-call" data-assistir="${p.video}">${icone('assistir')} Assistir junto na call</button></div>`;
  }
  if (p.tipo === 'imagem' && /^https:\/\//.test(p.imagem || '')) {
    return `<a href="${esc(p.imagem)}" class="link-img" target="_blank" rel="noopener noreferrer"><img class="img-msg" src="${esc(p.imagem)}" loading="lazy" referrerpolicy="no-referrer" alt=""></a>`;
  }
  if (p.tipo === 'pagina') {
    const img = /^https:\/\//.test(p.imagem || '') ? `<img class="${p.grande ? 'pv-img-grande' : 'pv-img'}" src="${esc(p.imagem)}" loading="lazy" referrerpolicy="no-referrer" alt="">` : '';
    return `<div class="previa${p.grande ? ' grande' : ''}" style="--cor:${corSegura(p.cor || '#4e5058')}"><div class="pv-textos">
      ${p.site ? `<small class="pv-site">${esc(p.site)}</small>` : ''}${p.titulo ? `<a class="pv-titulo" href="${url}" target="_blank" rel="noopener noreferrer">${esc(p.titulo)}</a>` : ''}
      ${p.descricao ? `<div class="pv-desc">${esc(p.descricao)}</div>` : ''}</div>${img}</div>`;
  }
  return '';
}
function tocarYoutubeNoChat(el) {
  const id = el.dataset.ytPlay;
  if (!/^[\w-]{11}$/.test(id)) return;
  el.outerHTML = `<div class="yt-embed"><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="YouTube"></iframe></div>`;
}

// ================================================================== enquetes e eventos
function htmlEnquete(m) {
  const e = m.enquete;
  const total = new Set(e.opcoes.flatMap((o) => o.votos)).size;
  const ops = e.opcoes.map((o, i) => {
    const pct = total ? Math.round((o.votos.length / total) * 100) : 0;
    const meu = o.votos.includes(estado.uid);
    const nomes = o.votos.map((u) => perfil(u).nome).join(', ');
    return `<button type="button" class="opcao${meu ? ' minha' : ''}" data-votar="${i}"${e.encerrada ? ' disabled' : ''} title="${esc(nomes || 'Ninguém votou nessa ainda')}">
      <span class="op-barra" style="width:${pct}%"></span><span class="op-marca">${meu ? '✓' : ''}</span><span class="op-txt">${esc(o.texto)}</span><span class="op-pct">${o.votos.length ? `${pct}% · ${o.votos.length}` : ''}</span></button>`;
  }).join('');
  const pode = !e.encerrada && (m.uid === estado.uid || !!eu().admin);
  return `<div class="enquete"><div class="enq-titulo">${icone('enquete')}<b>${esc(e.pergunta)}</b></div>
    <div class="enq-sub">${e.encerrada ? 'Enquete encerrada' : e.multipla ? 'Pode escolher mais de uma' : 'Escolha uma opção'}</div>${ops}
    <div class="enq-rodape">${total} ${total === 1 ? 'pessoa votou' : 'pessoas votaram'}${pode ? ' · <button type="button" class="link-btn" data-encerrar>Encerrar enquete</button>' : ''}</div></div>`;
}
const fmtEvento = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtMes = new Intl.DateTimeFormat('pt-BR', { month: 'short' });
const horaLocal = (tsServidor) => new Date(tsServidor - estado.offsetRelogio);
function relativo(ts) {
  const min = Math.round((ts - (Date.now() + estado.offsetRelogio)) / 60000);
  if (min <= 0) return 'agora';
  if (min < 60) return `em ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `em ${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  const d = Math.round(h / 24);
  return `em ${d} ${d === 1 ? 'dia' : 'dias'}`;
}
function htmlEvento(m) {
  const e = m.evento;
  const d = horaLocal(e.quando);
  const vou = e.vao.includes(estado.uid);
  const avatares = e.vao.slice(0, 8).map((u) => htmlAvatar(perfil(u), 'mini')).join('');
  const nomes = e.vao.map((u) => perfil(u).nome).join(', ');
  return `<div class="evento${e.disparado ? ' passado' : ''}"><div class="ev-data"><span>${esc(fmtMes.format(d).replace('.', ''))}</span><b>${d.getDate()}</b></div>
    <div class="ev-info"><b>${esc(e.texto)}</b><span class="ev-quando">${esc(fmtEvento.format(d))} · <span data-relativo="${e.quando}">${e.disparado ? 'já começou' : relativo(e.quando)}</span></span>
    <div class="ev-vao" title="${esc(nomes)}">${avatares}<span>${e.vao.length} ${e.vao.length === 1 ? 'confirmado' : 'confirmados'}</span></div></div>
    ${e.disparado ? '' : `<button type="button" class="btn pequeno${vou ? ' primario' : ''}" data-evento-ir>${vou ? '✓ Eu vou' : 'Eu vou'}</button>`}</div>`;
}
setInterval(() => {
  document.querySelectorAll('.evento:not(.passado) [data-relativo]').forEach((el) => { el.textContent = relativo(Number(el.dataset.relativo)); });
}, 30000);

// entende "21h", "21:30", "amanhã 20h", "sexta 19h", "25/12 20h", "em 30 min", "daqui 2h"…
function interpretarQuando(entrada) {
  const orig = String(entrada || '').trim();
  const base = orig.toLowerCase().replace(/[áàâã]/g, 'a').replace(/[éèê]/g, 'e').replace(/[íì]/g, 'i').replace(/[óòôõ]/g, 'o').replace(/[úùü]/g, 'u').replace(/ç/g, 'c');
  const texto0 = base.length === orig.length ? orig : base;
  const cortes = [];
  const achar = (re) => { const m = re.exec(base); if (m) cortes.push([m.index, m.index + m[0].length]); return m; };
  const agora = new Date();
  const somarDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  let alvo = null;
  let m = achar(/(?:^|\s)(?:em|daqui(?:\s+a)?|dentro\s+de)\s+(\d{1,3})\s*(minutos|minuto|mins|min|m|horas|hora|hrs|hr|h)\b(?:\s*(?:e\s*)?(\d{1,2})\s*(?:minutos|min|m)?\b)?/)
    || achar(/^\s*(\d{1,3})\s*(minutos|minuto|mins|min|horas|hora)\b(?:\s*(?:e\s*)?(\d{1,2})\s*(?:minutos|min|m)?\b)?/);
  if (m) {
    const n = Number(m[1]);
    alvo = new Date(agora.getTime() + (m[2].startsWith('h') ? n * 3600e3 + (Number(m[3]) || 0) * 60e3 : n * 60e3));
  } else {
    const hoje = new Date(agora);
    hoje.setHours(0, 0, 0, 0);
    let dia = null;
    let mesmoDiaSemana = false;
    let md;
    if (achar(/(?:^|\s)depois\s+de\s+amanha\b/)) dia = somarDias(hoje, 2);
    else if (achar(/(?:^|\s)amanha\b/)) dia = somarDias(hoje, 1);
    else if (achar(/(?:^|\s)hoje\b/)) dia = hoje;
    else if ((md = achar(/(?:^|\s)(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s|$)/))) {
      let ano = md[3] ? Number(md[3]) : agora.getFullYear();
      if (ano < 100) ano += 2000;
      dia = new Date(ano, Number(md[2]) - 1, Number(md[1]));
      if (!md[3] && dia < hoje) dia.setFullYear(ano + 1);
    } else if ((md = achar(/(?:^|\s)(?:(?:na|no|nessa|nesse|proxima|proximo)\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira|\s+feira)?\b/))) {
      const delta = (['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'].indexOf(md[1]) - agora.getDay() + 7) % 7;
      dia = somarDias(hoje, delta);
      mesmoDiaSemana = delta === 0;
    }
    let h = null;
    let mi = 0;
    const mh = achar(/(?:^|\s)(?:as\s+|a\s+)?(\d{1,2})\s*(?:h|:|horas?)\s*(\d{2})?(?:\s*min)?(?=\s|$|[,.!?])/);
    if (mh) { h = Number(mh[1]); mi = Number(mh[2] || 0); }
    else if ((md = achar(/(?:^|\s)as\s+(\d{1,2})(?=\s|$)/))) h = Number(md[1]);
    else if (achar(/(?:^|\s)(?:ao\s+)?meio[\s-]dia\b/)) h = 12;
    else if (achar(/(?:^|\s)(?:a\s+)?meia[\s-]noite\b/)) { h = 0; if (!dia) dia = somarDias(hoje, 1); }
    if (h === null || h > 23 || mi > 59) return null;
    alvo = new Date(dia || hoje);
    alvo.setHours(h, mi, 0, 0);
    if (alvo <= agora) {
      if (!dia) alvo = somarDias(alvo, 1);
      else if (mesmoDiaSemana) alvo = somarDias(alvo, 7);
      else return null;
    }
  }
  let texto = texto0;
  for (const [a, b] of cortes.sort((x, y) => y[0] - x[0])) texto = texto.slice(0, a) + ' ' + texto.slice(b);
  texto = texto.replace(/\s+/g, ' ').replace(/^[\s,:;-]*(?:(?:pra|para|de|do|da)\s+)?/i, '').replace(/[\s,:;-]+$/, '').trim();
  return { quando: alvo.getTime(), texto: texto.slice(0, 120) || 'Lembrete' };
}

// ================================================================== janela de formulário genérica
let formAtual = null;
function abrirFormulario({ titulo, corpo, ok = 'OK', extra = '', aoAbrir, aoEnviar, aoFechar }) {
  if (formAtual) fecharFormulario();
  $('#dlg-form-titulo').textContent = titulo;
  $('#dlg-form-corpo').innerHTML = corpo;
  $('#dlg-form-ok').textContent = ok;
  $('#dlg-form-ok').hidden = !ok;
  $('#dlg-form-ok').disabled = false;
  $('#dlg-form-extra').innerHTML = extra;
  formAtual = { aoEnviar, aoFechar };
  $('#dlg-form').showModal();
  aoAbrir?.($('#dlg-form-corpo'));
}
function fecharFormulario() {
  const f = formAtual;
  formAtual = null;
  if ($('#dlg-form').open) $('#dlg-form').close();
  f?.aoFechar?.();
}
$('#form-dlg').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!formAtual) return;
  const botao = $('#dlg-form-ok');
  botao.disabled = true;
  try {
    const r = await formAtual.aoEnviar?.($('#dlg-form-corpo'));
    if (r !== false) fecharFormulario();
  } finally {
    botao.disabled = false;
  }
});
$('#dlg-form-fechar').addEventListener('click', fecharFormulario);
$('#dlg-form-cancelar').addEventListener('click', fecharFormulario);
$('#dlg-form').addEventListener('close', () => { if (formAtual) fecharFormulario(); });

function abrirCriarEnquete(pergunta = '') {
  abrirFormulario({
    titulo: 'Criar enquete',
    ok: 'Criar enquete',
    corpo: `<div class="form-campos"><label>Pergunta <input id="enq-pergunta" maxlength="200" value="${esc(pergunta)}" placeholder="Ex: que horas a gente joga hoje?"></label>
      <div class="rotulo-campo">Opções</div><div id="enq-opcoes" class="enq-opcoes"></div>
      <button type="button" class="btn pequeno link" id="enq-mais">+ Adicionar opção</button>
      <label class="check"><input type="checkbox" id="enq-multipla"> Deixar escolher mais de uma opção</label></div>`,
    aoAbrir: (c) => {
      const lista = c.querySelector('#enq-opcoes');
      const adicionar = (v = '') => {
        if (lista.children.length >= 10) return;
        const div = document.createElement('div');
        div.className = 'enq-op';
        div.innerHTML = `<input maxlength="80" placeholder="Opção ${lista.children.length + 1}" value="${esc(v)}"><button type="button" class="icone" title="Tirar">✕</button>`;
        div.querySelector('button').onclick = () => { if (lista.children.length > 2) div.remove(); };
        lista.appendChild(div);
        return div.querySelector('input');
      };
      adicionar();
      adicionar();
      c.querySelector('#enq-mais').onclick = () => adicionar()?.focus();
      c.querySelector('#enq-pergunta').focus();
    },
    aoEnviar: (c) => {
      const p = c.querySelector('#enq-pergunta').value.trim();
      const opcoes = [...c.querySelectorAll('.enq-op input')].map((i) => i.value.trim()).filter(Boolean);
      if (!p || opcoes.length < 2) { aviso('Escreva a pergunta e pelo menos duas opções.'); return false; }
      enviar({ t: 'msg', canal: estado.canalAtual, enquete: { pergunta: p, opcoes, multipla: c.querySelector('#enq-multipla').checked } });
    },
  });
}
function valorDataLocal(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function abrirCriarEvento(textoInicial = '') {
  const r = textoInicial ? interpretarQuando(textoInicial) : null;
  const padrao = r ? new Date(r.quando) : new Date(Math.ceil((Date.now() + 5 * 60e3) / 3600e3) * 3600e3);
  const texto = r ? (r.texto === 'Lembrete' ? '' : r.texto) : textoInicial;
  abrirFormulario({
    titulo: 'Marcar evento',
    ok: 'Marcar',
    corpo: `<div class="form-campos"><label>O que vai rolar <input id="ev-texto" maxlength="120" value="${esc(texto)}" placeholder="Ex: ranked, filme, aniversário do Zé"></label>
      <label>Quando <input type="datetime-local" id="ev-quando" value="${valorDataLocal(padrao)}"></label>
      <small>Na hora marcada o app avisa todo mundo deste canal, com som e notificação. Quem clicar em "Eu vou" aparece na lista.<br>
      Dica: dá pra marcar direto pelo chat, tipo <code>/lembrar 21h ranked</code> ou <code>/lembrar sexta 20h filme</code>.</small></div>`,
    aoAbrir: (c) => c.querySelector(texto ? '#ev-quando' : '#ev-texto').focus(),
    aoEnviar: (c) => {
      const t = c.querySelector('#ev-texto').value.trim();
      const quando = new Date(c.querySelector('#ev-quando').value).getTime();
      if (!t) { aviso('Escreva o que vai rolar.'); return false; }
      if (!(quando > Date.now() + 20e3)) { aviso('Escolha um horário no futuro.'); return false; }
      enviar({ t: 'msg', canal: estado.canalAtual, evento: { texto: t, quando: quando + estado.offsetRelogio } });
    },
  });
}

// ================================================================== comandos e sugestões (@ e /)
const COMANDOS = [
  { cmd: '/lembrar', uso: '/lembrar 21h ranked', desc: 'Marca um evento. Na hora o app avisa todo mundo.' },
  { cmd: '/evento', uso: '/evento sexta 20h filme', desc: 'O mesmo que /lembrar.' },
  { cmd: '/enquete', uso: '/enquete Pergunta? | opção 1 | opção 2', desc: 'Cria uma enquete.' },
];
function tratarComando(texto) {
  const cmd = texto.split(/\s+/)[0].toLowerCase();
  const arg = texto.slice(cmd.length).trim();
  if (cmd === '/enquete') {
    const partes = arg.split('|').map((x) => x.trim()).filter(Boolean);
    limparCompositor();
    if (partes.length >= 3) enviar({ t: 'msg', canal: estado.canalAtual, enquete: { pergunta: partes[0], opcoes: partes.slice(1), multipla: false } });
    else abrirCriarEnquete(partes[0] || '');
    return true;
  }
  if (cmd === '/lembrar' || cmd === '/evento' || cmd === '/lembrete') {
    const r = interpretarQuando(arg);
    limparCompositor();
    if (r && r.quando > Date.now() + 20e3) {
      enviar({ t: 'msg', canal: estado.canalAtual, evento: { texto: r.texto, quando: r.quando + estado.offsetRelogio } });
    } else abrirCriarEvento(arg);
    return true;
  }
  return false;
}
const sug = { itens: [], sel: 0, tipo: null, inicio: 0 };
function atualizarSugestoes() {
  const pos = inMsg.selectionStart ?? inMsg.value.length;
  const antes = inMsg.value.slice(0, pos);
  let m;
  sug.itens = [];
  if ((m = /^\/(\w*)$/.exec(antes))) {
    sug.tipo = 'cmd';
    sug.itens = COMANDOS.filter((c) => c.cmd.startsWith('/' + m[1].toLowerCase()));
  } else if ((m = /(^|\s)@([\w.]{0,20})$/.exec(antes))) {
    const q = normalizar(m[2]);
    sug.tipo = 'mencao';
    sug.inicio = pos - m[2].length - 1;
    const pessoas = Object.values(estado.perfis)
      .filter((p) => !p.banida && p.id !== estado.uid && (p.usuario.startsWith(q) || normalizar(p.nome).includes(q)))
      .sort((a, b) => (estado.presenca.has(b.id) - estado.presenca.has(a.id)) || a.nome.localeCompare(b.nome, 'pt-BR'));
    sug.itens = pessoas.slice(0, 8).map((p) => ({ p }));
    if ('todos'.startsWith(q) && !ehDM(estado.canalAtual)) sug.itens.push({ todos: true });
  }
  sug.sel = 0;
  renderSugestoes();
}
function renderSugestoes() {
  const box = $('#sugestoes');
  if (!sug.itens.length) { box.hidden = true; return; }
  box.innerHTML = `<div class="sug-titulo">${sug.tipo === 'cmd' ? 'Comandos' : 'Mencionar'}</div>` + sug.itens.map((it, i) => {
    const cls = `sug${i === sug.sel ? ' sel' : ''}`;
    if (sug.tipo === 'cmd') return `<div class="${cls}" data-i="${i}"><b>${it.cmd}</b><span>${esc(it.desc)}</span><small>${esc(it.uso)}</small></div>`;
    if (it.todos) return `<div class="${cls}" data-i="${i}"><span class="avatar mini todos">@</span><b>@todos</b><span>Avisa todo mundo do canal</span></div>`;
    return `<div class="${cls}" data-i="${i}">${htmlAvatar(it.p, 'mini')}<b>${esc(it.p.nome)}</b><span>@${esc(it.p.usuario)}</span></div>`;
  }).join('');
  box.hidden = false;
}
function aplicarSugestao(i) {
  const it = sug.itens[i];
  if (!it) return;
  if (sug.tipo === 'cmd') {
    inMsg.value = it.cmd + ' ';
  } else {
    const pos = inMsg.selectionStart;
    const ins = '@' + (it.todos ? 'todos' : it.p.usuario) + ' ';
    inMsg.value = inMsg.value.slice(0, sug.inicio) + ins + inMsg.value.slice(pos);
    const c = sug.inicio + ins.length;
    inMsg.setSelectionRange(c, c);
  }
  fecharSugestoes();
  ajustarAltura();
  inMsg.focus();
}
function fecharSugestoes() { sug.itens = []; $('#sugestoes').hidden = true; }
function teclaSugestoes(e) {
  if ($('#sugestoes').hidden || !sug.itens.length) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    sug.sel = (sug.sel + (e.key === 'ArrowDown' ? 1 : -1) + sug.itens.length) % sug.itens.length;
    renderSugestoes();
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    // "/enquete" + Enter com o comando já completo: envia (abre a janela)
    if (sug.tipo === 'cmd' && e.key === 'Enter' && sug.itens.length === 1 && inMsg.value.trim() === sug.itens[0].cmd) { fecharSugestoes(); return false; }
    e.preventDefault();
    aplicarSugestao(sug.sel);
    return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); fecharSugestoes(); return true; }
  return false;
}
$('#sugestoes').addEventListener('mousedown', (e) => {
  e.preventDefault();
  const el = e.target.closest('[data-i]');
  if (el) aplicarSugestao(Number(el.dataset.i));
});
inMsg.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) atualizarSugestoes(); });
inMsg.addEventListener('click', atualizarSugestoes);

// ================================================================== chat dentro da call
function alternarChatCall(abrir = !estado.chatNaCall, silencioso = false) {
  if (abrir && !voz.canal) return;
  if (abrir === estado.chatNaCall) return;
  const vc = $('#vista-chat');
  cancelarEdicao();
  cancelarResposta();
  fecharSugestoes();
  if (abrir) {
    estado.canalTextoAntes = estado.canalAtual;
    estado.chatNaCall = true;
    estado.canalAtual = voz.canal;
    estado.mensagens[voz.canal] ||= [];
    $('#lado-chat').appendChild(vc);
    $('#lado-chat').hidden = false;
    vc.hidden = false;
    const info = infoCanal(voz.canal);
    $('#lado-titulo').textContent = 'Chat de ' + info.nome;
    inMsg.placeholder = 'Conversar em ' + info.nome;
    marcarLido(voz.canal);
    renderMensagens();
    renderDigitando();
    if (matchMedia('(min-width: 701px)').matches) inMsg.focus();
  } else {
    estado.chatNaCall = false;
    document.querySelector('main.principal').appendChild(vc);
    $('#lado-chat').hidden = true;
    const antes = estado.canalTextoAntes;
    estado.canalAtual = antes && antes !== voz.canal && estado.mensagens[antes] ? antes : estado.canais.texto[0]?.id;
    vc.hidden = estado.vista !== 'chat';
    if (!silencioso && estado.vista === 'chat') mostrarVista('chat');
  }
  renderCanais();
}
$('#btn-chat-call').addEventListener('click', () => alternarChatCall());
$('#btn-fechar-chat-call').addEventListener('click', () => alternarChatCall(false));

// ================================================================== aperte para falar
let pttNativo = false;
let pttSoltar = null;
function pttPressionado(sim) {
  if (cfg.modoEntrada !== 'ptt') return;
  clearTimeout(pttSoltar);
  if (sim) {
    if (!voz.pttAtivo) { voz.pttAtivo = true; aplicarMudo(); }
  } else if (voz.pttAtivo) {
    // segura um pouquinho depois de soltar pra não cortar o fim da palavra
    pttSoltar = setTimeout(() => { voz.pttAtivo = false; aplicarMudo(); }, 180);
  }
}
const NOMES_TECLAS = {
  Backquote: "'", Space: 'Espaço', CapsLock: 'Caps Lock', Tab: 'Tab', ShiftLeft: 'Shift esquerdo', ShiftRight: 'Shift direito',
  ControlLeft: 'Ctrl esquerdo', ControlRight: 'Ctrl direito', AltLeft: 'Alt', AltRight: 'Alt Gr', MetaLeft: 'Windows', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down', Delete: 'Delete', Backspace: 'Backspace', Enter: 'Enter',
  ArrowUp: 'Seta ↑', ArrowDown: 'Seta ↓', ArrowLeft: 'Seta ←', ArrowRight: 'Seta →', IntlBackslash: '\\', Backslash: ']', NumpadEnter: 'Enter do numérico',
};
function nomeTecla(e) {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
  if (/^F\d{1,2}$/.test(e.code)) return e.code;
  if (/^Numpad\d$/.test(e.code)) return 'Num ' + e.code.slice(6);
  return NOMES_TECLAS[e.code] || (e.key && e.key.length === 1 ? e.key.toUpperCase() : e.code);
}
const nomeMouse = (b) => ({ 1: 'Botão do meio do mouse', 3: 'Botão lateral do mouse (trás)', 4: 'Botão lateral do mouse (frente)' }[b] || 'Botão do mouse ' + b);
const campoDeTexto = (el) => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit'].includes(el.type)));
function pttDaPagina(e, sim) {
  if (captura || pttNativo || cfg.modoEntrada !== 'ptt' || !cfg.teclaPTT || !voz.canal) return;
  const codigo = e.type.startsWith('mouse') ? 'Mouse' + e.button : e.code;
  if (codigo !== cfg.teclaPTT.code) return;
  if (sim && e.type === 'keydown' && campoDeTexto(document.activeElement) && e.key.length === 1) return; // está digitando
  if (e.type.startsWith('mouse')) e.preventDefault();
  if (e.repeat) return;
  pttPressionado(sim);
}
addEventListener('keydown', (e) => pttDaPagina(e, true), true);
addEventListener('keyup', (e) => pttDaPagina(e, false), true);
addEventListener('mousedown', (e) => { if (e.button !== 0 && e.button !== 2) pttDaPagina(e, true); }, true);
addEventListener('mouseup', (e) => { if (e.button !== 0 && e.button !== 2) pttDaPagina(e, false); }, true);
addEventListener('blur', () => { if (!pttNativo) pttPressionado(false); });
desk.aoPTT?.((sim) => { if (voz.canal) pttPressionado(!!sim); });

async function aplicarPTTNativo() {
  if (!desk.definirPTT) { pttNativo = false; return; }
  const n = cfg.modoEntrada === 'ptt' ? cfg.teclaPTT?.nativo : null;
  try { pttNativo = !!(await desk.definirPTT(n || null)) && !!n; } catch { pttNativo = false; }
}
function atualizarDicaPTT() {
  const el = $('#dica-ptt');
  const mostrar = cfg.modoEntrada === 'ptt' && !!voz.canal;
  el.hidden = !mostrar;
  if (!mostrar) return;
  const falando = voz.pttAtivo && !voz.mudo && !voz.surdo;
  el.classList.toggle('ativo', falando);
  el.innerHTML = cfg.teclaPTT
    ? `${icone(falando ? 'mic' : 'mic_off')} Aperte para falar: segure <kbd>${esc(cfg.teclaPTT.nome)}</kbd>${falando ? ' · <b>transmitindo</b>' : ''}`
    : `Aperte para falar está ligado, mas falta escolher a tecla. <button type="button" class="link-btn" data-cfg-voz>Escolher</button>`;
}
$('#dica-ptt').addEventListener('click', (e) => { if (e.target.closest('[data-cfg-voz]')) abrirConfig('voz'); });
function renderConfigPTT() {
  $('#linha-ptt').hidden = cfg.modoEntrada !== 'ptt';
  $('#txt-tecla').textContent = cfg.teclaPTT?.nome || 'nenhuma';
  $('#dica-tecla').textContent = desk.capturarTecla
    ? 'Funciona mesmo com um jogo aberto na frente.'
    : NO_APP ? 'Atualize o app pra tecla funcionar com o jogo na frente.' : 'No navegador a tecla só funciona com o Resencord na tela. No app de Windows funciona em qualquer lugar.';
}
let captura = null;
function capturarTeclaPTT() {
  cancelarCapturaTecla();
  $('#btn-tecla').textContent = 'Aperte a tecla… (Esc cancela)';
  const nativo = desk.capturarTecla ? Promise.resolve(desk.capturarTecla()).catch(() => null) : Promise.resolve(null);
  const fim = async (web) => {
    removeEventListener('keydown', aoTecla, true);
    removeEventListener('mousedown', aoMouse, true);
    captura = null;
    $('#btn-tecla').textContent = 'Escolher tecla';
    if (!web) { desk.cancelarCaptura?.(); return; }
    const n = await Promise.race([nativo, new Promise((r) => setTimeout(() => r(null), 800))]);
    cfg.teclaPTT = { ...web, nativo: n || null };
    localStorage.setItem('teclaPTT', JSON.stringify(cfg.teclaPTT));
    renderConfigPTT();
    aplicarPTTNativo();
    atualizarBotoes();
  };
  const aoTecla = (e) => {
    e.preventDefault();
    e.stopPropagation();
    fim(e.code === 'Escape' ? null : { code: e.code, nome: nomeTecla(e) });
  };
  const aoMouse = (e) => {
    if (e.button === 0 || e.button === 2) return;
    e.preventDefault();
    fim({ code: 'Mouse' + e.button, nome: nomeMouse(e.button) });
  };
  addEventListener('keydown', aoTecla, true);
  addEventListener('mousedown', aoMouse, true);
  captura = { cancelar: () => fim(null) };
}
function cancelarCapturaTecla() { captura?.cancelar(); }
for (const r of document.querySelectorAll('input[name="modo-entrada"]')) {
  r.addEventListener('change', () => {
    cfg.modoEntrada = r.value;
    localStorage.setItem('modoEntrada', cfg.modoEntrada);
    voz.pttAtivo = false;
    renderConfigPTT();
    aplicarPTTNativo();
    aplicarMudo();
    if (cfg.modoEntrada === 'ptt' && !cfg.teclaPTT) capturarTeclaPTT();
  });
}
$('#btn-tecla').addEventListener('click', capturarTeclaPTT);

// ================================================================== soundboard
const buffersSom = new Map();
function bufferDoSom(url) {
  if (!buffersSom.has(url)) {
    buffersSom.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => contexto().decodeAudioData(b)).catch((e) => { buffersSom.delete(url); throw e; }));
  }
  return buffersSom.get(url);
}
async function tocarSomBoard(id, uid) {
  const s = estado.sons.find((x) => x.id === id);
  if (!s || !voz.canal) return;
  if (uid !== estado.uid && voz.mutados.has(uid)) return;
  mostrarToastSom(`${s.emoji} ${perfil(uid).nome} tocou <b>${esc(s.nome)}</b>`);
  if (voz.surdo || !cfg.volSons) return;
  try {
    const ctx = contexto();
    const buf = await bufferDoSom(s.url);
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    g.gain.value = cfg.volSons;
    src.buffer = buf;
    src.connect(g).connect(voz.mestre);
    src.start();
  } catch (e) { console.warn('som', e); }
}
let timerToast = null;
function mostrarToastSom(html) {
  const el = $('#toast-som');
  el.innerHTML = html;
  el.hidden = false;
  el.classList.remove('entra');
  void el.offsetWidth;
  el.classList.add('entra');
  clearTimeout(timerToast);
  timerToast = setTimeout(() => { el.hidden = true; }, 2600);
}
function desenharSons(menu) {
  menu.innerHTML = `<div class="sons-cab"><b>Soundboard</b><label title="Volume dos sons (só pra você)">${icone('alto')}<input type="range" min="0" max="100" value="${Math.round(cfg.volSons * 100)}" data-vol-sons></label></div>
    <div class="sons-grade">${estado.sons.map((s) => `<button type="button" class="som-btn" data-som="${esc(s.id)}" title="${esc(s.nome)}"><span class="em">${esc(s.emoji)}</span><span class="nm">${esc(s.nome)}</span>${!s.padrao && (s.uid === estado.uid || eu().admin) ? `<span class="som-del" data-som-del="${esc(s.id)}" title="Apagar som">✕</span>` : ''}</button>`).join('')}</div>
    <div class="sep"></div><button type="button" class="item" data-add-som>${icone('mais')}<span>Adicionar som<small>MP3, OGG ou WAV de até 2 MB e 20 segundos</small></span></button>`;
}
function abrirSons() {
  if (!voz.canal) return;
  const r = $('#btn-sons').getBoundingClientRect();
  abrirMenu(r.left - 120, r.top, '', (menu) => {
    menu.classList.add('menu-sons');
    desenharSons(menu);
    menu.onclick = (e) => {
      const del = e.target.closest('[data-som-del]');
      if (del) { e.stopPropagation(); if (confirm('Apagar esse som do soundboard pra todo mundo?')) enviar({ t: 'som-del', id: del.dataset.somDel }); return; }
      const b = e.target.closest('[data-som]');
      if (b) { enviar({ t: 'som-tocar', id: b.dataset.som }); b.classList.add('tocou'); setTimeout(() => b.classList.remove('tocou'), 300); return; }
      if (e.target.closest('[data-add-som]')) adicionarSom();
    };
    menu.oninput = (e) => {
      if (!e.target.matches('[data-vol-sons]')) return;
      cfg.volSons = e.target.value / 100;
      localStorage.setItem('volSons', String(e.target.value));
    };
  }, true);
}
$('#btn-sons').addEventListener('click', (e) => { e.stopPropagation(); abrirSons(); });
const EXT_AUDIO = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/webm': 'weba', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac' };
function adicionarSom() {
  fecharMenu();
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*' });
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) return aviso('O som precisa ter no máximo 2 MB.');
    const ext = EXT_AUDIO[f.type] || (/\.(mp3|ogg|wav|m4a|aac|flac|opus)$/i.exec(f.name)?.[1] || '').toLowerCase();
    if (!ext) return aviso('Use um arquivo MP3, OGG ou WAV.');
    try {
      const buf = await contexto().decodeAudioData(await f.arrayBuffer());
      if (buf.duration > 20.5) return aviso('O som precisa ter no máximo 20 segundos.');
    } catch { return aviso('Não consegui ler esse áudio.'); }
    abrirFormulario({
      titulo: 'Adicionar som ao soundboard',
      ok: 'Adicionar',
      corpo: `<div class="form-campos"><label>Nome <input id="som-nome" maxlength="24" value="${esc(f.name.replace(/\.[^.]+$/, '').slice(0, 24))}"></label>
        <label>Emoji <input id="som-emoji" maxlength="8" value="🔊"></label><small>Todo mundo do servidor vai poder tocar esse som nas calls.</small></div>`,
      aoAbrir: (c) => c.querySelector('#som-nome').select(),
      aoEnviar: async (c) => {
        const nome = c.querySelector('#som-nome').value.trim();
        if (!nome) { aviso('Dê um nome pro som.'); return false; }
        try {
          const r = await subirArquivo(f, 'som.' + ext);
          enviar({ t: 'som-add', nome, emoji: c.querySelector('#som-emoji').value.trim(), url: r.url });
          aviso('Som adicionado ao soundboard.');
        } catch (e) { aviso('Não deu pra enviar o som: ' + e.message); return false; }
      },
    });
  };
  input.click();
}

// ================================================================== assistir junto (YouTube sincronizado)
const yt = { api: null, player: null, video: null, pronto: false, el: null, arrastando: false, tentativas: 0 };
function idYoutube(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    const h = u.hostname.replace(/^(www|m|music)\./, '');
    let id = null;
    if (h === 'youtu.be') id = u.pathname.slice(1, 12);
    else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else id = /^\/(shorts|embed|live|v)\/([^/?#]{11})/.exec(u.pathname)?.[2] || null;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch { return /^[\w-]{11}$/.test(url) ? url : null; }
}
// link do YouTube -> { video, lista } (lista = id da playlist, quando o link tem &list=)
function linkYoutube(url) {
  const video = idYoutube(url);
  let lista = null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    if (/(^|\.)(youtube(-nocookie)?\.com|youtu\.be)$/.test(u.hostname)) lista = u.searchParams.get('list');
  } catch { /* ok */ }
  if (lista && !/^[\w-]{10,64}$/.test(lista)) lista = null;
  return { video, lista };
}
// lê os vídeos de uma playlist com um player escondido (a API do YouTube devolve a lista de ids)
async function lerPlaylist(lista) {
  try { await carregarYT(); } catch { return null; }
  return new Promise((ok) => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:180px;pointer-events:none;opacity:0';
    box.appendChild(document.createElement('div'));
    document.body.appendChild(box);
    let p = null;
    let iv = null;
    let feito = false;
    const fim = (r) => {
      if (feito) return;
      feito = true;
      clearTimeout(limite);
      clearInterval(iv);
      try { p?.destroy(); } catch { /* ok */ }
      box.remove();
      ok(r);
    };
    const limite = setTimeout(() => fim(null), 12000);
    p = new YT.Player(box.firstChild, {
      width: 320, height: 180,
      playerVars: { listType: 'playlist', list: lista, autoplay: 0, controls: 0, mute: 1, playsinline: 1, origin: location.origin },
      events: {
        onReady: () => {
          let ultimo = 0;
          let iguais = 0;
          iv = setInterval(() => {
            const ids = p.getPlaylist?.() || [];
            // espera a lista parar de crescer (playlists grandes chegam aos poucos)
            if (ids.length && ids.length === ultimo) iguais++; else iguais = 0;
            ultimo = ids.length;
            if (iguais >= 3) fim(ids.filter((v) => /^[\w-]{11}$/.test(v)));
          }, 300);
        },
        onError: () => fim(null),
      },
    });
  });
}
function carregarYT() {
  if (window.YT?.Player) return Promise.resolve();
  yt.api ||= new Promise((ok, erro) => {
    const anterior = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { anterior?.(); ok(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { yt.api = null; erro(new Error('sem acesso ao YouTube')); };
    document.head.appendChild(s);
  });
  return yt.api;
}
const posEsperada = (s = estado.assistir) => (!s ? 0 : s.pos + (s.tocando ? Math.max(0, (Date.now() + estado.offsetRelogio - s.ts) / 1000) : 0));
function assistirJunto(video) {
  if (!voz.canal) return aviso('Entre numa sala de voz primeiro.');
  enviar({ t: 'assistir', acao: 'abrir', video });
  if (estado.vista !== 'voz') mostrarVista('voz');
}
async function colocarNoAssistir({ video, lista, inteira, modo }) {
  if (!voz.canal) return aviso('Entre numa sala de voz primeiro.');
  const acao = modo === 'fila' && estado.assistir ? 'enfileirar' : 'abrir';
  if (lista && (inteira || !video)) {
    mostrarToastSom('📺 Lendo a playlist…');
    let ids = await lerPlaylist(lista);
    if (ids?.length && video && ids.includes(video)) ids = ids.slice(ids.indexOf(video)); // começa do vídeo do link
    // sem ids, o servidor tenta ler a playlist sozinho
    enviar({ t: 'assistir', acao, videos: ids?.length ? ids.slice(0, 200) : undefined, video: ids?.length ? undefined : video || undefined, lista });
  } else {
    enviar({ t: 'assistir', acao, video });
  }
  if (estado.vista !== 'voz') mostrarVista('voz');
}
$('#btn-assistir').addEventListener('click', () => {
  const tem = !!estado.assistir;
  abrirFormulario({
    titulo: tem ? 'Colocar outro vídeo' : 'Assistir junto',
    ok: 'Assistir',
    corpo: `<div class="form-campos"><label>Link do YouTube (vídeo ou playlist) <input id="yt-link" placeholder="https://www.youtube.com/watch?v=…  ou  …/playlist?list=…" autocomplete="off" spellcheck="false"></label>
      <label class="check" id="yt-op-lista" hidden><input type="checkbox" id="yt-inteira" checked> Tocar a playlist inteira (um vídeo atrás do outro)</label>
      <div class="yt-modos" ${tem ? '' : 'hidden'}>
        <label class="check"><input type="radio" name="yt-modo" value="fila" checked> Adicionar à fila</label>
        <label class="check"><input type="radio" name="yt-modo" value="agora"> Tocar agora (troca o vídeo atual)</label>
      </div>
      <small>Todo mundo na sala vê o mesmo vídeo, no mesmo ponto. Qualquer um pode pausar, pular ou trocar. O volume é separado pra cada um.</small></div>`,
    aoAbrir: (c) => {
      const inp = c.querySelector('#yt-link');
      const atualizar = () => {
        const { video, lista } = linkYoutube(inp.value.trim());
        c.querySelector('#yt-op-lista').hidden = !(lista && video); // só playlist (sem vídeo) toca a lista sempre
        $('#dlg-form-ok').textContent = lista && (!video || c.querySelector('#yt-inteira').checked) ? (tem && c.querySelector('[name="yt-modo"]:checked').value === 'fila' ? 'Adicionar playlist' : 'Tocar playlist') : tem && c.querySelector('[name="yt-modo"]:checked').value === 'fila' ? 'Adicionar à fila' : 'Assistir';
      };
      c.addEventListener('input', atualizar);
      c.addEventListener('change', atualizar);
      inp.focus();
    },
    aoEnviar: (c) => {
      const { video, lista } = linkYoutube(c.querySelector('#yt-link').value.trim());
      if (!video && !lista) { aviso('Esse link não parece ser de um vídeo ou playlist do YouTube.'); return false; }
      colocarNoAssistir({ video, lista, inteira: c.querySelector('#yt-inteira').checked, modo: c.querySelector('[name="yt-modo"]:checked')?.value });
    },
  });
});
// janela da fila: lista os próximos, com tocar agora / tirar / embaralhar / limpar
let filaAberta = false;
function htmlFila() {
  const s = estado.assistir;
  if (!s) return '<p class="fila-vazia">Nada tocando.</p>';
  const item = (f, i) => `<li data-i="${i}" data-video="${esc(f.video)}"><img src="https://i.ytimg.com/vi/${esc(f.video)}/default.jpg" alt="" loading="lazy">
      <span class="fila-txt"><b>${esc(f.titulo || 'youtu.be/' + f.video)}</b><small>${esc(perfil(f.por).nome)}</small></span>
      <button type="button" class="btn pequeno link" data-fila="tocar-item" title="Tocar agora">${icone('play')}</button>
      <button type="button" class="btn pequeno link" data-fila="remover-item" title="Tirar da fila">✕</button></li>`;
  return `<div class="fila-agora"><img src="https://i.ytimg.com/vi/${esc(s.video)}/default.jpg" alt=""><span class="fila-txt"><small>Tocando agora</small><b>${esc(s.titulo || 'YouTube')}</b></span></div>
    ${s.lista ? `<p class="fila-lista">${icone('fila')} Playlist${s.lista.titulo ? ': ' + esc(s.lista.titulo) : ''}</p>` : ''}
    ${s.fila.length ? `<div class="fila-acoes"><span>${s.fila.length} na fila</span><button type="button" class="btn pequeno link" data-fila="embaralhar">Embaralhar</button><button type="button" class="btn pequeno link" data-fila="limpar-fila">Limpar</button></div>
    <ol class="fila-itens">${s.fila.map(item).join('')}</ol>` : '<p class="fila-vazia">A fila está vazia. Cole um link em "Colocar outro vídeo" → "Adicionar à fila", ou uma playlist inteira.</p>'}`;
}
function abrirFila() {
  filaAberta = true;
  abrirFormulario({
    titulo: 'Fila do assistir junto', ok: '',
    extra: '<button type="button" class="btn pequeno" id="fila-adicionar">Adicionar vídeo ou playlist</button>',
    corpo: `<div class="fila" id="fila-corpo">${htmlFila()}</div>`,
    aoFechar: () => { filaAberta = false; },
    aoAbrir: (c) => {
      c.querySelector('#fila-corpo').addEventListener('click', (e) => {
        const a = e.target.closest('[data-fila]')?.dataset.fila;
        if (!a) return;
        const li = e.target.closest('li');
        if (a === 'limpar-fila' && !confirm('Tirar todos os vídeos da fila?')) return;
        enviar({ t: 'assistir', acao: a, i: li ? Number(li.dataset.i) : undefined, video: li?.dataset.video });
      });
      $('#fila-adicionar').addEventListener('click', () => { fecharFormulario(); $('#btn-assistir').click(); });
    },
  });
}
function tratarAssistir(m) {
  if (m.agora) estado.offsetRelogio = m.agora - Date.now();
  estado.assistir = m.estado || null;
  if (!estado.assistir) destruirPlayerYT();
  if (m.uid && m.uid !== estado.uid && m.acao) {
    const nome = esc(perfil(m.uid).nome);
    const qtd = m.qtd > 1 ? `${m.qtd} vídeos` : 'um vídeo';
    const txt = {
      abrir: m.qtd > 1 ? `${nome} colocou uma playlist (${qtd})` : `${nome} colocou um vídeo`, enfileirar: `${nome} adicionou ${qtd} na fila`,
      play: `${nome} deu play`, pause: `${nome} pausou o vídeo`, seek: `${nome} pulou pra ${fmtDuracao(m.estado?.pos)}`, fechar: `${nome} fechou o vídeo`,
      proximo: m.auto ? '' : `${nome} pulou pro próximo`, 'tocar-item': `${nome} trocou o vídeo`, embaralhar: `${nome} embaralhou a fila`, 'limpar-fila': `${nome} limpou a fila`,
    }[m.acao];
    if (txt) mostrarToastSom('📺 ' + txt);
  }
  if (filaAberta) { const c = $('#fila-corpo'); if (c) c.innerHTML = htmlFila(); }
  renderVistaVoz();
  atualizarBotoes();
  sincronizarYT();
}
function encerrarAssistir() {
  estado.assistir = null;
  destruirPlayerYT();
}
function destruirPlayerYT() {
  try { yt.player?.destroy(); } catch { /* ok */ }
  yt.player = null;
  yt.video = null;
  yt.pronto = false;
  yt.tentativas = 0;
}
function criarTileYT() {
  const el = document.createElement('div');
  el.className = 'tile tile-tela tile-yt';
  el.innerHTML = `<div class="yt-lugar"><div></div></div><div class="yt-tampa"></div><div class="yt-aviso" hidden></div>
    <div class="rotulo"><span></span></div>
    <div class="yt-controles"><button type="button" data-yt="toggle" title="Play / pausa">${icone('play')}</button><span class="yt-tempo">0:00 / 0:00</span>
      <input type="range" class="yt-seek" min="0" max="1000" value="0" aria-label="Posição do vídeo">
      <label class="vol" title="Volume (só pra você)">${icone('alto')}<input type="range" class="yt-vol" min="0" max="100" value="${Number(localStorage.getItem('ytVol') ?? 80)}"></label>
      <button type="button" data-yt="proximo" title="Próximo da fila">${icone('proximo')}</button>
      <button type="button" data-yt="fila" title="Fila"><span class="yt-qtd"></span>${icone('fila')}</button>
      <button type="button" data-yt="trocar" title="Colocar outro vídeo / playlist">${icone('assistir')}</button><button type="button" data-yt="fechar" title="Fechar pra todo mundo">✕</button>
      <button type="button" class="cheia" title="Tela cheia">${icone('tela_cheia')}</button></div>`;
  el.querySelector('.yt-tampa').addEventListener('click', () => {
    const jaFocado = el.classList.contains('foco');
    el.parentElement.querySelectorAll('.foco').forEach((x) => x.classList.remove('foco'));
    if (!jaFocado) el.classList.add('foco');
    el.parentElement.classList.toggle('focado', !jaFocado);
    atualizarClipe();
  });
  el.querySelector('.yt-tampa').addEventListener('dblclick', () => telaCheia(el));
  el.querySelector('.cheia').addEventListener('click', () => telaCheia(el));
  el.querySelector('.yt-controles').addEventListener('click', (e) => {
    const a = e.target.closest('[data-yt]')?.dataset.yt;
    const s = estado.assistir;
    if (!a || !s) return;
    if (a === 'toggle') {
      const pos = yt.pronto ? yt.player.getCurrentTime() : posEsperada(s);
      enviar({ t: 'assistir', acao: s.tocando ? 'pause' : 'play', pos });
    }
    if (a === 'trocar') $('#btn-assistir').click();
    if (a === 'fila') abrirFila();
    if (a === 'proximo' && s.fila?.length) enviar({ t: 'assistir', acao: 'proximo', de: s.video });
    if (a === 'fechar' && confirm('Fechar o vídeo pra todo mundo da sala?')) enviar({ t: 'assistir', acao: 'fechar' });
  });
  const seek = el.querySelector('.yt-seek');
  seek.addEventListener('input', () => { yt.arrastando = true; });
  seek.addEventListener('change', () => {
    yt.arrastando = false;
    const dur = yt.pronto ? yt.player.getDuration() : 0;
    if (dur) enviar({ t: 'assistir', acao: 'seek', pos: (seek.value / 1000) * dur });
  });
  el.querySelector('.yt-vol').addEventListener('input', (e) => {
    localStorage.setItem('ytVol', e.target.value);
    if (yt.pronto) { yt.player.setVolume(Number(e.target.value)); if (Number(e.target.value)) yt.player.unMute(); }
  });
  el.querySelector('.yt-aviso').addEventListener('click', () => { if (yt.pronto) { yt.player.playVideo(); yt.tentativas = 0; } });
  return el;
}
async function atualizarTileYT(el) {
  const s = estado.assistir;
  if (!s) return;
  const n = s.fila?.length || 0;
  el.querySelector('.rotulo span').textContent = `${s.titulo || 'YouTube'} · colocado por ${perfil(s.por).nome}${n ? ` · ${n} na fila` : ''}`;
  el.querySelector('[data-yt="proximo"]').disabled = !n;
  el.querySelector('.yt-qtd').textContent = n || '';
  el.querySelector('[data-yt="toggle"]').innerHTML = icone(s.tocando ? 'pausa' : 'play');
  if (yt.video === s.video && yt.el === el) return;
  const trocouElemento = yt.el !== el;
  yt.el = el;
  yt.video = s.video;
  const aviso = el.querySelector('.yt-aviso');
  delete aviso.dataset.erro;
  aviso.hidden = true;
  try { await carregarYT(); } catch {
    aviso.dataset.erro = 1;
    aviso.hidden = false;
    aviso.textContent = 'Não consegui carregar o YouTube.';
    return;
  }
  if (yt.video !== s.video || yt.el !== el) return;
  if (yt.player && yt.pronto && !trocouElemento) {
    yt.player.loadVideoById({ videoId: s.video, startSeconds: posEsperada(estado.assistir) });
    return;
  }
  destruirPlayerYT();
  yt.video = s.video;
  el.querySelector('.yt-lugar').innerHTML = '<div></div>';
  yt.player = new YT.Player(el.querySelector('.yt-lugar > div'), {
    videoId: s.video, width: '100%', height: '100%',
    playerVars: { controls: 0, disablekb: 1, rel: 0, playsinline: 1, modestbranding: 1, iv_load_policy: 3, fs: 0, start: Math.floor(posEsperada(s)), origin: location.origin },
    events: {
      onReady: () => {
        yt.pronto = true;
        yt.player.setVolume(Number(localStorage.getItem('ytVol') ?? 80));
        sincronizarYT();
      },
      onStateChange: () => sincronizarYT(),
      onError: (e) => {
        const av = yt.el?.querySelector('.yt-aviso');
        if (!av) return;
        av.dataset.erro = 1;
        av.hidden = false;
        av.textContent = [101, 150].includes(e.data) ? 'O dono desse vídeo não deixa ele ser assistido fora do YouTube. Tente outro.' : 'Esse vídeo não pode ser tocado (privado, removido ou com restrição).';
        // numa playlist, pula sozinho o vídeo que não toca
        const s = estado.assistir;
        if (s?.fila?.length && yt.pediuProximo !== s.video) {
          const de = s.video;
          av.textContent += ' Pulando pro próximo…';
          setTimeout(() => { if (estado.assistir?.video === de) { yt.pediuProximo = de; enviar({ t: 'assistir', acao: 'proximo', de, auto: true }); } }, 3000);
        }
      },
    },
  });
}
function sincronizarYT() {
  const s = estado.assistir;
  const p = yt.player;
  if (!s || !p || !yt.pronto || typeof p.getPlayerState !== 'function') return;
  const E = window.YT.PlayerState;
  const st = p.getPlayerState();
  const atual = p.getCurrentTime() || 0;
  const dur = p.getDuration() || 0;
  const alvo = dur ? Math.min(posEsperada(s), dur) : posEsperada(s);
  const acabou = dur && alvo >= dur - 0.6;
  // terminou: pede o próximo da fila (todo mundo pede, o servidor só aceita o primeiro)
  if ((acabou || st === E.ENDED) && s.tocando && s.fila?.length && yt.pediuProximo !== s.video) {
    yt.pediuProximo = s.video;
    enviar({ t: 'assistir', acao: 'proximo', de: s.video, auto: true, pos: dur });
  }
  if (s.tocando && !acabou) {
    if (Math.abs(atual - alvo) > 2) p.seekTo(alvo, true);
    if (st !== E.PLAYING && st !== E.BUFFERING) { p.playVideo(); yt.tentativas++; } else yt.tentativas = 0;
  } else {
    if (st === E.PLAYING) p.pauseVideo();
    if (!acabou && Math.abs(atual - alvo) > 1) p.seekTo(alvo, true);
    yt.tentativas = 0;
  }
  const el = yt.el;
  if (!el) return;
  const av = el.querySelector('.yt-aviso');
  if (!av.dataset.erro) {
    const bloqueado = yt.tentativas > 5;
    av.hidden = !bloqueado;
    el.classList.toggle('bloqueado', bloqueado);
    if (bloqueado) av.textContent = 'O navegador bloqueou o som automático. Clique aqui pra assistir junto.';
  }
  el.querySelector('.yt-tempo').textContent = `${fmtDuracao(atual)} / ${fmtDuracao(dur)}`;
  if (!yt.arrastando) el.querySelector('.yt-seek').value = dur ? Math.round((atual / dur) * 1000) : 0;
}
setInterval(sincronizarYT, 700);

// ================================================================== clipes (últimos segundos da transmissão de tela)
const clipe = { fonte: null, stream: null, recs: [], mime: '', dest: null, micSrc: null, ciclo: null, segundo: null };
const CICLO_CLIPE = 60e3;
function tipoClipe() {
  if (clipe.mime) return clipe.mime;
  clipe.mime = ['video/mp4;codecs=avc1,opus', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((t) => window.MediaRecorder?.isTypeSupported(t)) || '';
  return clipe.mime;
}
function fonteClipe() {
  if (!voz.canal) return null;
  const ps = estado.voz[voz.canal] || [];
  const foco = document.querySelector('#telas .tile-tela.foco:not(.tile-yt) video');
  if (foco?.srcObject?.getVideoTracks().length) return foco.srcObject;
  for (const u of ps) {
    if (u.id === estado.cid || !u.tela) continue;
    const st = voz.pares.get(u.id)?.videoStream;
    if (st?.getVideoTracks().some((t) => t.readyState === 'live')) return st;
  }
  return voz.tela || null;
}
function atualizarClipe() {
  const ligado = cfg.clipes && !!window.MediaRecorder && !!tipoClipe();
  const f = ligado ? fonteClipe() : null;
  const trilha = f?.getVideoTracks()[0];
  if ((trilha?.id || null) !== (clipe.fonte || null)) {
    pararGravadoresClipe();
    if (trilha) iniciarGravadoresClipe(f);
  }
  $('#btn-clipe').hidden = !clipe.recs.length;
}
function montarStreamClipe(fonte) {
  const ctx = contexto();
  if (!clipe.dest) {
    clipe.dest = ctx.createMediaStreamDestination();
    voz.mestre.connect(clipe.dest); // o que você ouve: vozes, som das telas, soundboard
  }
  try { clipe.micSrc?.disconnect(); } catch { /* ok */ }
  clipe.micSrc = null;
  if (voz.mic?.getAudioTracks().length) {
    try { clipe.micSrc = ctx.createMediaStreamSource(voz.mic); clipe.micSrc.connect(clipe.dest); } catch { /* sem mic */ }
  }
  if (fonte === voz.tela && voz.tela.getAudioTracks().length) {
    try { const s = ctx.createMediaStreamSource(new MediaStream(voz.tela.getAudioTracks())); s.connect(clipe.dest); clipe.telaSrc = s; } catch { /* ok */ }
  }
  return new MediaStream([fonte.getVideoTracks()[0], ...clipe.dest.stream.getAudioTracks()]);
}
function novoGravadorClipe() {
  const r = { partes: [], inicio: Date.now(), rec: null };
  try {
    r.rec = new MediaRecorder(clipe.stream, { mimeType: tipoClipe(), videoBitsPerSecond: 3_500_000, audioBitsPerSecond: 128_000 });
  } catch (e) {
    console.warn('clipe', e);
    return null;
  }
  r.rec.ondataavailable = (e) => { if (e.data.size) r.partes.push(e.data); };
  r.rec.start(1000);
  return r;
}
function iniciarGravadoresClipe(fonte) {
  clipe.fonte = fonte.getVideoTracks()[0].id;
  clipe.stream = montarStreamClipe(fonte);
  const r = novoGravadorClipe();
  if (!r) { clipe.fonte = null; return; }
  clipe.recs = [r];
  // dois gravadores defasados em 30 s: sempre existe um com pelo menos os últimos 30 segundos
  clipe.segundo = setTimeout(() => { const r2 = clipe.stream && novoGravadorClipe(); if (r2) clipe.recs.push(r2); }, CICLO_CLIPE / 2);
  clipe.ciclo = setInterval(() => {
    clipe.recs = clipe.recs.map((x) => {
      if (Date.now() - x.inicio < CICLO_CLIPE) return x;
      try { x.rec.stop(); } catch { /* ok */ }
      return novoGravadorClipe() || x;
    });
  }, 2000);
}
function pararGravadoresClipe() {
  clearTimeout(clipe.segundo);
  clearInterval(clipe.ciclo);
  for (const r of clipe.recs) { try { r.rec.stop(); } catch { /* ok */ } }
  clipe.recs = [];
  clipe.fonte = null;
  clipe.stream = null;
  try { clipe.micSrc?.disconnect(); clipe.telaSrc?.disconnect(); } catch { /* ok */ }
  clipe.micSrc = null;
  clipe.telaSrc = null;
  $('#btn-clipe').hidden = true;
}
function pararGravador(r) {
  return new Promise((ok) => {
    r.rec.onstop = () => ok(new Blob(r.partes, { type: (r.rec.mimeType || tipoClipe()).split(';')[0] }));
    try { r.rec.stop(); } catch { ok(null); }
  });
}
async function salvarClipe() {
  if (!clipe.recs.length) {
    return aviso(cfg.clipes ? 'Não tem nenhuma transmissão de tela pra gravar agora.' : 'Ligue os clipes nas configurações de voz primeiro.');
  }
  const r = clipe.recs.reduce((a, b) => (a.inicio < b.inicio ? a : b));
  const i = clipe.recs.indexOf(r);
  const segundos = Math.round((Date.now() - r.inicio) / 1000);
  const novo = novoGravadorClipe();
  if (novo) clipe.recs[i] = novo; else clipe.recs.splice(i, 1);
  const blob = await pararGravador(r);
  if (!blob || blob.size < 2000) return aviso('Ainda não deu tempo de gravar nada.');
  som('entrar');
  const url = URL.createObjectURL(blob);
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  const d = new Date();
  const nome = `clipe-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}.${ext}`;
  const destino = estado.chatNaCall && voz.canal ? voz.canal : estado.canalAtual;
  abrirFormulario({
    titulo: 'Clipe salvo',
    ok: `Enviar em ${infoCanal(destino).rotulo}`,
    extra: `<a class="btn link" href="${url}" download="${nome}">${icone('baixar')} Baixar</a>`,
    corpo: `<video class="previa-clipe" src="${url}" controls playsinline></video><small>Os últimos ${segundos} segundos · ${fmtTamanho(blob.size)}</small>`,
    aoEnviar: async () => {
      if (blob.size > 50 * 1024 * 1024) { aviso('O clipe passou de 50 MB. Baixe ele e corte antes de enviar.'); return false; }
      try {
        const res = await subirArquivo(blob, nome);
        enviar({ t: 'msg', canal: destino, arquivo: { url: res.url, nome } });
        aviso('Clipe enviado.');
      } catch (e) { aviso('Não deu pra enviar o clipe: ' + e.message); return false; }
    },
    aoFechar: () => setTimeout(() => URL.revokeObjectURL(url), 60e3),
  });
  if (document.hidden || !document.hasFocus()) desk.aviso?.('Clipe salvo', 'Abra o Resencord pra enviar ou baixar.');
}
$('#btn-clipe').addEventListener('click', salvarClipe);
desk.aoClipe?.(() => salvarClipe());

// ================================================================== jogando agora (só no app de Windows)
let jogoAtual = null;
desk.aoJogo?.((jogo) => {
  jogoAtual = jogo ? String(jogo).slice(0, 64) : null;
  if (cfg.mostrarJogo) enviar({ t: 'jogando', jogo: jogoAtual });
});

// ================================================================== configurações novas (valem na hora)
$('#rng-sons').addEventListener('input', (e) => {
  cfg.volSons = e.target.value / 100;
  localStorage.setItem('volSons', String(e.target.value));
});
$('#chk-clipes').addEventListener('change', (e) => {
  cfg.clipes = e.target.checked;
  localStorage.setItem('clipes', cfg.clipes ? '1' : '0');
  atualizarClipe();
});
$('#chk-jogo').addEventListener('change', (e) => {
  cfg.mostrarJogo = e.target.checked;
  localStorage.setItem('mostrarJogo', cfg.mostrarJogo ? '1' : '0');
  enviar({ t: 'jogando', jogo: cfg.mostrarJogo ? jogoAtual : null });
});

aplicarPTTNativo();
iniciar();

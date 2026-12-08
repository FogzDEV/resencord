'use strict';
/* Resencord — cliente. Chat via WebSocket, voz e tela via WebRTC em malha (cada um conecta direto com cada um). */

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const corSegura = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#5865f2');
const RE_UPLOAD = /^\/uploads\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/;
const CORES = ['#5865f2', '#eb459e', '#3ba55c', '#faa61a', '#ed4245', '#f47b67', '#00b0f4', '#9b84ec', '#e67e22', '#1abc9c', '#57f287', '#fee75c'];

// ------------------------------------------------------------------ ícones
const ICONES = {
  mic: '<path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/>',
  fone: '<path d="M12 3a9 9 0 0 0-9 9v7a2 2 0 0 0 2 2h3v-8H5v-1a7 7 0 0 1 14 0v1h-3v8h3a2 2 0 0 0 2-2v-7a9 9 0 0 0-9-9z"/>',
  tela: '<path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6v2h3v2H7v-2h3v-2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v10h16V6H4z"/>',
  desligar: '<path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.96.96 0 0 1 0-1.36C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.72c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85 1 1 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/>',
  engrenagem: '<path fill-rule="evenodd" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.3 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.3-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5-2.1-1.6zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/>',
  alto: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06A9 9 0 0 0 14 3.23z"/>',
  mais: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z"/>',
  menu: '<path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z"/>',
  tela_cheia: '<path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>',
  responder: '<path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/>',
  alto_off: '<path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/>',
  lixo: '<path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>',
  mic_off: '<path d="M19 11h-2c0 .74-.16 1.43-.43 2.05l1.47 1.47A6.9 6.9 0 0 0 19 11zm-4 .17V5a3 3 0 0 0-5.94-.59L15 10.34v.83zM4.27 3 3 4.27l6 6V11a3 3 0 0 0 4.07 2.8l1.65 1.65A5 5 0 0 1 7 11H5a7 7 0 0 0 6 6.92V21h2v-3.08a7 7 0 0 0 2.75-.96L19.73 21 21 19.73 4.27 3z"/>',
  editar: '<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>',
  emoji: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm-3.5-9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm7 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12 17.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z"/>',
  fixar: '<path d="M16 9V4h1a1 1 0 0 0 0-2H7a1 1 0 0 0 0 2h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/>',
  buscar: '<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>',
  arquivo: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm4 18H6V4h7v5h5v11z"/>',
  baixar: '<path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/>',
  enquete: '<path d="M3 13h4v8H3v-8zm7-10h4v18h-4V3zm7 6h4v12h-4V9z"/>',
  evento: '<path d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2zm-7 5h5v5h-5v-5z"/>',
  sons: '<path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/>',
  assistir: '<path d="M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18v12zM9.5 7.5v7l6-3.5-6-3.5z"/>',
  tesoura: '<path d="M9.64 7.64A4 4 0 1 0 6 10c.59 0 1.14-.13 1.64-.36L10 12l-2.36 2.36A3.96 3.96 0 0 0 6 14a4 4 0 1 0 3.64 2.36L12 14l7 7h3v-1L9.64 7.64zM6 8a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm0 12a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm6-7.5a.5.5 0 1 1 0-1 .5.5 0 0 1 0 1zM19 3l-6 6 2 2 7-7V3h-3z"/>',
  chat: '<path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm0 14H5.17L4 17.17V4h16v12z"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  pausa: '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>',
  proximo: '<path d="M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z"/>',
  pessoas: '<path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5C15 14.17 10.33 13 8 13zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>',
  alto_falante: '<path d="M17 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm0 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm0-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>',
  fila: '<path d="M3 6h12v2H3zm0 4h12v2H3zm0 4h8v2H3zm14-4v8l5-4z"/>',
  fone_off: '<path d="M12 3a9 9 0 0 0-7.3 3.74l1.44 1.44A7 7 0 0 1 19 12v1h-3v3.17L19.83 20A2 2 0 0 0 21 18.17V12a9 9 0 0 0-9-9zM2.1 2.1.69 3.51l2.9 2.9A8.96 8.96 0 0 0 3 12v7a2 2 0 0 0 2 2h3v-8H5v-1c0-1.26.34-2.44.92-3.46l13.57 13.57 1.41-1.41L2.1 2.1z"/>',
};
const icone = (n) => `<svg viewBox="0 0 24 24" class="ic" aria-hidden="true">${ICONES[n]}</svg>`;
document.querySelectorAll('[data-icone]').forEach((el) => { el.innerHTML = icone(el.dataset.icone); });

// ------------------------------------------------------------------ estado
const estado = {
  cid: null, // id desta conexão (usado na voz)
  uid: null, // id da conta
  servidor: 'Resencord',
  precisaConvite: false,
  canais: { texto: [], voz: [] },
  mensagens: {},
  perfis: {},
  presenca: new Map(), // uid -> 'online' | 'ausente' | 'ocupado'
  meuStatus: 'online',
  convite: '',
  respondendo: null,
  voz: {},
  ice: [],
  canalAtual: null,
  vista: 'chat',
  naoLidas: {}, // canal -> mensagens não lidas
  mencoesN: {}, // canal -> menções não lidas (e mensagens diretas)
  lidas: {}, // canal -> horário da última mensagem lida (fica salvo no servidor)
  temMais: {}, // canal -> se o servidor tem mensagens mais antigas
  jogos: new Map(), // uid -> jogo que a pessoa está jogando
  sons: [],
  assistir: null, // assistir junto na sala de voz atual
  offsetRelogio: 0, // diferença entre o relógio do servidor e o daqui
  chatNaCall: false,
  canalTextoAntes: null,
  editando: null,
  digitando: {},
  conectadoAntes: false,
  versao: null,
  atualizarAoSairDaCall: false,
};
const cfg = {
  mic: localStorage.getItem('mic') || '',
  saida: localStorage.getItem('saida') || '',
  portao: Number(localStorage.getItem('portao') ?? 40),
  supressao: Number(localStorage.getItem('supressao') ?? 60), // supressor espectral do Resencord (0 = desligado)
  // supressor de ruído: 'ia' (RNNoise, igual ao Discord), 'classico' (espectral) ou 'off'
  modoRuido: localStorage.getItem('modoRuido') || (localStorage.getItem('supressao') === '0' ? 'off' : 'ia'),
  forcaIA: Number(localStorage.getItem('forcaIA') ?? 50), // 0 = só limpa | 100 = silêncio total fora da fala
  portaoAuto: localStorage.getItem('portaoAuto') === '1',
  antiClique: localStorage.getItem('antiClique') !== '0',
  ruido: localStorage.getItem('ruido') !== '0',
  qualidade: localStorage.getItem('qualidade') || '720-30',
  modo: localStorage.getItem('modo') || 'motion',
  modoEntrada: localStorage.getItem('modoEntrada') === 'ptt' ? 'ptt' : 'voz',
  teclaPTT: lerJSON('teclaPTT', null), // { code, nome, nativo }
  volSons: Number(localStorage.getItem('volSons') ?? 60) / 100,
  volEfeitos: Number(localStorage.getItem('volEfeitos') ?? 70) / 100, // sons do app (entrar/sair, mensagem...)
  somEnviar: localStorage.getItem('somEnviar') === '1',
  clipes: localStorage.getItem('clipes') ? localStorage.getItem('clipes') === '1' : !!window.resencordDesktop,
  mostrarJogo: localStorage.getItem('mostrarJogo') !== '0',
};
const voz = {
  canal: null,
  mic: null,
  tela: null,
  mudo: localStorage.getItem('mudo') === '1',
  surdo: false,
  mudoAntesSurdo: false,
  pares: new Map(),
  ctx: null,
  analisadores: new Map(),
  falando: new Set(),
  volumes: lerJSON('volumes', {}),
  mutados: new Set(lerJSON('mutados', [])),
  mestre: null,
  anteriores: new Set(),
  pttAtivo: false,
};
function lerJSON(k, padrao) { try { return JSON.parse(localStorage.getItem(k)) || padrao; } catch { return padrao; } }

let ws = null;
let token = localStorage.getItem('token') || '';
let tentativas = 0;
let reconectarTimer = null;
let naoLidasTitulo = 0;

// ------------------------------------------------------------------ perfis e avatares
const perfil = (uid) => estado.perfis[uid] || { id: uid, nome: 'Alguém', usuario: '', cor: '#5865f2', avatar: null };
const eu = () => perfil(estado.uid);
function htmlAvatar(p, classe = '') {
  const conteudo = p.avatar && RE_UPLOAD.test(p.avatar)
    ? `<img src="${p.avatar}" alt="" loading="lazy">`
    : esc([...(p.nome || '?').trim()][0]?.toUpperCase() || '?');
  return `<div class="avatar ${classe}" style="background:${corSegura(p.cor)}">${conteudo}</div>`;
}
const participante = (cid) => (estado.voz[voz.canal] || []).find((u) => u.id === cid);

// ------------------------------------------------------------------ login e cadastro
async function iniciar() {
  try {
    const c = await fetch('/config').then((r) => r.json());
    estado.servidor = c.servidor;
    estado.precisaConvite = c.precisaConvite;
    estado.linkApp = c.linkApp || '';
  } catch { /* usa padrão */ }
  document.title = estado.servidor;
  document.querySelectorAll('.nome-srv').forEach((el) => { el.textContent = estado.servidor; });
  $('#lbl-convite').hidden = !estado.precisaConvite;

  const convite = new URLSearchParams(location.search).get('convite');
  if (convite) {
    $('#cad-convite').value = convite;
    history.replaceState(null, '', location.pathname);
  }
  // link de nova senha que o admin mandou: /#nova-senha=...
  const link = /^#nova-senha=([A-Za-z0-9_-]{30,80})$/.exec(location.hash);
  if (link) {
    history.replaceState(null, '', location.pathname);
    abrirLinkSenha(link[1]);
    return;
  }
  if (token) conectar();
  else mostrarLogin(convite ? 'cadastro' : 'entrar');
}

function mostrarLogin(modo) {
  $('#carregando').hidden = true;
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#form-entrar').hidden = modo !== 'entrar';
  $('#form-cadastro').hidden = modo !== 'cadastro';
  $('#form-recuperar').hidden = modo !== 'recuperar';
  $('#form-nova-senha').hidden = modo !== 'nova-senha';
  // só põe o cursor no primeiro campo se a pessoa ainda não estiver digitando em outro
  requestAnimationFrame(() => {
    const ativo = document.activeElement;
    const primeiro = { entrar: '#ent-usuario', cadastro: '#cad-nome', recuperar: '#rec-usuario', 'nova-senha': '#nova-senha' }[modo];
    if (!ativo || ativo === document.body || ativo.closest('[hidden]')) $(primeiro)?.focus();
  });
}
$('#ir-cadastro').addEventListener('click', (e) => { e.preventDefault(); mostrarLogin('cadastro'); });
$('#ir-entrar').addEventListener('click', (e) => { e.preventDefault(); mostrarLogin('entrar'); });
$('#ir-recuperar').addEventListener('click', (e) => {
  e.preventDefault();
  $('#rec-usuario').value = $('#ent-usuario').value.trim();
  mostrarLogin('recuperar');
});
document.querySelectorAll('.voltar-entrar').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); mostrarLogin('entrar'); }));

async function postar(caminho, corpo) {
  const r = await fetch(caminho, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(corpo),
  });
  let j = {};
  try { j = await r.json(); } catch { /* vazio */ }
  if (!r.ok) { const e = new Error(j.erro || 'Algo deu errado.'); e.campo = j.campo; e.status = r.status; throw e; }
  return j;
}

function marcarInvalido(form, ids) {
  form.querySelectorAll('input').forEach((i) => i.classList.toggle('invalido', ids.includes(i.id)));
}

$('#form-entrar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const usuario = $('#ent-usuario').value.trim();
  const senha = $('#ent-senha').value;
  const faltando = [!usuario && 'ent-usuario', !senha && 'ent-senha'].filter(Boolean);
  marcarInvalido(form, faltando);
  if (faltando.length) { $('#ent-erro').textContent = 'Preencha usuário e senha.'; return; }
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  $('#ent-erro').textContent = '';
  try {
    const j = await postar('/api/entrar', { usuario, senha });
    entrouComToken(j.token);
    $('#ent-senha').value = '';
  } catch (err) {
    $('#ent-erro').textContent = err.message;
    marcarInvalido(form, ['ent-usuario', 'ent-senha']);
  } finally {
    btn.disabled = false;
  }
});

$('#cad-usuario').addEventListener('input', (e) => {
  const v = e.target.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_').replace(/[^a-z0-9_.]/g, '');
  if (v !== e.target.value) e.target.value = v;
});
$('#cad-nome').addEventListener('input', () => {
  const u = $('#cad-usuario');
  if (u.dataset.mexido) return;
  u.value = $('#cad-nome').value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_').replace(/[^a-z0-9_.]/g, '').slice(0, 20);
});
$('#cad-usuario').addEventListener('keydown', (e) => { e.target.dataset.mexido = 1; });

$('#form-cadastro').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const dados = {
    nome: $('#cad-nome').value.trim(),
    usuario: $('#cad-usuario').value.trim(),
    senha: $('#cad-senha').value,
    convite: $('#cad-convite').value.trim(),
  };
  const erro = (msg, ids) => { $('#cad-erro').textContent = msg; marcarInvalido(form, ids); };
  if (!/^[a-z0-9_.]{3,20}$/.test(dados.usuario)) return erro('O nome de usuário precisa ter de 3 a 20 caracteres (letras minúsculas, números, ponto ou _).', ['cad-usuario']);
  if (dados.senha.length < 6) return erro('A senha precisa ter pelo menos 6 caracteres.', ['cad-senha']);
  if (dados.senha !== $('#cad-senha2').value) return erro('As senhas não são iguais.', ['cad-senha2']);
  if (estado.precisaConvite && !dados.convite) return erro('Coloque o código de convite.', ['cad-convite']);
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  erro('', []);
  try {
    const j = await postar('/api/registrar', dados);
    if (j.codigo) codigoParaMostrar = { codigo: j.codigo };
    entrouComToken(j.token);
    form.reset();
  } catch (err) {
    erro(err.message, err.campo ? ['cad-' + err.campo] : []);
  } finally {
    btn.disabled = false;
  }
});

// ---- recuperar senha
// código de recuperação que acabou de ser criado: aparece (uma vez) assim que o app abrir
let codigoParaMostrar = null;
function mostrarCodigoRecuperacao(codigo, motivo) {
  const baixar = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`Resencord (${location.host})\nUsuário: ${eu()?.usuario || ''}\nCódigo de recuperação: ${codigo}\n\nSe esquecer a senha: tela de login > "Esqueceu sua senha?". O código vale uma vez; depois de usar, aparece outro.\n`], { type: 'text/plain' }));
    a.download = 'resencord-codigo-de-recuperacao.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  abrirFormulario({
    titulo: '🔑 Seu código de recuperação',
    ok: 'Já guardei',
    corpo: `<div class="form-campos codigo-rec">
      <p>${esc(motivo || 'Se um dia esquecer a senha, é com esse código que você entra de novo.')} <b>Guarde num lugar seguro</b> (print, bloco de notas, gerenciador de senhas): ele não aparece de novo.</p>
      <div class="codigo-rec-caixa"><code id="codigo-rec-valor">${esc(codigo)}</code></div>
      <div class="codigo-rec-botoes"><button type="button" class="btn pequeno" id="codigo-rec-copiar">Copiar</button><button type="button" class="btn pequeno link" id="codigo-rec-baixar">Baixar .txt</button></div>
      <small>Ele vale uma vez. Quando você usar, aparece outro. Dá pra gerar um novo em Configurações → Código de recuperação.</small></div>`,
    aoAbrir: (c) => {
      c.querySelector('#codigo-rec-copiar').addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(codigo); e.target.textContent = 'Copiado ✓'; } catch { e.target.textContent = 'Selecione e copie'; }
      });
      c.querySelector('#codigo-rec-baixar').addEventListener('click', baixar);
    },
  });
}
// tela "Criar nova senha" a partir do link que o admin mandou
let linkSenha = null;
async function abrirLinkSenha(link) {
  linkSenha = link;
  mostrarLogin('nova-senha');
  $('#nova-erro').textContent = '';
  $('#nova-quem').textContent = 'Carregando…';
  try {
    const j = await postar('/api/link-info', { link });
    $('#nova-quem').innerHTML = `Conta: <b>${esc(j.nome)}</b> (@${esc(j.usuario)})`;
    $('#nova-usuario').value = j.usuario; // pro gerenciador de senhas saber de qual conta é
  } catch (err) {
    $('#nova-quem').textContent = '';
    $('#nova-erro').textContent = err.message;
    $('#form-nova-senha button[type=submit]').disabled = true;
  }
}
$('#form-nova-senha').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const senha = $('#nova-senha').value;
  const msg = (t, ids) => { $('#nova-erro').textContent = t; marcarInvalido(form, ids); };
  if (senha.length < 6) return msg('A senha precisa ter pelo menos 6 caracteres.', ['nova-senha']);
  if (senha !== $('#nova-senha2').value) return msg('As senhas não são iguais.', ['nova-senha2']);
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  msg('', []);
  try {
    const j = await postar('/api/nova-senha', { link: linkSenha, senha });
    linkSenha = null;
    form.reset();
    if (j.codigo) codigoParaMostrar = { codigo: j.codigo, motivo: 'Senha trocada! Aproveite e guarde este código: com ele você troca a senha sozinho(a) da próxima vez.' };
    entrouComToken(j.token);
  } catch (err) {
    msg(err.message, err.campo ? ['nova-' + err.campo] : []);
  } finally {
    btn.disabled = false;
  }
});
$('#rec-codigo').addEventListener('input', (e) => {
  // deixa no formato XXXX-XXXX-XXXX-XXXX enquanto digita/cola
  const limpo = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  const v = limpo.match(/.{1,4}/g)?.join('-') || '';
  if (v !== e.target.value) e.target.value = v;
});
$('#form-recuperar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const usuario = $('#rec-usuario').value.trim().toLowerCase();
  const codigo = $('#rec-codigo').value.trim();
  const nova = $('#rec-senha').value;
  const msg = (t, ids) => { $('#rec-erro').textContent = t; marcarInvalido(form, ids); };
  if (!usuario || !codigo) return msg('Preencha o usuário e o código.', [!usuario && 'rec-usuario', !codigo && 'rec-codigo'].filter(Boolean));
  if (codigo.replace(/-/g, '').length !== 16) return msg('O código tem 16 letras e números.', ['rec-codigo']);
  if (nova.length < 6) return msg('A nova senha precisa ter pelo menos 6 caracteres.', ['rec-senha']);
  if (nova !== $('#rec-senha2').value) return msg('As senhas não são iguais.', ['rec-senha2']);
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  msg('', []);
  try {
    const j = await postar('/api/recuperar', { usuario, codigo, nova });
    form.reset();
    codigoParaMostrar = { codigo: j.codigo, motivo: 'Senha trocada! O código que você usou não vale mais: este é o novo.' };
    entrouComToken(j.token);
  } catch (err) {
    msg(err.message, err.campo === 'nova' ? ['rec-senha'] : ['rec-usuario', 'rec-codigo']);
  } finally {
    btn.disabled = false;
  }
});

function entrouComToken(t) {
  token = t;
  localStorage.setItem('token', t);
  conectar();
}

async function sairDaConta() {
  if (voz.canal) sairVoz(false);
  try { await postar('/api/sair', {}); } catch { /* tanto faz */ }
  encerrarSessaoLocal();
  mostrarLogin('entrar');
}
function encerrarSessaoLocal() {
  token = '';
  localStorage.removeItem('token');
  estado.uid = null;
  estado.conectadoAntes = false;
  clearTimeout(reconectarTimer);
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}

// ------------------------------------------------------------------ conexão em tempo real
function conectar() {
  clearTimeout(reconectarTimer);
  if (ws) { ws.onclose = null; ws.close(); }
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ t: 'entrar', token }));
  ws.onmessage = (e) => { try { tratar(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = () => {
    if (!token) return;
    $('#conexao').hidden = false;
    if (!estado.conectadoAntes) $('#carregando').hidden = false;
    const espera = Math.min(10000, 1000 * 2 ** tentativas++);
    reconectarTimer = setTimeout(conectar, espera);
  };
}

function enviar(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function tratar(m) {
  switch (m.t) {
    case 'erro':
      if (voz.canal) sairVoz(false);
      encerrarSessaoLocal();
      mostrarLogin('entrar');
      $('#ent-erro').textContent = m.msg;
      break;
    case 'aviso':
      aviso(m.msg);
      break;
    case 'meu-status':
      estado.meuStatus = m.status;
      renderUsuario();
      break;
    case 'convite':
      estado.convite = m.codigo;
      renderAdmin();
      break;
    case 'bemvindo': {
      tentativas = 0;
      if (estado.versao && m.versao !== estado.versao && novaVersao()) return;
      estado.versao = m.versao;
      const reconexao = estado.conectadoAntes;
      estado.conectadoAntes = true;
      estado.cid = m.id;
      estado.uid = m.uid;
      estado.servidor = m.servidor;
      estado.canais = m.canais;
      estado.mensagens = m.historico;
      estado.temMais = m.temMais || {};
      estado.lidas = m.lidas || {};
      estado.sons = m.sons || [];
      estado.offsetRelogio = (m.agora || Date.now()) - Date.now();
      estado.jogos = new Map(m.online.filter((o) => o.jogo).map((o) => [o.uid, o.jogo]));
      estado.perfis = Object.fromEntries(m.perfis.map((p) => [p.id, p]));
      estado.presenca = new Map(m.online.map((o) => [o.uid, o.status]));
      estado.meuStatus = m.meuStatus || 'online';
      estado.convite = m.convite || '';
      ausenteAuto = false;
      estado.voz = m.voz;
      estado.ice = m.ice;
      if (!estado.canalAtual) estado.canalAtual = localStorage.getItem('ultimoCanal');
      if (!estado.canalAtual || !estado.mensagens[estado.canalAtual]) estado.canalAtual = m.canais.texto[0]?.id;
      if (estado.chatNaCall && voz.canal) estado.canalAtual = voz.canal;
      recalcularNaoLidas();
      if (jogoAtual && cfg.mostrarJogo) enviar({ t: 'jogando', jogo: jogoAtual });
      $('#login').hidden = true;
      $('#carregando').hidden = true;
      $('#app').hidden = false;
      $('#conexao').hidden = true;
      $('#nome-servidor').textContent = estado.servidor;
      renderTudo();
      if (reconexao && voz.canal) {
        // a conexão caiu durante a call: refaz as ligações
        for (const p of voz.pares.values()) fecharPar(p);
        voz.pares.clear();
        if (voz.mic) monitorar(estado.cid, voz.mic);
        enviar({ t: 'voz-entrar', canal: voz.canal, mudo: voz.mudo, surdo: voz.surdo });
        if (voz.tela) enviarEstadoVoz();
      }
      const rascunhoMsg = sessionStorage.getItem('rascunho');
      if (rascunhoMsg && !inMsg.value) { inMsg.value = rascunhoMsg; ajustarAltura(); }
      sessionStorage.removeItem('rascunho');
      if (!reconexao && matchMedia('(min-width: 701px)').matches) $('#in-msg').focus();
      if (!reconexao) voltarPraCall();
      estado.codigoRecuperacao = m.codigoRecuperacao || 0;
      // código novo (cadastro / senha recuperada): mostra assim que o app abre
      if (codigoParaMostrar) {
        const c = codigoParaMostrar;
        codigoParaMostrar = null;
        setTimeout(() => mostrarCodigoRecuperacao(c.codigo, c.motivo), 400);
      } else if (!estado.codigoRecuperacao && !reconexao && !localStorage.getItem('lembreteCodigo')) {
        // conta antiga sem código: lembra uma vez neste aparelho
        localStorage.setItem('lembreteCodigo', '1');
        setTimeout(() => aviso('🔑 Crie um código de recuperação em Configurações → Código de recuperação. Se esquecer a senha, é com ele que você entra.', 9000), 3000);
      }
      break;
    }
    case 'msg': {
      const msg = m.msg;
      (estado.mensagens[msg.canal] ||= []).push(msg);
      const minha = msg.uid === estado.uid;
      if (estado.digitando[msg.canal]) { estado.digitando[msg.canal].delete(msg.uid); renderDigitando(); }
      const naTela = canalVisivel(msg.canal);
      const focado = !document.hidden && document.hasFocus();
      if (naTela) { anexarMensagem(msg); marcarLido(msg.canal); }
      else if (!minha) {
        estado.naoLidas[msg.canal] = (estado.naoLidas[msg.canal] || 0) + 1;
        if (importante(msg)) estado.mencoesN[msg.canal] = (estado.mencoesN[msg.canal] || 0) + 1;
      }
      if (!minha && !(naTela && focado)) {
        const imp = importante(msg);
        const silenciado = canalSilenciado(msg.canal);
        if (imp || !silenciado) {
          if (!focado) { naoLidasTitulo++; atualizarTitulo(); }
          if (estado.meuStatus !== 'ocupado' && (imp || !focado)) { som(ehDM(msg.canal) ? 'dm' : imp ? 'mencao' : 'msg'); notificar(msg); }
        }
      }
      renderCanais();
      break;
    }
    case 'apagada': {
      const arr = estado.mensagens[m.canal];
      if (!arr) return;
      const i = arr.findIndex((x) => x.id === m.id);
      if (i >= 0) arr.splice(i, 1);
      if (canalVisivel(m.canal)) renderMensagens(true);
      break;
    }
    case 'perfil':
      estado.perfis[m.perfil.id] = m.perfil;
      if (m.perfil.id === estado.uid && $('#dlg-config').open) $('#secao-admin').hidden = !m.perfil.admin;
      renderAdmin();
      renderCanais();
      renderMembros();
      renderUsuario();
      if (chatAberto()) renderMensagens(true);
      if (estado.vista === 'voz') renderVistaVoz();
      break;
    case 'online':
      estado.presenca = new Map(m.online.map((o) => [o.uid, o.status]));
      estado.jogos = new Map(m.online.filter((o) => o.jogo).map((o) => [o.uid, o.jogo]));
      renderMembros();
      renderUsuario();
      break;
    case 'voz':
      estado.voz = m.voz;
      reconciliarVoz();
      renderCanais();
      renderMembros();
      renderVistaVoz();
      break;
    case 'voz-expulso':
      // a mesma conta entrou na call por outra aba/aparelho: esta sai (sem voltar sozinha depois)
      sessionStorage.removeItem('voltarCall');
      if (voz.canal) { sairVoz(); aviso('📱 ' + m.motivo, 8000); }
      break;
    case 'voz-pares':
      if (m.canal !== voz.canal) return;
      tratarAssistir({ estado: m.assistir, agora: m.agora });
      for (const id of m.pares) {
        if (voz.pares.has(id)) continue;
        adicionarTracksLocais(criarPar(id), true);
      }
      break;
    case 'sinal':
      tratarSinal(m.de, m.dados);
      break;
    case 'digitando': {
      const mapa = (estado.digitando[m.canal] ||= new Map());
      mapa.set(m.uid, Date.now() + 4000);
      renderDigitando();
      break;
    }
    default:
      tratarExtra(m);
  }
}

// ------------------------------------------------------------------ app de computador e notificações
const NO_APP = !!window.resencordDesktop;
function notificar(msg) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!NO_APP && localStorage.getItem('notificacoes') !== '1') return;
  const p = autorDe(msg);
  const info = infoCanal(msg.canal);
  try {
    const n = new Notification(info.tipo === 'dm' ? `${p.nome} (mensagem direta)` : `${p.nome} em ${info.rotulo}`, {
      body: resumoMsg(msg).slice(0, 180),
      icon: p.avatar && RE_UPLOAD.test(p.avatar) ? p.avatar : '/icones/app-192.png',
      tag: 'msg-' + msg.canal,
      silent: true,
    });
    n.onclick = () => { window.focus(); abrirCanal(msg.canal); n.close(); };
  } catch { /* sem suporte */ }
}
if (NO_APP && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});

// ------------------------------------------------------------------ atualização automática
// Versão nova no servidor: recarrega na hora, mesmo em call. Quem estava numa sala volta pra ela sozinho.
function novaVersao() {
  recarregar();
  return true;
}
function recarregar() {
  if (inMsg.value.trim()) sessionStorage.setItem('rascunho', inMsg.value);
  if (voz.canal) {
    sessionStorage.setItem('voltarCall', JSON.stringify({ canal: voz.canal, vista: estado.vista, mudo: voz.mudo, surdo: voz.surdo, chat: estado.chatNaCall }));
  }
  location.reload();
}
async function voltarPraCall() {
  let v = null;
  try { v = JSON.parse(sessionStorage.getItem('voltarCall')); } catch { /* nada */ }
  sessionStorage.removeItem('voltarCall');
  if (!v || !estado.canais.voz.some((c) => c.id === v.canal) || voz.canal) return;
  voz.mudo = !!v.mudo;
  voz.surdo = !!v.surdo;
  await entrarVoz(v.canal);
  if (v.chat) alternarChatCall(true);
  if (v.vista !== 'voz') mostrarVista('chat');
  aviso(voz.ctx?.state === 'suspended' ? 'O app foi atualizado e você voltou pra call. Clique em qualquer lugar pra voltar a ouvir.' : 'O app foi atualizado e você voltou pra call.', 6000);
}
$('#btn-atualizar-agora').addEventListener('click', () => { if (voz.canal) sairVoz(true); recarregar(); });

// ------------------------------------------------------------------ render geral
function renderTudo() {
  renderCanais();
  renderMembros();
  renderUsuario();
  mostrarVista(estado.vista === 'voz' && voz.canal ? 'voz' : 'chat');
}

function mostrarVista(v) {
  if (v === 'chat' && estado.chatNaCall) alternarChatCall(false, true);
  estado.vista = v;
  $('#vista-chat').hidden = v !== 'chat' && !estado.chatNaCall;
  $('#vista-voz').hidden = v !== 'voz';
  $('#btn-fixadas').hidden = v !== 'chat';
  if (v === 'chat') {
    const info = infoCanal(estado.canalAtual);
    if (info.tipo === 'voz') $('#titulo-icone').innerHTML = icone('chat');
    else $('#titulo-icone').textContent = info.tipo === 'dm' ? '@' : '#';
    $('#titulo-canal').textContent = info.nome;
    $('#in-msg').placeholder = info.tipo === 'dm' ? `Conversar com @${info.nome}` : info.nome ? `Conversar em ${info.rotulo}` : '';
    marcarLido(estado.canalAtual);
    renderMensagens();
    renderDigitando();
  } else {
    const c = estado.canais.voz.find((x) => x.id === voz.canal);
    $('#titulo-icone').innerHTML = icone('alto');
    $('#titulo-canal').textContent = c ? c.nome : '';
    renderVistaVoz();
  }
  renderCanais();
  $('#lateral').classList.remove('aberta');
}

const contador = (n) => (n ? `<span class="contador">${n > 99 ? '99+' : n}</span>` : '');
function renderCanais() {
  $('#lista-texto').innerHTML = estado.canais.texto.map((c) => {
    const silenciado = canaisSilenciados.has(c.id);
    const n = silenciado ? 0 : estado.naoLidas[c.id] || 0;
    const ativo = estado.vista === 'chat' && c.id === estado.canalAtual;
    return `<li class="canal${ativo ? ' ativo' : ''}${n ? ' nao-lido' : ''}${silenciado ? ' silenciado' : ''}" data-texto="${c.id}">
      <span class="hash">#</span><span class="nome">${esc(c.nome)}</span>${contador(estado.mencoesN[c.id] || 0)}</li>`;
  }).join('');
  const dms = Object.keys(estado.mensagens).filter(ehDM)
    .map((id) => ({ id, ultimo: estado.mensagens[id].at(-1)?.ts || 0 }))
    .filter((d) => d.ultimo || d.id === estado.canalAtual)
    .sort((a, b) => b.ultimo - a.ultimo);
  $('#secao-dm').hidden = !dms.length;
  $('#lista-dm').innerHTML = dms.map(({ id }) => {
    const p = perfil(outroDaDM(id));
    const n = estado.mencoesN[id] || 0;
    const ativo = estado.vista === 'chat' && id === estado.canalAtual;
    return `<li class="canal dm${ativo ? ' ativo' : ''}${n ? ' nao-lido' : ''}" data-texto="${id}">${htmlAvatar(p, 'mini')}
      <span class="nome">${esc(p.nome)}</span>${contador(n)}</li>`;
  }).join('');
  $('#lista-voz').innerHTML = estado.canais.voz.map((c) => {
    const ps = estado.voz[c.id] || [];
    const ativo = estado.vista === 'voz' && c.id === voz.canal;
    const nChat = voz.canal === c.id && !canalVisivel(c.id) ? estado.naoLidas[c.id] || 0 : 0;
    return `<li><div class="canal${ativo ? ' ativo' : ''}" data-voz="${c.id}">${icone('alto')}<span class="nome">${esc(c.nome)}</span>${nChat ? `<span class="contador cinza" title="Mensagens novas no chat da sala">${nChat > 99 ? '99+' : nChat}</span>` : ''}</div>
      <ul class="participantes-voz">${ps.map((u) => {
        const p = perfil(u.uid);
        const mutadoLocal = voz.mutados.has(u.uid) && u.uid !== estado.uid;
        return `<li class="participante${voz.falando.has(u.id) ? ' falando' : ''}" data-fala="${u.id}" data-uid="${u.uid}">
        ${htmlAvatar(p, 'mini')}<span class="nome">${esc(p.nome)}</span>
        ${u.tela ? '<span class="ao-vivo">AO VIVO</span>' : ''}${mutadoLocal ? `<span class="mutado-local" title="Silenciado por você">${icone('alto_off')}</span>` : ''}${u.surdo ? icone('fone_off') : u.mudo ? icone('mic_off') : ''}</li>`;
      }).join('')}</ul></li>`;
  }).join('');
  $('#painel-voz').hidden = !voz.canal;
  if (voz.canal) $('#pv-canal').textContent = `${estado.canais.voz.find((c) => c.id === voz.canal)?.nome || ''} / ${estado.servidor}`;
  atualizarBotoes();
}

function abrirCanal(id) {
  if (estado.canalAtual !== id || estado.vista !== 'chat') { cancelarResposta(); cancelarEdicao(); }
  if (estado.chatNaCall) alternarChatCall(false, true);
  estado.mensagens[id] ||= [];
  estado.canalAtual = id;
  localStorage.setItem('ultimoCanal', id);
  mostrarVista('chat');
  if (painel.tipo === 'fixadas' && painel.canal !== id) $('#btn-fixadas').click();
  if (matchMedia('(min-width: 701px)').matches) $('#in-msg').focus();
}
for (const lista of ['#lista-texto', '#lista-dm']) {
  $(lista).addEventListener('click', (e) => {
    const li = e.target.closest('[data-texto]');
    if (li) abrirCanal(li.dataset.texto);
  });
  $(lista).addEventListener('contextmenu', (e) => {
    const li = e.target.closest('[data-texto]');
    if (li) { e.preventDefault(); menuCanal(li.dataset.texto, e.clientX, e.clientY); }
  });
}
$('#lista-voz').addEventListener('click', (e) => {
  const li = e.target.closest('[data-voz]');
  if (li) entrarVoz(li.dataset.voz);
});
$('#pv-canal').addEventListener('click', () => mostrarVista('voz'));
$('#btn-menu').addEventListener('click', () => $('#lateral').classList.toggle('aberta'));
$('#sombra').addEventListener('click', () => $('#lateral').classList.remove('aberta'));

function statusDe(uid) {
  if (uid === estado.uid && estado.meuStatus === 'invisivel') return 'invisivel';
  return estado.presenca.get(uid) || null;
}
const NOMES_STATUS = { online: 'Online', ausente: 'Ausente', ocupado: 'Não perturbe', invisivel: 'Invisível' };
function renderMembros() {
  const emVoz = new Set(Object.values(estado.voz).flat().map((u) => u.uid));
  const todos = Object.values(estado.perfis).filter((p) => !p.banida).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const on = todos.filter((p) => estado.presenca.has(p.id) || (p.id === estado.uid && estado.meuStatus === 'invisivel'));
  const off = todos.filter((p) => !on.includes(p));
  const item = (p, online) => `<div class="membro${online ? ' st-' + statusDe(p.id) : ' offline'}" data-uid="${p.id}" title="@${esc(p.usuario)}${online ? ' · ' + NOMES_STATUS[statusDe(p.id)] : ''}">${htmlAvatar(p, 'pequeno')}
    <span class="textos"><span class="nome">${esc(p.nome)}${p.admin ? '<span class="coroa" title="Administrador(a)">👑</span>' : ''}${p.id === estado.uid ? ' <small>(você)</small>' : ''}</span>
    ${online && estado.jogos.get(p.id) ? `<span class="status-txt jogando">🎮 Jogando <b>${esc(estado.jogos.get(p.id))}</b></span>` : p.statusTexto && online ? `<span class="status-txt">${esc(p.statusTexto)}</span>` : ''}</span>${emVoz.has(p.id) ? icone('alto') : ''}</div>`;
  $('#membros').innerHTML = `<div class="secao">Online — ${on.length}</div>${on.map((p) => item(p, true)).join('')}` +
    (off.length ? `<div class="secao">Offline — ${off.length}</div>${off.map((p) => item(p, false)).join('')}` : '');
}

function renderUsuario() {
  if (!estado.uid) return;
  const p = eu();
  $('#meu-avatar').innerHTML = htmlAvatar(p, 'pequeno');
  $('#meu-avatar').dataset.fala = estado.cid;
  $('#meu-avatar').className = 'pu-av st-' + (statusDe(estado.uid) || estado.meuStatus);
  $('#meu-nome').textContent = p.nome;
  const st = statusDe(estado.uid) || estado.meuStatus;
  $('#meu-usuario').textContent = p.statusTexto || (st && st !== 'online' ? NOMES_STATUS[st] : '@' + p.usuario);
  atualizarBotoes();
}

function atualizarBotoes() {
  const mudoEfetivo = voz.mudo || voz.surdo;
  for (const b of [$('#btn-mudo'), $('#btn-mudo-call')]) {
    b.innerHTML = icone(mudoEfetivo ? 'mic_off' : 'mic');
    b.classList.toggle('desligado', mudoEfetivo);
    b.title = mudoEfetivo ? 'Ativar microfone' : 'Silenciar microfone';
  }
  const bs = $('#btn-surdo');
  bs.innerHTML = icone(voz.surdo ? 'fone_off' : 'fone');
  bs.classList.toggle('desligado', voz.surdo);
  bs.title = voz.surdo ? 'Voltar a ouvir' : 'Ensurdecer';
  $('#btn-chat-call').classList.toggle('ativo', estado.chatNaCall);
  const nChat = voz.canal && !estado.chatNaCall ? estado.naoLidas[voz.canal] || 0 : 0;
  if (nChat) $('#btn-chat-call').dataset.badge = nChat > 99 ? '99+' : nChat; else delete $('#btn-chat-call').dataset.badge;
  $('#btn-assistir').classList.toggle('ativo', !!estado.assistir);
  document.body.classList.toggle('em-call', !!voz.canal);
  atualizarDicaPTT();
  const podeTela = !!navigator.mediaDevices?.getDisplayMedia;
  for (const b of [$('#btn-tela'), $('#btn-tela-lat')]) {
    b.hidden = !podeTela;
    b.classList.toggle('ativo', !!voz.tela && b.id === 'btn-tela');
    b.classList.toggle('ligado', !!voz.tela && b.id === 'btn-tela-lat');
    b.title = voz.tela ? 'Parar de compartilhar' : 'Compartilhar tela';
  }
}

function atualizarTitulo() {
  document.title = (naoLidasTitulo ? `(${naoLidasTitulo}) ` : '') + estado.servidor;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { naoLidasTitulo = 0; atualizarTitulo(); }
});

function aviso(texto, ms = 5000) {
  const el = $('#aviso');
  // com a janela de configurações aberta, o aviso precisa ficar dentro dela pra aparecer por cima
  const pai = document.querySelector('dialog[open]') || document.body;
  if (el.parentElement !== pai) pai.appendChild(el);
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => { el.hidden = true; }, ms);
}

// ------------------------------------------------------------------ chat
const fmtHora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fmtDia = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
function rotuloData(ts) {
  const d = new Date(ts);
  const mesmoDia = (a, b) => a.toDateString() === b.toDateString();
  if (mesmoDia(d, new Date())) return `Hoje às ${fmtHora.format(d)}`;
  if (mesmoDia(d, new Date(Date.now() - 864e5))) return `Ontem às ${fmtHora.format(d)}`;
  return `${d.toLocaleDateString('pt-BR')} ${fmtHora.format(d)}`;
}

// formatação estilo Discord: **negrito**, *itálico*, ~~riscado~~, ||spoiler||, `código`, ```bloco```, links e @menções
function formatar(texto) {
  const guardados = [];
  const guardar = (h) => `\u0000${guardados.push(h) - 1}\u0000`;
  let h = esc(texto).replace(/\u0000/g, '');
  h = h.replace(/```(?:[a-z0-9+#-]{1,15}\n)?([\s\S]*?)```/gi, (_, c) => guardar(`<pre class="bloco"><code>${c.replace(/^\n|\n$/g, '')}</code></pre>`));
  h = h.replace(/`([^`\n]+)`/g, (_, c) => guardar(`<code>${c}</code>`));
  h = h.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"'*]/g, (u) => guardar(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`));
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?])/g, '$1<i>$2</i>');
  h = h.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
  h = h.replace(/\|\|([^|\n]+)\|\|/g, '<span class="spoiler" title="Clique pra revelar">$1</span>');
  h = h.replace(/(^|[^\w@&#;])@([a-z0-9_.]{2,20})/gi, (t, antes, u) => {
    const nome = u.toLowerCase().replace(/\.+$/, '');
    const resto = u.slice(nome.length);
    if (['todos', 'everyone', 'here', 'aqui'].includes(nome)) return `${antes}<span class="mencao">@${nome}</span>${resto}`;
    const p = Object.values(estado.perfis).find((x) => x.usuario === nome);
    return p ? `${antes}<span class="mencao${p.id === estado.uid ? ' eu' : ''}" data-uid="${p.id}">@${esc(p.nome)}</span>${resto}` : t;
  });
  return h.replace(/\u0000(\d+)\u0000/g, (_, i) => guardados[i]);
}

const BOT = { id: null, nome: 'Resencord', cor: '#5865f2', avatar: null, bot: true };
const autorDe = (m) => (m.bot ? BOT : (m.uid && estado.perfis[m.uid]) || { id: m.uid, nome: m.autor || 'Alguém', cor: m.cor, avatar: null });
const avatarDe = (m, classe = '') => (m.bot ? `<div class="avatar bot ${classe}"><img src="/icones/logo.png" alt=""></div>` : htmlAvatar(autorDe(m), classe));
const podeApagar = (m) => (m.uid ? m.uid === estado.uid || (!!eu().admin && !ehDM(m.canal)) : !!m.bot && (!!eu().admin || ehDM(m.canal)));
const meMenciona = (m) => m.uid !== estado.uid && (!!m.todos || (m.mencoes || []).includes(estado.uid) || (!!m.resposta && m.resposta.uid === estado.uid));
function resumoMsg(m) {
  if (m.texto) return m.texto;
  if (m.enquete) return '📊 Enquete: ' + m.enquete.pergunta;
  if (m.evento) return '📅 ' + m.evento.texto;
  if (m.arquivo) return { voz: '🎤 Mensagem de voz', video: '🎬 Vídeo', audio: '🎵 Áudio', imagem: '📷 Imagem' }[m.arquivo.tipo] || '📎 ' + m.arquivo.nome;
  return '📷 Imagem';
}

function htmlAcoes(m) {
  let h = '<div class="acoes-msg">';
  if (!m.bot) h += `<button type="button" data-reagir="${esc(m.id)}" title="Reagir">${icone('emoji')}</button>`;
  h += `<button type="button" class="resp" data-responder="${esc(m.id)}" title="Responder">${icone('responder')}</button>`;
  if (m.uid && m.uid === estado.uid) h += `<button type="button" data-editar="${esc(m.id)}" title="Editar">${icone('editar')}</button>`;
  h += `<button type="button" data-fixar="${esc(m.id)}" title="${m.fixada ? 'Desafixar' : 'Fixar'}">${icone('fixar')}</button>`;
  if (podeApagar(m)) h += `<button type="button" class="perigo" data-apagar="${esc(m.id)}" title="Apagar mensagem">${icone('lixo')}</button>`;
  return h + '</div>';
}

function htmlCorpo(m) {
  let h = '';
  if (m.texto) h += `<div class="texto">${formatar(m.texto)}${m.editado ? `<span class="editado" title="Editada ${esc(rotuloData(m.editado))}"> (editado)</span>` : ''}</div>`;
  if (m.imagem && RE_UPLOAD.test(m.imagem)) h += `<a href="${m.imagem}" class="link-img" target="_blank" rel="noopener"><img class="img-msg" src="${m.imagem}" loading="lazy" alt="imagem enviada"></a>`;
  if (m.arquivo) h += htmlArquivo(m.arquivo);
  if (m.enquete) h += htmlEnquete(m);
  if (m.evento) h += htmlEvento(m);
  if (m.previa) h += htmlPrevia(m.previa);
  if (m.reacoes && Object.keys(m.reacoes).length) h += htmlReacoes(m);
  return h;
}

function htmlMensagem(m, anterior, semSeparador) {
  const novoDia = !anterior || new Date(anterior.ts).toDateString() !== new Date(m.ts).toDateString();
  const mesmoAutor = anterior && !m.bot && !anterior.bot && (m.uid ? anterior.uid === m.uid : anterior.autor === m.autor);
  const agrupada = !m.resposta && !m.evento && !m.enquete && !novoDia && mesmoAutor && m.ts - anterior.ts < 7 * 60 * 1000;
  const corpo = htmlCorpo(m);
  const sep = novoDia && !semSeparador ? `<div class="separador-dia">${fmtDia.format(new Date(m.ts))}</div>` : '';
  const classes = `msg${agrupada ? ' agrupada' : ''}${meMenciona(m) ? ' me-citou' : ''}${m.fixada ? ' fixada' : ''}${m.bot ? ' do-bot' : ''}`;
  const pino = m.fixada ? `<span class="pino" title="Fixada">${icone('fixar')}</span>` : '';
  if (agrupada) return `${sep}<div class="${classes}" data-id="${esc(m.id)}"><span class="hora-lateral">${fmtHora.format(new Date(m.ts))}</span><div class="conteudo">${corpo}</div>${pino}${htmlAcoes(m)}</div>`;
  const p = autorDe(m);
  let resp = '';
  if (m.resposta) {
    const pr = autorDe({ uid: m.resposta.uid, autor: m.resposta.autor, bot: !m.resposta.uid && m.resposta.autor === 'Resencord' });
    resp = `<div class="msg-resposta" data-ir="${esc(m.resposta.id)}">${icone('responder')}${htmlAvatar(pr, 'mini')}<b style="color:${corSegura(pr.cor)}">${esc(pr.nome)}</b>
      <span class="trecho">${m.resposta.texto ? esc(m.resposta.texto) : m.resposta.imagem ? '📎 Anexo' : '…'}</span></div>`;
  }
  return `${sep}<div class="${classes}" data-id="${esc(m.id)}">${avatarDe(m)}<div class="conteudo">${resp}
    <div class="cab"><span class="autor" data-uid="${esc(m.uid || '')}" style="color:${corSegura(p.cor)}">${esc(p.nome)}</span>${m.bot ? '<span class="selo-bot">BOT</span>' : ''}<span class="hora">${rotuloData(m.ts)}</span>${pino}</div>${corpo}</div>${htmlAcoes(m)}</div>`;
}

function boasVindas(id) {
  const info = infoCanal(id);
  if (info.tipo === 'dm') {
    const p = perfil(outroDaDM(id));
    return `<div class="boas-vindas">${htmlAvatar(p, 'grande')}<h2>${esc(p.nome)}</h2><p>Este é o começo da sua conversa particular com <b>@${esc(p.usuario)}</b>. Só vocês dois veem estas mensagens.</p></div>`;
  }
  if (info.tipo === 'voz') return `<div class="boas-vindas"><div class="grande">${icone('chat')}</div><h2>Chat de ${esc(info.nome)}</h2><p>Mensagens pra quem está na call. Ficam salvas como um canal normal.</p></div>`;
  return `<div class="boas-vindas"><div class="grande">#</div><h2>Bem-vindo(a) a #${esc(info.nome)}!</h2><p>Este é o começo do canal #${esc(info.nome)}.</p></div>`;
}

function renderMensagens(manterRolagem) {
  const canal = estado.canalAtual;
  const lista = estado.mensagens[canal] || [];
  let h = estado.temMais[canal] ? '<div class="carregar-mais" id="carregar-mais">Carregando mensagens antigas…</div>' : boasVindas(canal);
  lista.forEach((m, i) => { h += htmlMensagem(m, lista[i - 1]); });
  const box = $('#mensagens');
  const topo = box.scrollTop;
  const pertoDoFim = box.scrollHeight - box.scrollTop - box.clientHeight < 150;
  box.innerHTML = h;
  if (manterRolagem && !pertoDoFim) box.scrollTop = topo;
  else rolarFim();
  if (estado.editando) reabrirEdicao();
}

function anexarMensagem(m) {
  const lista = estado.mensagens[m.canal];
  const box = $('#mensagens');
  const perto = box.scrollHeight - box.scrollTop - box.clientHeight < 150;
  box.insertAdjacentHTML('beforeend', htmlMensagem(m, lista[lista.length - 2]));
  if (perto || m.uid === estado.uid) rolarFim();
}

// troca só uma mensagem na tela (depois de editar, reagir, votar…)
function atualizarMensagem(canal, id) {
  if (!canalVisivel(canal)) return;
  const arr = estado.mensagens[canal] || [];
  const i = arr.findIndex((x) => x.id === id);
  const el = $('#mensagens').querySelector(`.msg[data-id="${CSS.escape(id)}"]`);
  if (i < 0 || !el) return;
  const box = $('#mensagens');
  const noFim = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  el.outerHTML = htmlMensagem(arr[i], arr[i - 1], true);
  if (estado.editando === id) reabrirEdicao();
  if (noFim) box.scrollTop = box.scrollHeight;
}

function rolarFim() {
  const box = $('#mensagens');
  box.scrollTop = box.scrollHeight;
  box.querySelectorAll('img.img-msg:not([data-ok]), .previa img:not([data-ok]), video:not([data-ok])').forEach((img) => {
    img.dataset.ok = 1;
    img.addEventListener(img.tagName === 'VIDEO' ? 'loadedmetadata' : 'load', () => {
      if (box.scrollHeight - box.scrollTop - box.clientHeight < (img.offsetHeight || 300) + 200) box.scrollTop = box.scrollHeight;
    }, { once: true });
  });
}

const msgPorId = (id) => (estado.mensagens[estado.canalAtual] || []).find((x) => x.id === id);
function apagarMensagem(id, semPerguntar) {
  if (semPerguntar || confirm('Apagar esta mensagem?')) enviar({ t: 'apagar', canal: estado.canalAtual, id });
}
function responderA(m) {
  if (!m) return;
  cancelarEdicao();
  estado.respondendo = m;
  $('#resp-nome').textContent = autorDe(m).nome;
  $('#barra-resposta').hidden = false;
  inMsg.focus();
}
function cancelarResposta() {
  estado.respondendo = null;
  $('#barra-resposta').hidden = true;
}
$('#resp-cancelar').addEventListener('click', cancelarResposta);
function irParaMensagem(id) {
  const el = $('#mensagens').querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!el) return aviso('Essa mensagem foi apagada ou é antiga demais.');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('destaque');
  void el.offsetWidth;
  el.classList.add('destaque');
}
$('#mensagens').addEventListener('click', (e) => {
  const alvo = (sel) => e.target.closest(sel);
  let b;
  if ((b = alvo('[data-apagar]'))) return apagarMensagem(b.dataset.apagar, e.shiftKey);
  if ((b = alvo('[data-responder]'))) return responderA(msgPorId(b.dataset.responder));
  if ((b = alvo('[data-reagir]'))) { const r = b.getBoundingClientRect(); return escolherEmoji(r.left, r.bottom + 4, (em) => reagir(b.dataset.reagir, em)); }
  if ((b = alvo('[data-reacao]'))) return reagir(b.closest('.msg').dataset.id, b.dataset.reacao);
  if ((b = alvo('[data-editar]'))) return iniciarEdicao(msgPorId(b.dataset.editar));
  if ((b = alvo('[data-fixar]'))) return alternarFixada(msgPorId(b.dataset.fixar));
  if ((b = alvo('[data-votar]'))) return enviar({ t: 'votar', canal: estado.canalAtual, id: b.closest('.msg').dataset.id, opcao: Number(b.dataset.votar) });
  if ((b = alvo('[data-encerrar]'))) { if (confirm('Encerrar a enquete? Ninguém mais vai poder votar.')) enviar({ t: 'encerrar-enquete', canal: estado.canalAtual, id: b.closest('.msg').dataset.id }); return; }
  if ((b = alvo('[data-evento-ir]'))) return enviar({ t: 'evento-ir', canal: estado.canalAtual, id: b.closest('.msg').dataset.id });
  if ((b = alvo('[data-yt-play]'))) return tocarYoutubeNoChat(b);
  if ((b = alvo('[data-assistir]'))) return assistirJunto(b.dataset.assistir);
  if ((b = alvo('.voz-msg'))) return clicarPlayerVoz(b, e);
  if ((b = alvo('.spoiler'))) return b.classList.add('revelado');
  if ((b = alvo('[data-ir]'))) return irPara(estado.canalAtual, b.dataset.ir);
  const img = alvo('a.link-img');
  if (img && !e.ctrlKey && !e.metaKey) { e.preventDefault(); abrirVisor(img.href); return; }
  const autor = alvo('.autor[data-uid], .msg > .avatar, .mencao[data-uid]');
  if (autor) {
    const uid = autor.dataset.uid || msgPorId(autor.closest('.msg').dataset.id)?.uid;
    if (uid && estado.perfis[uid]) menuUsuario(uid, e.clientX, e.clientY);
  }
});
$('#mensagens').addEventListener('contextmenu', (e) => {
  const el = e.target.closest('.msg[data-id]');
  if (!el || e.target.closest('a[href]:not(.link-img), textarea, video, audio')) return;
  const m = msgPorId(el.dataset.id);
  if (!m) return;
  e.preventDefault();
  const rapidos = REACOES_RAPIDAS.map((em) => `<button type="button" class="em" data-em="${em}">${em}</button>`).join('');
  let h = m.bot ? '' : `<div class="reacoes-rapidas">${rapidos}<button type="button" class="em mais" data-a="emoji" title="Mais emojis">${icone('emoji')}</button></div><div class="sep"></div>`;
  h += `<button type="button" class="item" data-a="responder">${icone('responder')} Responder</button>`;
  if (m.uid === estado.uid) h += `<button type="button" class="item" data-a="editar">${icone('editar')} Editar</button>`;
  h += `<button type="button" class="item" data-a="fixar">${icone('fixar')} ${m.fixada ? 'Desafixar' : 'Fixar mensagem'}</button>`;
  if (m.texto) h += `<button type="button" class="item" data-a="copiar">Copiar texto</button>`;
  if (m.imagem) h += `<button type="button" class="item" data-a="imagem">Abrir imagem</button>`;
  if (m.arquivo) h += `<a class="item" href="${esc(m.arquivo.url)}" download="${esc(m.arquivo.nome)}" data-a="baixar">${icone('baixar')} Baixar arquivo</a>`;
  if (m.uid && m.uid !== estado.uid && estado.perfis[m.uid]) h += `<button type="button" class="item" data-a="dm">Mandar mensagem direta</button>`;
  if (podeApagar(m)) h += `<div class="sep"></div><button type="button" class="item perigo" data-a="apagar">${icone('lixo')} Apagar mensagem</button>`;
  abrirMenu(e.clientX, e.clientY, h, (menu) => {
    menu.addEventListener('click', (ev) => {
      const em = ev.target.closest('[data-em]')?.dataset.em;
      if (em) { fecharMenu(); return reagir(m.id, em); }
      const a2 = ev.target.closest('[data-a]')?.dataset.a;
      if (!a2) return;
      fecharMenu();
      if (a2 === 'emoji') escolherEmoji(e.clientX, e.clientY, (x) => reagir(m.id, x));
      if (a2 === 'responder') responderA(m);
      if (a2 === 'editar') iniciarEdicao(m);
      if (a2 === 'fixar') alternarFixada(m);
      if (a2 === 'copiar') navigator.clipboard?.writeText(m.texto).then(() => aviso('Texto copiado.'));
      if (a2 === 'imagem') abrirVisor(m.imagem);
      if (a2 === 'dm') abrirDM(m.uid);
      if (a2 === 'apagar') apagarMensagem(m.id);
    });
  });
});
// carrega mensagens antigas ao chegar no topo
$('#mensagens').addEventListener('scroll', () => {
  const box = $('#mensagens');
  if (box.scrollTop < 300 && estado.temMais[estado.canalAtual]) carregarAntigas(estado.canalAtual);
}, { passive: true });

function renderDigitando() {
  const mapa = estado.digitando[estado.canalAtual];
  const agora = Date.now();
  const nomes = mapa ? [...mapa].filter(([, ate]) => ate > agora).map(([uid]) => `<b>${esc(perfil(uid).nome)}</b>`) : [];
  $('#digitando').innerHTML = !nomes.length ? '' : nomes.length === 1 ? `${nomes[0]} está digitando…`
    : nomes.length <= 3 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)} estão digitando…` : 'Várias pessoas estão digitando…';
}
setInterval(renderDigitando, 1000);

const inMsg = $('#in-msg');
function ajustarAltura() { inMsg.style.height = 'auto'; inMsg.style.height = inMsg.scrollHeight + 'px'; }
let ultimoDigitando = 0;
inMsg.addEventListener('input', () => {
  ajustarAltura();
  atualizarSugestoes();
  if (inMsg.value && !inMsg.value.startsWith('/') && Date.now() - ultimoDigitando > 2500) {
    ultimoDigitando = Date.now();
    enviar({ t: 'digitando', canal: estado.canalAtual });
  }
});
inMsg.addEventListener('keydown', (e) => {
  if (teclaSugestoes(e)) return;
  if (e.key === 'Escape' && estado.respondendo) { cancelarResposta(); return; }
  // seta pra cima com a caixa vazia edita a última mensagem sua
  if (e.key === 'ArrowUp' && !inMsg.value) {
    const minha = [...(estado.mensagens[estado.canalAtual] || [])].reverse().find((m) => m.uid === estado.uid);
    if (minha) { e.preventDefault(); iniciarEdicao(minha); }
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    enviarTexto();
  }
});
inMsg.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inMsg) fecharSugestoes(); }, 150));
$('#form-msg').addEventListener('submit', (e) => { e.preventDefault(); enviarTexto(); });
function enviarTexto() {
  const texto = inMsg.value.trim();
  if (!texto) return;
  if (!ws || ws.readyState !== 1) return aviso('Sem conexão com o servidor. Tentando reconectar…');
  if (texto.startsWith('/') && tratarComando(texto)) return;
  enviar({ t: 'msg', canal: estado.canalAtual, texto, resposta: estado.respondendo?.id });
  if (cfg.somEnviar) som('enviada');
  limparCompositor();
}
function limparCompositor() {
  inMsg.value = '';
  ultimoDigitando = 0;
  ajustarAltura();
  cancelarResposta();
  fecharSugestoes();
}

// arquivos: botão +, colar e arrastar
$('#btn-anexo').addEventListener('click', (e) => {
  e.stopPropagation();
  const r = $('#btn-anexo').getBoundingClientRect();
  const h = `<button type="button" class="item" data-a="arquivo">${icone('arquivo')} Enviar arquivo</button>
    <button type="button" class="item" data-a="enquete">${icone('enquete')} Criar enquete</button>
    <button type="button" class="item" data-a="evento">${icone('evento')} Marcar evento / lembrete</button>`;
  abrirMenu(r.left, r.top, h, (menu) => menu.addEventListener('click', (ev) => {
    const a2 = ev.target.closest('[data-a]')?.dataset.a;
    if (!a2) return;
    fecharMenu();
    if (a2 === 'arquivo') $('#in-arquivo').click();
    if (a2 === 'enquete') abrirCriarEnquete();
    if (a2 === 'evento') abrirCriarEvento();
  }), true);
});
$('#in-arquivo').addEventListener('change', (e) => {
  const fs = [...e.target.files];
  e.target.value = '';
  if (fs.length) enviarArquivos(fs);
});
inMsg.addEventListener('paste', (e) => {
  const arquivos = [...(e.clipboardData?.items || [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter(Boolean);
  if (arquivos.length) { e.preventDefault(); enviarArquivos(arquivos); }
});
const vistaChat = $('#vista-chat');
let contArrasto = 0;
vistaChat.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { contArrasto++; $('#soltar').hidden = false; } });
vistaChat.addEventListener('dragleave', () => { if (--contArrasto <= 0) { contArrasto = 0; $('#soltar').hidden = true; } });
vistaChat.addEventListener('dragover', (e) => e.preventDefault());
vistaChat.addEventListener('drop', (e) => {
  e.preventDefault();
  contArrasto = 0;
  $('#soltar').hidden = true;
  const arquivos = [...e.dataTransfer.files];
  if (arquivos.length) enviarArquivos(arquivos);
});

async function subirImagem(arquivo) {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(arquivo.type)) throw new Error('só dá pra enviar PNG, JPG, GIF ou WEBP');
  if (arquivo.size > 10 * 1024 * 1024) throw new Error('imagem grande demais (máximo 10 MB)');
  return (await subirArquivo(arquivo, arquivo.name || 'imagem')).url;
}

// ------------------------------------------------------------------ dispositivos de áudio
// o áudio dos outros toca pelo WebAudio (permite volume acima de 100% e silenciar por pessoa)
const SUPORTA_SAIDA = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
function contexto() {
  if (!voz.ctx) {
    voz.ctx = new (window.AudioContext || window.webkitAudioContext)();
    voz.mestre = voz.ctx.createGain();
    voz.mestre.connect(voz.ctx.destination);
    if (cfg.saida && voz.ctx.setSinkId) voz.ctx.setSinkId(cfg.saida).catch(() => {});
  }
  if (voz.ctx.state === 'suspended') voz.ctx.resume().catch(() => {});
  return voz.ctx;
}
function aplicarSaida() {
  if (voz.ctx?.setSinkId) voz.ctx.setSinkId(cfg.saida || '').catch(() => voz.ctx.setSinkId('').catch(() => {}));
}

async function preencherDispositivos() {
  let devs = [];
  try { devs = await navigator.mediaDevices.enumerateDevices(); } catch { /* sem suporte */ }
  const util = (d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications';
  const entradas = devs.filter((d) => d.kind === 'audioinput' && util(d));
  const saidas = devs.filter((d) => d.kind === 'audiooutput' && util(d));
  const opcoes = (lista, nome, atual) => '<option value="">Padrão do sistema</option>' +
    lista.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `${nome} ${i + 1}`)}</option>`).join('') +
    (atual && !lista.some((d) => d.deviceId === atual) ? `<option value="${esc(atual)}">(dispositivo desconectado)</option>` : '');
  $('#sel-mic').innerHTML = opcoes(entradas, 'Microfone', cfg.mic);
  $('#sel-mic').value = cfg.mic;
  $('#sel-saida').innerHTML = opcoes(saidas, 'Saída', cfg.saida);
  $('#sel-saida').value = cfg.saida;
  $('#lbl-saida').hidden = !SUPORTA_SAIDA;
  $('#btn-nomes-disp').hidden = !devs.some((d) => d.kind.startsWith('audio') && !d.label);
}
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if ($('#dlg-config').open) preencherDispositivos();
  aplicarSaida();
});

// teste do microfone: medidor de nível com a marca do corte do filtro de ruído
let testeMic = null;
const pctDb = (db) => Math.max(0, Math.min(100, ((db + 80) / 80) * 100));
function desenharMedidor(d) {
  $('#medidor-nivel').style.width = pctDb(d.nivel) + '%';
  $('#medidor-nivel').classList.toggle('aberto', !!d.aberto);
  $('#medidor-limiar').hidden = !d.ativo;
  $('#medidor-limiar').style.left = pctDb(d.limiar) + '%';
  $('#txt-medidor').textContent = !d.ativo ? '' : d.aberto ? 'Passando (os outros ouvem)' : 'Cortado (os outros não ouvem)';
}
async function iniciarTesteMic() {
  pararTesteMic();
  let stream = null;
  let proprio = false;
  if (voz.canal && voz.mic?.extra) stream = voz.mic;
  else {
    try { stream = await pegarMic(); proprio = true; } catch (e) { return aviso('Não consegui acessar o microfone (' + e.name + ').'); }
  }
  if (!stream.extra) { if (proprio) pararMic(stream); return aviso('Seu navegador não suporta o medidor.'); }
  testeMic = { stream, proprio };
  stream.extra.onNivel = desenharMedidor;
  // "ouvir meu microfone": toca o som já filtrado no fone, pra comparar a supressão
  if ($('#chk-ouvir-mic')?.checked) {
    try {
      const ctx = contexto();
      const g = ctx.createGain();
      g.gain.value = 1;
      testeMic.retorno = ctx.createMediaStreamSource(stream);
      testeMic.retorno.connect(g).connect(ctx.destination);
      testeMic.ganhoRetorno = g;
    } catch { /* sem retorno */ }
  }
  $('#btn-testar-mic').textContent = 'Parar teste';
}
function pararTesteMic() {
  if (!testeMic) return;
  testeMic.stream.extra.onNivel = null;
  try { testeMic.retorno?.disconnect(); testeMic.ganhoRetorno?.disconnect(); } catch { /* ok */ }
  if (testeMic.proprio) pararMic(testeMic.stream);
  testeMic = null;
  $('#medidor-nivel').style.width = '0';
  $('#medidor-limiar').hidden = true;
  $('#txt-medidor').textContent = '';
  $('#btn-testar-mic').textContent = 'Testar microfone';
}
function textoPortao() {
  if (cfg.portaoAuto) return 'Automático';
  if (!cfg.portao) return 'Desligado';
  const nivel = cfg.portao < 35 ? 'Leve' : cfg.portao < 70 ? 'Médio' : 'Forte';
  return `${nivel} (corta abaixo de ${Math.round(parametrosPortao().limiar)} dB)`;
}
function textoForcaIA() {
  if (!cfg.forcaIA) return 'não cortar (só limpa a voz)';
  return cfg.forcaIA < 35 ? `leve (${cfg.forcaIA})` : cfg.forcaIA < 75 ? `médio (${cfg.forcaIA})` : `forte (${cfg.forcaIA})`;
}
function renderModoRuido() {
  const m = cfg.modoRuido;
  $('#sel-modo-ruido').value = m;
  $('#bloco-ia').hidden = m !== 'ia';
  $('#bloco-classico').hidden = m !== 'classico';
  $('#rng-forca-ia').value = cfg.forcaIA;
  $('#txt-forca-ia').textContent = textoForcaIA();
  const st = $('#txt-ia-status');
  st.hidden = m !== 'ia';
  st.className = 'dica ia-status ' + (ia.estado === 'ok' ? 'ok' : ia.estado === 'erro' ? 'erro' : '');
  st.textContent = ia.estado === 'ok' ? `✓ IA ligada${ia.ms ? ` (usa ${Math.max(1, Math.round(ia.ms * 10))}% de um núcleo do processador)` : ''}`
    : ia.estado === 'erro' ? `A IA não funcionou neste aparelho (${ia.erro || 'erro'}). Usando o supressor clássico no lugar.`
      : ia.estado === 'carregando' ? 'Carregando a IA…' : 'A IA liga quando você entra numa call ou testa o microfone.';
}
function salvarModoRuido() {
  localStorage.setItem('modoRuido', cfg.modoRuido);
  localStorage.setItem('forcaIA', String(cfg.forcaIA));
  renderModoRuido();
  aplicarPortao(voz.mic);
  if (testeMic) aplicarPortao(testeMic.stream);
}
function textoSupressao() {
  if (!cfg.supressao) return 'desligada';
  return cfg.supressao < 35 ? `leve (${cfg.supressao})` : cfg.supressao < 75 ? `média (${cfg.supressao})` : `forte (${cfg.supressao})`;
}
function salvarSupressao() {
  localStorage.setItem('supressao', String(cfg.supressao));
  $('#txt-supressao').textContent = textoSupressao();
  aplicarPortao(voz.mic);
  if (testeMic) aplicarPortao(testeMic.stream);
}
function salvarPortao() {
  localStorage.setItem('portao', String(cfg.portao));
  localStorage.setItem('portaoAuto', cfg.portaoAuto ? '1' : '0');
  localStorage.setItem('antiClique', cfg.antiClique ? '1' : '0');
  $('#txt-portao').textContent = textoPortao();
  $('#rng-portao').disabled = cfg.portaoAuto;
  aplicarPortao(voz.mic);
  if (testeMic) aplicarPortao(testeMic.stream);
}

// toca três notas no dispositivo de saída escolhido
async function testarSom() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (cfg.saida && ctx.setSinkId) { try { await ctx.setSinkId(cfg.saida); } catch { /* usa o padrão */ } }
  [523, 659, 784].forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    const t0 = ctx.currentTime + 0.05 + i * 0.18;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + 0.32);
  });
  setTimeout(() => ctx.close().catch(() => {}), 1200);
}

// ------------------------------------------------------------------ sons (efeitos do app)
// Cada efeito é sintetizado uma vez (OfflineAudioContext) e fica guardado. Timbre de sino (vários
// harmônicos que somem em tempos diferentes) + um pouco de reverberação, parecido com os do Discord.
const SR_SFX = 48000;
const sfxCache = new Map();
function nota(ctx, saida, t, freq, dur, { vol = 0.25, tipo = 'sine', parciais = [[1, 1], [2, 0.35], [3, 0.12], [4.2, 0.06]], ataque = 0.004, ate = null } = {}) {
  for (const [mult, amp] of parciais) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(freq * mult, t);
    if (ate) o.frequency.exponentialRampToValueAtTime(ate * mult, t + dur * 0.6);
    const d = dur / Math.sqrt(mult); // harmônicos agudos somem antes
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * amp, t + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(saida);
    o.start(t);
    o.stop(t + d + 0.02);
  }
}
function varrida(ctx, saida, t, de, para, dur, vol) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(de, t);
  o.frequency.exponentialRampToValueAtTime(para, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(saida);
  o.start(t);
  o.stop(t + dur + 0.02);
}
function sopro(ctx, saida, t, dur, de, para, vol) {
  const n = Math.round(SR_SFX * dur);
  const b = ctx.createBuffer(1, n, SR_SFX);
  const d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = b;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.4;
  f.frequency.setValueAtTime(de, t);
  f.frequency.exponentialRampToValueAtTime(para, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(saida);
  src.start(t);
}
// receitas: cada uma desenha o efeito numa linha do tempo
const RECEITAS_SFX = {
  entrar: { dur: 0.9, f: (c, o) => { nota(c, o, 0, 587.33, 0.5, { vol: 0.22 }); nota(c, o, 0.085, 880, 0.6, { vol: 0.22 }); nota(c, o, 0.17, 1174.66, 0.7, { vol: 0.13 }); } },
  sair: { dur: 0.9, f: (c, o) => { nota(c, o, 0, 880, 0.45, { vol: 0.2 }); nota(c, o, 0.09, 587.33, 0.5, { vol: 0.2 }); nota(c, o, 0.18, 440, 0.6, { vol: 0.14 }); } },
  outro_entrou: { dur: 0.7, f: (c, o) => { nota(c, o, 0, 698.46, 0.35, { vol: 0.13 }); nota(c, o, 0.08, 1046.5, 0.45, { vol: 0.13 }); } },
  outro_saiu: { dur: 0.7, f: (c, o) => { nota(c, o, 0, 1046.5, 0.35, { vol: 0.12 }); nota(c, o, 0.08, 698.46, 0.45, { vol: 0.12 }); } },
  msg: { dur: 0.8, f: (c, o) => { nota(c, o, 0, 1318.5, 0.32, { vol: 0.16, parciais: [[1, 1], [2.76, 0.3], [5.4, 0.1]] }); nota(c, o, 0.075, 1760, 0.5, { vol: 0.15, parciais: [[1, 1], [2.76, 0.28], [5.4, 0.08]] }); } },
  mencao: { dur: 1.0, f: (c, o) => { [1046.5, 1318.5, 1568, 2093].forEach((fq, i) => nota(c, o, i * 0.07, fq, 0.55, { vol: i === 3 ? 0.1 : 0.16, parciais: [[1, 1], [2.76, 0.3], [5.4, 0.1]] })); } },
  dm: { dur: 0.9, f: (c, o) => { nota(c, o, 0, 987.77, 0.35, { vol: 0.16, parciais: [[1, 1], [2.76, 0.3]] }); nota(c, o, 0.1, 1479.98, 0.6, { vol: 0.16, parciais: [[1, 1], [2.76, 0.3]] }); } },
  enviada: { dur: 0.25, f: (c, o) => { sopro(c, o, 0, 0.11, 1800, 5200, 0.05); nota(c, o, 0.01, 1567.98, 0.12, { vol: 0.05, parciais: [[1, 1]] }); } },
  tela_on: { dur: 1.0, f: (c, o) => { varrida(c, o, 0, 330, 990, 0.28, 0.08); sopro(c, o, 0, 0.3, 600, 4000, 0.04); nota(c, o, 0.24, 783.99, 0.5, { vol: 0.17 }); nota(c, o, 0.33, 1174.66, 0.6, { vol: 0.15 }); } },
  tela_off: { dur: 1.0, f: (c, o) => { nota(c, o, 0, 1174.66, 0.35, { vol: 0.15 }); nota(c, o, 0.09, 783.99, 0.4, { vol: 0.15 }); varrida(c, o, 0.16, 990, 330, 0.3, 0.07); sopro(c, o, 0.16, 0.3, 4000, 600, 0.035); } },
  tela_outro: { dur: 0.8, f: (c, o) => { varrida(c, o, 0, 440, 880, 0.18, 0.05); nota(c, o, 0.15, 659.25, 0.35, { vol: 0.12 }); nota(c, o, 0.23, 987.77, 0.45, { vol: 0.12 }); } },
  mudo: { dur: 0.35, f: (c, o) => { nota(c, o, 0, 523.25, 0.12, { vol: 0.16, parciais: [[1, 1], [2, 0.2]], ate: 392 }); } },
  desmudo: { dur: 0.35, f: (c, o) => { nota(c, o, 0, 392, 0.12, { vol: 0.16, parciais: [[1, 1], [2, 0.2]], ate: 587.33 }); } },
  surdo: { dur: 0.5, f: (c, o) => { nota(c, o, 0, 659.25, 0.12, { vol: 0.15, parciais: [[1, 1], [2, 0.2]] }); nota(c, o, 0.08, 392, 0.2, { vol: 0.15, parciais: [[1, 1], [2, 0.2]] }); } },
  desurdo: { dur: 0.5, f: (c, o) => { nota(c, o, 0, 392, 0.12, { vol: 0.15, parciais: [[1, 1], [2, 0.2]] }); nota(c, o, 0.08, 659.25, 0.2, { vol: 0.15, parciais: [[1, 1], [2, 0.2]] }); } },
  ptt_on: { dur: 0.2, f: (c, o) => nota(c, o, 0, 739.99, 0.09, { vol: 0.1, parciais: [[1, 1]] }) },
  ptt_off: { dur: 0.2, f: (c, o) => nota(c, o, 0, 554.37, 0.09, { vol: 0.1, parciais: [[1, 1]] }) },
};
function impulsoReverb(ctx, seg = 0.9) {
  const n = Math.round(SR_SFX * seg);
  const b = ctx.createBuffer(2, n, SR_SFX);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2);
  }
  return b;
}
function sintetizarSfx(tipo) {
  if (sfxCache.has(tipo)) return sfxCache.get(tipo);
  const r = RECEITAS_SFX[tipo];
  if (!r || typeof OfflineAudioContext === 'undefined') return Promise.resolve(null);
  const ctx = new OfflineAudioContext(2, Math.round(SR_SFX * r.dur), SR_SFX);
  const seco = ctx.createGain();
  const molhado = ctx.createGain();
  const rev = ctx.createConvolver();
  rev.buffer = impulsoReverb(ctx);
  molhado.gain.value = 0.16;
  seco.connect(ctx.destination);
  seco.connect(rev).connect(molhado).connect(ctx.destination);
  r.f(ctx, seco);
  const p = ctx.startRendering().catch(() => null);
  sfxCache.set(tipo, p);
  return p;
}
// gera tudo logo depois de abrir o app (o primeiro som não atrasa)
setTimeout(() => { for (const t of Object.keys(RECEITAS_SFX)) sintetizarSfx(t); }, 2500);
// sons gravados (public/sons/efeitos): têm prioridade sobre os sintetizados.
// [arquivo, volume relativo] — "alguém entrou/saiu" usa o mesmo som, mais baixo
const ARQUIVOS_SFX = {
  entrar: ['entrar', 1], outro_entrou: ['entrar', 0.55],
  sair: ['sair', 1], outro_saiu: ['sair', 0.55],
  msg: ['mensagem', 0.9], dm: ['mensagem', 1], mencao: ['mensagem', 1.15],
  tela_on: ['tela_on', 1], tela_outro: ['tela_on', 0.7], tela_off: ['tela_off', 0.9],
};
const VERSAO_SFX = '91424564'; // muda quando os arquivos mudam (nada de cache velho)
const arquivosCache = new Map();
function carregarArquivoSfx(nome) {
  if (arquivosCache.has(nome)) return arquivosCache.get(nome);
  const p = fetch(`/sons/efeitos/${nome}.mp3?v=${VERSAO_SFX}`)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    // decodifica num contexto próprio: criar o contexto principal antes de um clique o deixaria travado ("suspended")
    .then((b) => (b ? new OfflineAudioContext(2, 1, 48000).decodeAudioData(b) : null))
    .catch(() => null);
  arquivosCache.set(nome, p);
  return p;
}
setTimeout(() => { for (const [nome] of Object.values(ARQUIVOS_SFX)) carregarArquivoSfx(nome); }, 3000);
let ultimoSfx = {};
async function som(tipo) {
  if (cfg.volEfeitos <= 0) return;
  const agora = performance.now();
  if (agora - (ultimoSfx[tipo] || 0) < 120) return; // o mesmo som duas vezes seguidas não empilha
  ultimoSfx[tipo] = agora;
  try {
    const arq = ARQUIVOS_SFX[tipo];
    let buf = arq ? await carregarArquivoSfx(arq[0]) : null;
    let ganho = arq && buf ? arq[1] * 0.9 : 1.6; // os gravados já vêm normalizados
    if (!buf) { buf = await sintetizarSfx(tipo); ganho = 1.6; }
    if (!buf) return;
    const ctx = contexto();
    if (ctx.state === 'suspended') ctx.resume();
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buf;
    g.gain.value = cfg.volEfeitos * ganho;
    src.connect(g).connect(ctx.destination);
    src.start();
  } catch { /* sem áudio */ }
}

// ------------------------------------------------------------------ voz
function restricoesMic() {
  return {
    deviceId: cfg.mic ? { exact: cfg.mic } : undefined,
    echoCancellation: cfg.ruido, noiseSuppression: cfg.ruido, autoGainControl: true,
  };
}

// ---- filtro de ruído (AudioWorklets em /portao-ruido.js e /rnnoise-worklet.js)
// A IA (RNNoise) só funciona a 48 kHz: se a placa de som roda em outra taxa (44,1 kHz é comum no Windows),
// o microfone ganha um contexto de áudio próprio de 48 kHz (o navegador converte sozinho).
function contextoMic() {
  const ctx = contexto();
  if (ctx.sampleRate === 48000) return ctx;
  if (!voz.ctxMic || voz.ctxMic.state === 'closed') {
    try { voz.ctxMic = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }); } catch { return ctx; }
  }
  if (voz.ctxMic.state === 'suspended') voz.ctxMic.resume().catch(() => {});
  return voz.ctxMic;
}
const workletsCarregados = new WeakMap();
// estado da IA pra mostrar nas configurações
const ia = { estado: 'parada', erro: '', ms: 0, modulo: null };
function carregarModuloIA() {
  ia.modulo ||= (async () => {
    const r = await fetch('/rnnoise/rnnoise.wasm');
    if (!r.ok) throw new Error(r.status === 404 ? 'ainda não instalada no servidor' : 'HTTP ' + r.status);
    return WebAssembly.compileStreaming ? WebAssembly.compileStreaming(r) : WebAssembly.compile(await r.arrayBuffer());
  })().catch((e) => { ia.modulo = null; throw e; });
  return ia.modulo;
}
function parametrosPortao() {
  return {
    ativo: cfg.portao > 0 || cfg.portaoAuto ? 1 : 0,
    limiar: -75 + cfg.portao * 0.55,
    auto: cfg.portaoAuto ? 1 : 0,
    antiClique: cfg.antiClique ? 1 : 0,
  };
}
function aplicarPortao(stream) {
  const no = stream?.extra?.portao;
  if (!no) return;
  const p = parametrosPortao();
  for (const [k, v] of Object.entries(p)) no.parameters.get(k).setValueAtTime(v, no.context.currentTime);
  // IA ligada: o clássico fica desligado; se a IA falhar, o clássico assume no lugar dela
  const supIA = stream.extra.supIA;
  const iaVale = cfg.modoRuido === 'ia' && !!supIA && ia.estado !== 'erro';
  if (supIA) {
    supIA.parameters.get('ativo').setValueAtTime(iaVale ? 1 : 0, supIA.context.currentTime);
    supIA.parameters.get('forca').setValueAtTime(cfg.forcaIA / 100, supIA.context.currentTime);
  }
  const sup = stream.extra.supressor;
  const forcaClassico = cfg.modoRuido === 'classico' || (cfg.modoRuido === 'ia' && !iaVale) ? cfg.supressao / 100 : 0;
  if (sup) sup.parameters.get('forca').setValueAtTime(forcaClassico, sup.context.currentTime);
}
async function processarMic(bruto) {
  let ctx = contextoMic();
  // alguns navegadores (Safari/Firefox) não ligam o microfone num áudio de taxa diferente da placa:
  // aí volta pro áudio normal (e a IA, que precisa de 48 kHz, cede lugar pro supressor clássico)
  if (ctx !== contexto()) {
    try { ctx.createMediaStreamSource(bruto).disconnect(); } catch { ctx = contexto(); }
  }
  try {
    if (!workletsCarregados.has(ctx)) workletsCarregados.set(ctx, ctx.audioWorklet.addModule('/portao-ruido.js'));
    await workletsCarregados.get(ctx);
  } catch (e) {
    console.warn('Filtro de ruído indisponível:', e);
    return bruto;
  }
  // a IA: módulo compilado uma vez e um processador por microfone
  let supIA = null;
  if (cfg.modoRuido === 'ia' || ia.estado === 'ok') {
    try {
      ia.estado = ia.estado === 'ok' ? 'ok' : 'carregando';
      if (document.querySelector('#dlg-config')?.open) renderModoRuido();
      // (a chave do portão é o contexto; a do worklet da IA é o ctx.audioWorklet)
      if (!workletsCarregados.has(ctx.audioWorklet)) workletsCarregados.set(ctx.audioWorklet, ctx.audioWorklet.addModule('/rnnoise-worklet.js'));
      const [modulo] = await Promise.all([carregarModuloIA(), workletsCarregados.get(ctx.audioWorklet)]);
      if (ctx.sampleRate !== 48000) throw new Error('áudio em ' + ctx.sampleRate + ' Hz');
      supIA = new AudioWorkletNode(ctx, 'supressor-ia', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { modulo } });
      supIA.port.onmessage = (e) => {
        if (e.data.ok === true) { ia.estado = 'ok'; ia.erro = ''; }
        if (e.data.ok === false) { ia.estado = 'erro'; ia.erro = e.data.erro; console.warn('Supressor IA:', e.data.erro); }
        if (e.data.ms) ia.ms = e.data.ms;
        aplicarPortao(stream);
        if (document.querySelector('#dlg-config')?.open) renderModoRuido();
      };
    } catch (e) {
      supIA = null;
      ia.estado = 'erro';
      ia.erro = e.message || String(e);
      console.warn('Supressor IA indisponível:', e);
    }
    if (document.querySelector('#dlg-config')?.open) renderModoRuido();
  }
  const src = ctx.createMediaStreamSource(bruto);
  const passaAlta = ctx.createBiquadFilter();
  passaAlta.type = 'highpass';
  passaAlta.frequency.value = 85;
  // supressor espectral (tira ventilador/chiado também durante a fala) -> portão (corta entre as falas)
  let supressor = null;
  try { supressor = new AudioWorkletNode(ctx, 'supressor-ruido', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }); } catch (e) { console.warn('Supressor indisponível:', e); }
  const portao = new AudioWorkletNode(ctx, 'portao-ruido', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  const dest = ctx.createMediaStreamDestination();
  // microfone -> passa-alta -> IA (RNNoise) -> supressor clássico -> portão -> WebRTC
  let no = src.connect(passaAlta);
  if (supIA) no = no.connect(supIA);
  if (supressor) no = no.connect(supressor);
  no.connect(portao).connect(dest);
  const stream = dest.stream;
  stream.extra = { bruto, src, portao, supressor, supIA, nivel: null, onNivel: null };
  portao.port.onmessage = (e) => { stream.extra.nivel = e.data; stream.extra.onNivel?.(e.data); };
  aplicarPortao(stream);
  return stream;
}
function pararMic(stream) {
  if (!stream) return;
  stream.getTracks().forEach((t) => t.stop());
  if (stream.extra) {
    stream.extra.bruto.getTracks().forEach((t) => t.stop());
    try { stream.extra.src.disconnect(); stream.extra.supIA?.disconnect(); stream.extra.supressor?.disconnect(); stream.extra.portao.disconnect(); } catch { /* ok */ }
    stream.extra.supIA?.port.postMessage('liberar');
  }
}
async function pegarMic() {
  return processarMic(await pegarMicBruto());
}

async function pegarMicBruto() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: restricoesMic() });
  } catch (e) {
    if (cfg.mic && e.name === 'OverconstrainedError') {
      cfg.mic = '';
      localStorage.removeItem('mic');
      return pegarMicBruto();
    }
    throw e;
  }
}

async function entrarVoz(canalId) {
  if (voz.canal === canalId) return mostrarVista('voz');
  if (voz.canal) sairVoz(true);
  contexto();
  voz.ctx.resume();
  if (!navigator.mediaDevices?.getUserMedia) {
    aviso('Este navegador só permite microfone em páginas https:// (ou localhost). Você vai entrar só ouvindo.', 8000);
  } else {
    try {
      voz.mic = await pegarMic();
    } catch (e) {
      voz.mic = null;
      aviso('Não consegui acessar o microfone (' + e.name + '). Você vai entrar só ouvindo.', 8000);
    }
  }
  aplicarMudo();
  if (voz.mic) monitorar(estado.cid, voz.mic);
  voz.canal = canalId;
  voz.anteriores = new Set();
  voz.telasAntes = null;
  enviar({ t: 'voz-entrar', canal: canalId, mudo: voz.mudo, surdo: voz.surdo });
  som('entrar');
  mostrarVista('voz');
}

function sairVoz(trocando) {
  if (!voz.canal) return;
  if (estado.chatNaCall) alternarChatCall(false, true);
  encerrarAssistir();
  pararGravadoresClipe();
  pararTela(false);
  for (const p of voz.pares.values()) fecharPar(p);
  voz.pares.clear();
  pararMic(voz.mic);
  voz.mic = null;
  for (const a of voz.analisadores.values()) a.src.disconnect();
  voz.analisadores.clear();
  voz.falando.clear();
  voz.canal = null;
  voz.pttAtivo = false;
  enviar({ t: 'voz-sair' });
  som('sair');
  if (!trocando && estado.vista === 'voz') mostrarVista('chat');
  renderCanais();
  if (estado.atualizarAoSairDaCall && !trocando) setTimeout(recarregar, 400);
}

function enviarEstadoVoz() {
  if (voz.canal) enviar({ t: 'voz-estado', mudo: voz.mudo, surdo: voz.surdo, tela: !!voz.tela });
}

// o microfone só manda som se não estiver mudo e, no modo "aperte para falar", com a tecla apertada
const micLiberado = () => !voz.mudo && !voz.surdo && (cfg.modoEntrada !== 'ptt' || voz.pttAtivo);
function aplicarMudo() {
  voz.mic?.getAudioTracks().forEach((t) => { t.enabled = micLiberado(); });
  atualizarGanhos();
  atualizarBotoes();
}

function alternarMudo() {
  if (voz.surdo) { voz.surdo = false; voz.mudo = false; } else voz.mudo = !voz.mudo;
  localStorage.setItem('mudo', voz.mudo ? '1' : '0');
  aplicarMudo();
  enviarEstadoVoz();
  som(voz.mudo ? 'mudo' : 'desmudo');
}
function alternarSurdo() {
  if (!voz.surdo) { voz.mudoAntesSurdo = voz.mudo; voz.surdo = true; } else { voz.surdo = false; voz.mudo = voz.mudoAntesSurdo; }
  aplicarMudo();
  enviarEstadoVoz();
  som(voz.surdo ? 'surdo' : 'desurdo');
}
$('#btn-mudo').addEventListener('click', alternarMudo);
$('#btn-mudo-call').addEventListener('click', alternarMudo);
$('#btn-surdo').addEventListener('click', alternarSurdo);
$('#btn-desconectar').addEventListener('click', () => sairVoz(false));
$('#btn-sair-call').addEventListener('click', () => sairVoz(false));
$('#btn-tela').addEventListener('click', alternarTela);
$('#btn-tela-lat').addEventListener('click', alternarTela);

// --- pares WebRTC (negociação "perfeita": qualquer lado pode renegociar sem colisão)
function criarPar(id) {
  const pc = new RTCPeerConnection({ iceServers: estado.ice });
  const par = {
    id, pc, educado: estado.cid < id, fazendoOferta: false, ignorarOferta: false,
    tracksAdicionadas: false, micSender: null, telaSenders: [], videoStream: null,
    micStreamId: null, audios: new Map(), fila: Promise.resolve(),
  };
  voz.pares.set(id, par);

  pc.onnegotiationneeded = async () => {
    try {
      par.fazendoOferta = true;
      await pc.setLocalDescription();
      enviar({ t: 'sinal', para: id, dados: { description: pc.localDescription } });
    } catch (e) {
      console.warn('negociação', e);
    } finally {
      par.fazendoOferta = false;
    }
  };
  pc.onicecandidate = ({ candidate }) => { if (candidate) enviar({ t: 'sinal', para: id, dados: { candidate } }); };
  pc.ontrack = ({ track, streams }) => {
    const stream = streams[0] || new MediaStream([track]);
    if (track.kind === 'audio') {
      const tipo = !par.micStreamId || par.micStreamId === stream.id ? 'mic' : 'tela';
      if (tipo === 'mic') par.micStreamId = stream.id;
      tocarAudio(par, stream, tipo);
      if (tipo === 'mic') monitorar(id, stream);
    } else {
      par.videoStream = stream;
      renderVistaVoz();
    }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') pc.restartIce();
    atualizarStatusConexao();
  };
  return par;
}

function adicionarTracksLocais(par, iniciador) {
  if (par.tracksAdicionadas) return;
  par.tracksAdicionadas = true;
  const trilha = voz.mic?.getAudioTracks()[0];
  if (trilha) par.micSender = par.pc.addTrack(trilha, voz.mic);
  else if (iniciador) par.pc.addTransceiver('audio', { direction: 'recvonly' });
  if (voz.tela) adicionarTela(par);
}

function adicionarTela(par) {
  for (const track of voz.tela.getTracks()) {
    const existente = par.telaSenders.find((s) => s.kind === track.kind);
    if (existente) existente.sender.replaceTrack(track).catch(() => {});
    else par.telaSenders.push({ kind: track.kind, sender: par.pc.addTrack(track, voz.tela) });
  }
  const video = par.telaSenders.find((s) => s.kind === 'video');
  if (video) ajustarBitrate(video.sender);
}

async function ajustarBitrate(sender, tentativasRestantes = 20) {
  const [, fps] = cfg.qualidade.split('-').map(Number);
  const max = cfg.qualidade === '720-30' ? 2_500_000 : fps === 60 ? 6_000_000 : 4_000_000;
  const params = sender.getParameters();
  if (!params.encodings?.length) {
    if (tentativasRestantes > 0) setTimeout(() => ajustarBitrate(sender, tentativasRestantes - 1), 500);
    return;
  }
  params.encodings[0].maxBitrate = max;
  params.encodings[0].maxFramerate = fps;
  try { await sender.setParameters(params); } catch { /* navegador não suporta */ }
}

function tratarSinal(de, dados) {
  let par = voz.pares.get(de);
  if (!par) {
    if (!voz.canal || dados?.description?.type !== 'offer') return;
    if (!participante(de)) return;
    par = criarPar(de);
  }
  par.fila = par.fila.then(() => processarSinal(par, dados)).catch((e) => console.warn('sinal', e));
}

async function processarSinal(par, { description, candidate }) {
  const pc = par.pc;
  if (pc.signalingState === 'closed') return;
  if (description) {
    const colisao = description.type === 'offer' && (par.fazendoOferta || pc.signalingState !== 'stable');
    par.ignorarOferta = !par.educado && colisao;
    if (par.ignorarOferta) return;
    await pc.setRemoteDescription(description);
    if (!par.tracksAdicionadas) adicionarTracksLocais(par, false);
    if (description.type === 'offer') {
      await pc.setLocalDescription();
      enviar({ t: 'sinal', para: par.id, dados: { description: pc.localDescription } });
    }
  } else if (candidate) {
    try { await pc.addIceCandidate(candidate); } catch (e) { if (!par.ignorarOferta) console.warn('ice', e); }
  }
}

function fecharPar(par) {
  try { par.pc.close(); } catch { /* já fechado */ }
  for (const { el, src, ganho } of par.audios.values()) {
    el.remove();
    try { src?.disconnect(); ganho.disconnect(); } catch { /* ok */ }
  }
  par.audios.clear();
  const a = voz.analisadores.get(par.id);
  if (a) { a.src.disconnect(); voz.analisadores.delete(par.id); }
  voz.falando.delete(par.id);
}

function tocarAudio(par, stream, tipo) {
  const ctx = contexto();
  let item = par.audios.get(stream.id);
  if (!item) {
    // o elemento <audio> fica mudo: só existe pra o navegador entregar o áudio ao WebAudio
    const el = document.createElement('audio');
    el.autoplay = true;
    el.muted = true;
    $('#audios').appendChild(el);
    item = { el, tipo, src: null, ganho: ctx.createGain() };
    item.ganho.connect(voz.mestre);
    par.audios.set(stream.id, item);
  }
  item.el.srcObject = stream;
  item.el.play().catch(() => {});
  try {
    item.src?.disconnect();
    item.src = ctx.createMediaStreamSource(stream);
    item.src.connect(item.ganho);
  } catch (e) { console.warn('áudio', e); }
  atualizarGanhos();
}

function volumeDe(uid, tipo) {
  const v = voz.volumes[`${uid}|${tipo}`];
  return typeof v === 'number' ? v : 1;
}
function atualizarGanhos() {
  if (voz.mestre) voz.mestre.gain.value = voz.surdo ? 0 : 1;
  for (const par of voz.pares.values()) {
    const uid = participante(par.id)?.uid;
    const mutado = !!uid && voz.mutados.has(uid);
    for (const item of par.audios.values()) item.ganho.gain.value = mutado ? 0 : volumeDe(uid, item.tipo);
  }
}
function definirVolumeUid(uid, tipo, v) {
  if (!uid) return;
  voz.volumes[`${uid}|${tipo}`] = v;
  localStorage.setItem('volumes', JSON.stringify(voz.volumes));
  atualizarGanhos();
}
function definirVolume(cid, tipo, v) { definirVolumeUid(participante(cid)?.uid, tipo, v); }
function alternarMutado(uid) {
  if (voz.mutados.has(uid)) voz.mutados.delete(uid); else voz.mutados.add(uid);
  localStorage.setItem('mutados', JSON.stringify([...voz.mutados]));
  atualizarGanhos();
  renderCanais();
  renderVistaVoz();
}
document.addEventListener('click', () => {
  for (const el of document.querySelectorAll('#audios audio')) if (el.paused) el.play().catch(() => {});
  if (voz.ctx?.state === 'suspended') voz.ctx.resume();
});

function reconciliarVoz() {
  if (!voz.canal || !estado.cid) return;
  const ps = estado.voz[voz.canal] || [];
  const ids = new Set(ps.map((u) => u.id));
  for (const [id, par] of voz.pares) {
    if (!ids.has(id)) { fecharPar(par); voz.pares.delete(id); }
  }
  // volume pode ter chegado antes de sabermos de quem era o áudio
  atualizarGanhos();
  if (voz.anteriores.size) {
    for (const id of ids) if (!voz.anteriores.has(id) && id !== estado.cid) { som('outro_entrou'); break; }
    for (const id of voz.anteriores) if (!ids.has(id) && id !== estado.cid) { som('outro_saiu'); break; }
  }
  // alguém da sala começou/parou de transmitir a tela
  const telasAgora = new Set(ps.filter((u) => u.tela && u.id !== estado.cid).map((u) => u.id));
  if (voz.telasAntes) {
    for (const id of telasAgora) if (!voz.telasAntes.has(id)) { som('tela_outro'); break; }
    for (const id of voz.telasAntes) if (!telasAgora.has(id) && ids.has(id)) { som('tela_off'); break; }
  }
  voz.telasAntes = telasAgora;
  voz.anteriores = ids;
  atualizarStatusConexao();
}

function atualizarStatusConexao() {
  const el = $('#pv-status');
  const estados = [...voz.pares.values()].map((p) => p.pc.connectionState);
  const ruim = estados.some((s) => s === 'failed' || s === 'disconnected');
  const conectando = estados.some((s) => s === 'new' || s === 'connecting');
  el.textContent = ruim ? 'Conexão instável' : conectando ? 'Conectando…' : 'Voz conectada';
  el.classList.toggle('ruim', ruim || conectando);
}

// --- indicador de quem está falando (chaveado pelo id da conexão)
function monitorar(cid, stream) {
  if (!voz.ctx || !stream.getAudioTracks().length) return;
  const velho = voz.analisadores.get(cid);
  if (velho) velho.src.disconnect();
  try {
    const src = voz.ctx.createMediaStreamSource(stream);
    const an = voz.ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    voz.analisadores.set(cid, { src, an, buf: new Float32Array(an.fftSize), ultimo: 0 });
  } catch (e) { console.warn('analisador', e); }
}
setInterval(() => {
  if (!voz.analisadores.size) return;
  const agora = performance.now();
  let mudou = false;
  for (const [cid, a] of voz.analisadores) {
    a.an.getFloatTimeDomainData(a.buf);
    let s = 0;
    for (let i = 0; i < a.buf.length; i++) s += a.buf[i] * a.buf[i];
    const rms = Math.sqrt(s / a.buf.length);
    const silenciado = cid === estado.cid ? !micLiberado() : false;
    if (rms > 0.015 && !silenciado) a.ultimo = agora;
    const fala = agora - a.ultimo < 300;
    if (fala !== voz.falando.has(cid)) { fala ? voz.falando.add(cid) : voz.falando.delete(cid); mudou = true; }
  }
  if (mudou) document.querySelectorAll('[data-fala]').forEach((el) => el.classList.toggle('falando', voz.falando.has(el.dataset.fala)));
}, 80);

// --- compartilhamento de tela
async function alternarTela() {
  if (voz.tela) { pararTela(true); return; }
  if (!voz.canal) return aviso('Entre em uma sala de voz primeiro.');
  const [altura, fps] = cfg.qualidade.split('-').map(Number);
  try {
    voz.tela = await navigator.mediaDevices.getDisplayMedia({
      video: { height: { ideal: altura, max: altura }, frameRate: { ideal: fps, max: fps } },
      // restrictOwnAudio: tira do áudio capturado o som do próprio Resencord (as vozes da call), evitando eco
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true, suppressLocalAudioPlayback: false },
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
    });
  } catch (e) {
    if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') aviso('Não deu pra compartilhar a tela: ' + e.message);
    return;
  }
  const v = voz.tela.getVideoTracks()[0];
  if (v) {
    try { v.contentHint = cfg.modo; } catch { /* ok */ }
    v.addEventListener('ended', () => pararTela(true));
  }
  for (const par of voz.pares.values()) if (par.tracksAdicionadas) adicionarTela(par);
  enviarEstadoVoz();
  atualizarBotoes();
  som('tela_on');
  mostrarVista('voz');
}

function pararTela(avisar) {
  if (!voz.tela) return;
  voz.tela.getTracks().forEach((t) => t.stop());
  voz.tela = null;
  if (avisar) som('tela_off');
  for (const par of voz.pares.values()) for (const s of par.telaSenders) s.sender.replaceTrack(null).catch(() => {});
  if (avisar) enviarEstadoVoz();
  atualizarBotoes();
  renderVistaVoz();
}

// --- grade da call
function renderVistaVoz() {
  if (estado.vista !== 'voz') { atualizarClipe(); return; }
  const ps = voz.canal ? estado.voz[voz.canal] || [] : [];
  const telas = [];
  if (estado.assistir && voz.canal) telas.push({ chave: 'yt', yt: true });
  for (const u of ps) {
    const ehEu = u.id === estado.cid;
    const stream = ehEu ? voz.tela : u.tela ? voz.pares.get(u.id)?.videoStream : null;
    if (stream) telas.push({ chave: 'tela:' + u.id, u, stream, ehEu });
  }
  reconciliar($('#telas'), telas, (it) => (it.yt ? criarTileYT() : criarTileTela(it)), (el, it) => (it.yt ? atualizarTileYT(el) : atualizarTileTela(el, it)));
  $('#telas').classList.toggle('focado', !!$('#telas .foco'));
  reconciliar($('#pessoas'), ps.map((u) => ({ chave: 'u:' + u.id, u, ehEu: u.id === estado.cid })), criarTilePessoa, atualizarTilePessoa);
  atualizarClipe();
}

function reconciliar(container, itens, criar, atualizar) {
  const existentes = new Map([...container.children].map((el) => [el.dataset.chave, el]));
  itens.forEach((item, i) => {
    let el = existentes.get(item.chave);
    if (!el) { el = criar(item); el.dataset.chave = item.chave; }
    existentes.delete(item.chave);
    if (container.children[i] !== el) container.insertBefore(el, container.children[i] || null);
    atualizar(el, item);
  });
  for (const el of existentes.values()) el.remove();
}

function criarTilePessoa({ u, ehEu }) {
  const el = document.createElement('div');
  el.className = 'tile tile-pessoa';
  el.innerHTML = `<div class="lugar-avatar"></div><div class="rotulo"><span></span></div>` +
    (ehEu ? '' : `<div class="controles-tile"><label class="vol" title="Volume (até 200%)">${icone('alto')}<input type="range" min="0" max="200"></label></div>`);
  const r = el.querySelector('input[type=range]');
  if (r) r.addEventListener('input', () => definirVolume(u.id, 'mic', r.value / 100));
  return el;
}
function atualizarTilePessoa(el, { u, ehEu }) {
  const p = perfil(u.uid);
  el.dataset.fala = u.id;
  el.classList.toggle('falando', voz.falando.has(u.id));
  const chaveAvatar = `${p.avatar}|${p.cor}|${p.nome}`;
  const lugar = el.querySelector('.lugar-avatar');
  if (lugar.dataset.v !== chaveAvatar) { lugar.dataset.v = chaveAvatar; lugar.innerHTML = htmlAvatar(p); }
  el.dataset.uid = u.uid;
  const mutadoLocal = !ehEu && voz.mutados.has(u.uid) ? icone('alto_off') : '';
  el.querySelector('.rotulo').innerHTML = `${mutadoLocal}${u.surdo ? icone('fone_off') : u.mudo ? icone('mic_off') : ''}<span>${esc(p.nome)}${ehEu ? ' (você)' : ''}</span>`;
  const r = el.querySelector('input[type=range]');
  if (r && document.activeElement !== r) r.value = Math.round(volumeDe(u.uid, 'mic') * 100);
}

function criarTileTela({ u, ehEu }) {
  const el = document.createElement('div');
  el.className = 'tile tile-tela';
  el.tabIndex = 0;
  el.innerHTML = `<video autoplay playsinline muted></video><div class="rotulo"><span></span></div>
    <div class="controles-tile">${ehEu ? '' : `<label class="vol" title="Volume do áudio da tela">${icone('alto')}<input type="range" min="0" max="100"></label>`}
    <button type="button" class="cheia" title="Tela cheia">${icone('tela_cheia')}</button></div>`;
  el.addEventListener('click', (e) => {
    if (e.target.closest('.controles-tile')) return;
    const jaFocado = el.classList.contains('foco');
    el.parentElement.querySelectorAll('.foco').forEach((x) => x.classList.remove('foco'));
    if (!jaFocado) el.classList.add('foco');
    el.parentElement.classList.toggle('focado', !jaFocado);
  });
  el.addEventListener('dblclick', () => telaCheia(el));
  el.querySelector('.cheia').addEventListener('click', () => telaCheia(el));
  const r = el.querySelector('input[type=range]');
  if (r) r.addEventListener('input', () => definirVolume(u.id, 'tela', r.value / 100));
  return el;
}
function atualizarTileTela(el, { u, stream, ehEu }) {
  const v = el.querySelector('video');
  if (v.srcObject !== stream) v.srcObject = stream;
  if (v.paused) v.play().catch(() => {});
  el.querySelector('.rotulo span').textContent = ehEu ? 'Sua tela' : `Tela de ${perfil(u.uid).nome}`;
  const r = el.querySelector('input[type=range]');
  if (r && document.activeElement !== r) r.value = Math.round(volumeDe(u.uid, 'tela') * 100);
}
function telaCheia(el) {
  if (document.fullscreenElement) document.exitFullscreen();
  else el.requestFullscreen?.().catch(() => {});
}

// ------------------------------------------------------------------ configurações e perfil
const dlg = $('#dlg-config');
const rascunho = { cor: null, avatar: undefined };

async function abrirConfig(focoPerfil) {
  const p = eu();
  renderCodigoRec();
  rascunho.cor = p.cor;
  rascunho.avatar = p.avatar;
  $('#cfg-nome').value = p.nome;
  $('#cfg-usuario').textContent = '@' + p.usuario;
  renderRascunhoPerfil();
  $('#chk-ruido').checked = cfg.ruido;
  $('#rng-portao').value = cfg.portao;
  $('#rng-supressao').value = cfg.supressao;
  $('#txt-supressao').textContent = textoSupressao();
  renderModoRuido();
  $('#chk-portao-auto').checked = cfg.portaoAuto;
  $('#chk-anticlique').checked = cfg.antiClique;
  $('#txt-portao').textContent = textoPortao();
  $('#rng-portao').disabled = cfg.portaoAuto;
  $('#sel-qualidade').value = cfg.qualidade;
  $('#sel-modo').value = cfg.modo;
  $('#rad-voz').checked = cfg.modoEntrada === 'voz';
  $('#rad-ptt').checked = cfg.modoEntrada === 'ptt';
  renderConfigPTT();
  $('#rng-sons').value = Math.round(cfg.volSons * 100);
  $('#chk-clipes').checked = cfg.clipes;
  $('#lbl-clipes').hidden = !window.MediaRecorder;
  $('#lbl-jogo').hidden = !window.resencordDesktop?.aoJogo;
  $('#chk-jogo').checked = cfg.mostrarJogo;
  $('#chk-notif').checked = window.Notification?.permission === 'granted' && localStorage.getItem('notificacoes') === '1';
  $('#lbl-notif').hidden = NO_APP || !('Notification' in window);
  $('#link-app').hidden = NO_APP || !estado.linkApp;
  if (estado.linkApp) $('#link-app').href = estado.linkApp;
  $('#cfg-senha-atual').value = '';
  $('#cfg-senha-nova').value = '';
  $('#senha-msg').textContent = '';
  await preencherDispositivos();
  dlg.showModal();
  renderAdmin();
  if (focoPerfil === 'voz') $('#secao-voz').scrollIntoView({ block: 'start' });
  else if (focoPerfil) $('#cfg-nome').focus();
}

function renderRascunhoPerfil() {
  const p = { ...eu(), nome: $('#cfg-nome').value || eu().nome, cor: rascunho.cor, avatar: rascunho.avatar };
  $('#cfg-avatar').innerHTML = htmlAvatar(p, 'grande');
  $('#btn-tirar-foto').hidden = !rascunho.avatar;
  $('#cfg-cores').innerHTML = CORES.map((c) => `<button type="button" data-cor="${c}" style="background:${c}" class="${c === rascunho.cor ? 'sel' : ''}" title="${c}"></button>`).join('');
}
$('#cfg-nome').addEventListener('input', renderRascunhoPerfil);
$('#cfg-cores').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cor]');
  if (b) { rascunho.cor = b.dataset.cor; renderRascunhoPerfil(); }
});
$('#btn-foto').addEventListener('click', () => $('#in-foto').click());
$('#in-foto').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    rascunho.avatar = await subirImagem(await recortarQuadrado(f));
    renderRascunhoPerfil();
  } catch (err) { aviso('Não deu pra usar essa foto: ' + err.message); }
});
$('#btn-tirar-foto').addEventListener('click', () => { rascunho.avatar = null; renderRascunhoPerfil(); });

// reduz a foto pra 256x256 (corte central) antes de enviar; GIFs vão como estão pra manter a animação
async function recortarQuadrado(arquivo) {
  if (arquivo.type === 'image/gif') return arquivo;
  const bmp = await createImageBitmap(arquivo);
  const lado = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  c.getContext('2d').drawImage(bmp, (bmp.width - lado) / 2, (bmp.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/webp', 0.9));
  return blob && blob.type === 'image/webp' ? blob : new Promise((ok) => c.toBlob(ok, 'image/png'));
}

$('#btn-salvar-config').addEventListener('click', async () => {
  const p = eu();
  const nome = $('#cfg-nome').value.trim();
  if ((nome && nome !== p.nome) || rascunho.cor !== p.cor || rascunho.avatar !== p.avatar) {
    enviar({ t: 'perfil', nome: nome || p.nome, cor: rascunho.cor, avatar: rascunho.avatar });
  }
  cfg.qualidade = $('#sel-qualidade').value;
  cfg.modo = $('#sel-modo').value;
  localStorage.setItem('qualidade', cfg.qualidade);
  localStorage.setItem('modo', cfg.modo);
  dlg.close();
});

// dispositivos de áudio: valem na hora, sem precisar salvar
$('#sel-mic').addEventListener('change', async () => {
  cfg.mic = $('#sel-mic').value;
  localStorage.setItem('mic', cfg.mic);
  if (voz.canal) await trocarMic();
  if (testeMic) iniciarTesteMic();
});
$('#chk-ruido').addEventListener('change', async () => {
  cfg.ruido = $('#chk-ruido').checked;
  localStorage.setItem('ruido', cfg.ruido ? '1' : '0');
  if (voz.canal) await trocarMic();
  if (testeMic) iniciarTesteMic();
});
$('#sel-saida').addEventListener('change', () => {
  cfg.saida = $('#sel-saida').value;
  localStorage.setItem('saida', cfg.saida);
  aplicarSaida();
});
$('#btn-testar-mic').addEventListener('click', () => (testeMic ? pararTesteMic() : iniciarTesteMic()));
$('#btn-testar-som').addEventListener('click', testarSom);
$('#btn-nomes-disp').addEventListener('click', async () => {
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch { /* recusado */ }
  preencherDispositivos();
});
dlg.addEventListener('close', () => { pararTesteMic(); cancelarCapturaTecla(); });
// botão direito no microfone/fone abre direto as opções de áudio (igual ao Discord)
for (const id of ['#btn-mudo', '#btn-surdo', '#btn-mudo-call']) {
  $(id).addEventListener('contextmenu', (e) => { e.preventDefault(); abrirConfig('voz'); });
}
$('#btn-fechar-config').addEventListener('click', () => dlg.close());
$('#chk-notif').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const r = await Notification.requestPermission().catch(() => 'denied');
    e.target.checked = r === 'granted';
  }
  localStorage.setItem('notificacoes', e.target.checked ? '1' : '0');
});
$('#btn-config').addEventListener('click', () => abrirConfig(false));
$('#btn-perfil').addEventListener('click', (e) => {
  const r = $('#btn-perfil').getBoundingClientRect();
  menuStatus(r.left, r.top);
  e.stopPropagation();
});
$('#btn-sair-conta').addEventListener('click', () => { dlg.close(); sairDaConta(); });

// admin: link de nova senha pra quem esqueceu (vale 24 h e uma vez só)
async function gerarLinkSenha(uid) {
  const p = perfil(uid);
  if (!confirm(`Gerar um link de nova senha pra ${p.nome} (@${p.usuario})?\n\nQuem abrir o link escolhe uma senha nova pra essa conta, então mande só pra própria pessoa.`)) return;
  let j;
  try { j = await postar('/api/link-senha', { uid }); } catch (err) { return aviso(err.message); }
  const url = location.origin + j.link;
  abrirFormulario({
    titulo: `🔑 Link de nova senha: ${p.nome}`,
    ok: 'Fechar',
    corpo: `<div class="form-campos codigo-rec">
      <p>Mande este link só pra <b>${esc(p.nome)}</b> (WhatsApp, por exemplo). Abrindo, a pessoa escolhe uma senha nova e já entra.</p>
      <div class="codigo-rec-caixa link"><code>${esc(url)}</code></div>
      <div class="codigo-rec-botoes"><button type="button" class="btn pequeno" id="link-senha-copiar">Copiar link</button></div>
      <small>Vale por ${j.horas} horas e uma vez só. Gerar outro cancela este. Os aparelhos em que a pessoa estava logada saem quando ela trocar a senha.</small></div>`,
    aoAbrir: (c) => c.querySelector('#link-senha-copiar').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copiado ✓'; } catch { e.target.textContent = 'Selecione e copie'; }
    }),
  });
}
function renderCodigoRec() {
  const quando = estado.codigoRecuperacao;
  $('#txt-codigo-rec').textContent = quando
    ? `Você tem um código de recuperação (criado em ${new Date(quando).toLocaleDateString('pt-BR')}). Se perdeu, gere outro: o antigo para de valer.`
    : 'Você ainda não tem um código de recuperação. Gere um: se esquecer a senha, é com ele que você entra de novo.';
  $('#btn-codigo-rec').textContent = quando ? 'Gerar outro código' : 'Gerar código';
}
$('#form-codigo-rec').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#codigo-msg');
  msg.className = 'msg-senha';
  msg.textContent = '';
  try {
    const j = await postar('/api/codigo-recuperacao', { senha: $('#cfg-codigo-senha').value });
    $('#cfg-codigo-senha').value = '';
    estado.codigoRecuperacao = j.criado;
    renderCodigoRec();
    dlg.close();
    mostrarCodigoRecuperacao(j.codigo);
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('ruim');
  }
});
$('#form-senha').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#senha-msg');
  msg.className = 'msg-senha';
  try {
    await postar('/api/senha', { atual: $('#cfg-senha-atual').value, nova: $('#cfg-senha-nova').value });
    msg.textContent = 'Senha trocada! Outros aparelhos foram desconectados.';
    msg.classList.add('ok');
    $('#cfg-senha-atual').value = '';
    $('#cfg-senha-nova').value = '';
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('ruim');
  }
});

async function trocarMic() {
  let novo;
  try { novo = await pegarMic(); } catch (e) { return aviso('Não consegui trocar o microfone: ' + e.name); }
  const velho = voz.mic;
  voz.mic = novo;
  aplicarMudo();
  monitorar(estado.cid, novo);
  const trilha = novo.getAudioTracks()[0];
  for (const par of voz.pares.values()) {
    if (par.micSender) par.micSender.replaceTrack(trilha).catch(() => {});
    else if (par.tracksAdicionadas) par.micSender = par.pc.addTrack(trilha, novo);
  }
  pararMic(velho);
  aviso('Microfone atualizado.');
}

// ------------------------------------------------------------------ menu de contexto
function fecharMenu() {
  const m = $('#menu-ctx');
  if (m.hidden && !m.innerHTML) return;
  m.hidden = true;
  m.innerHTML = '';
  m.className = 'menu-ctx';
  m.onclick = null;
  m.oninput = null;
}
function abrirMenu(x, y, html, montar, ancorarAcima) {
  const m = $('#menu-ctx');
  m.innerHTML = html;
  m.hidden = false;
  montar?.(m);
  const r = m.getBoundingClientRect();
  let left = Math.min(x, innerWidth - r.width - 8);
  let top = ancorarAcima ? y - r.height - 8 : Math.min(y, innerHeight - r.height - 8);
  m.style.left = Math.max(8, left) + 'px';
  m.style.top = Math.max(8, top) + 'px';
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu-ctx')) fecharMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenu(); });
addEventListener('resize', fecharMenu);
$('#mensagens').addEventListener('scroll', fecharMenu, { passive: true });

// menu de uma pessoa: volume, silenciar só pra mim, banir
function menuUsuario(uid, x, y) {
  const p = perfil(uid);
  const souEu = uid === estado.uid;
  const st = statusDe(uid);
  let h = `<div class="mc-cab">${htmlAvatar(p, 'pequeno')}<div><b>${esc(p.nome)}${p.admin ? ' 👑' : ''}</b><small>@${esc(p.usuario)}${st ? ' · ' + NOMES_STATUS[st] : ' · Offline'}</small>${p.statusTexto ? `<small>${esc(p.statusTexto)}</small>` : ''}${st && estado.jogos.get(uid) ? `<small class="jogando">🎮 Jogando <b>${esc(estado.jogos.get(uid))}</b></small>` : ''}</div></div>`;
  if (!souEu) {
    const vol = Math.round(volumeDe(uid, 'mic') * 100);
    h += `<div class="sep"></div><div class="mc-vol">Volume do usuário<div><input type="range" min="0" max="200" value="${vol}" data-vol><b data-volt>${vol}%</b></div></div>`;
    h += `<button type="button" class="item" data-a="mutar">${icone(voz.mutados.has(uid) ? 'alto' : 'alto_off')} ${voz.mutados.has(uid) ? 'Voltar a ouvir' : 'Silenciar'} <small>(só pra você)</small></button>`;
    if (!p.banida) h += `<button type="button" class="item" data-a="dm">${icone('chat')} Mandar mensagem direta</button>`;
    if (eu().admin && !p.banida) h += `<div class="sep"></div><button type="button" class="item" data-a="link-senha">🔑 Link de nova senha</button>`;
    if (eu().admin && !p.admin) h += `<button type="button" class="item perigo" data-a="banir">Banir do servidor</button>`;
  } else {
    h += `<div class="sep"></div><button type="button" class="item" data-a="perfil">Editar perfil</button>`;
  }
  abrirMenu(x, y, h, (menu) => {
    const r = menu.querySelector('[data-vol]');
    if (r) r.addEventListener('input', () => { definirVolumeUid(uid, 'mic', r.value / 100); menu.querySelector('[data-volt]').textContent = r.value + '%'; renderVistaVoz(); });
    menu.addEventListener('click', (ev) => {
      const acao = ev.target.closest('[data-a]')?.dataset.a;
      if (!acao) return;
      fecharMenu();
      if (acao === 'mutar') alternarMutado(uid);
      if (acao === 'perfil') abrirConfig(true);
      if (acao === 'banir') banir(uid);
      if (acao === 'link-senha') gerarLinkSenha(uid);
      if (acao === 'dm') abrirDM(uid);
    });
  });
}
function banir(uid) {
  const p = perfil(uid);
  if (confirm(`Banir ${p.nome} (@${p.usuario})?\n\nEla(e) é desconectada(o) na hora e não consegue mais entrar com essa conta.`)) enviar({ t: 'banir', uid });
}
function menuNoElemento(e) {
  const el = e.target.closest('[data-uid]');
  if (!el || !el.dataset.uid || !estado.perfis[el.dataset.uid]) return;
  if (e.target.closest('input, .controles-tile')) return;
  e.preventDefault();
  menuUsuario(el.dataset.uid, e.clientX, e.clientY);
}
$('#membros').addEventListener('click', menuNoElemento);
$('#membros').addEventListener('contextmenu', menuNoElemento);
$('#lista-voz').addEventListener('contextmenu', menuNoElemento);
$('#pessoas').addEventListener('contextmenu', menuNoElemento);

// ------------------------------------------------------------------ status
function menuStatus(x, y) {
  const atual = estado.meuStatus;
  const op = (s, desc) => `<button type="button" class="item" data-st="${s}"><span class="bolinha ${s}"></span><span>${NOMES_STATUS[s]}${desc ? `<small>${desc}</small>` : ''}</span>${atual === s ? ' ✓' : ''}</button>`;
  const h = op('online') + op('ausente') + op('ocupado', 'Sem sons nem notificações de mensagem') + op('invisivel', 'Você aparece offline, mas usa tudo normal') +
    `<div class="sep"></div><input type="text" maxlength="60" placeholder="Status personalizado (ex: jogando CS)" value="${esc(eu().statusTexto || '')}" data-txt>` +
    `<div class="sep"></div><button type="button" class="item" data-a="perfil">Editar perfil e configurações</button>`;
  abrirMenu(x, y, h, (menu) => {
    menu.addEventListener('click', (ev) => {
      const st = ev.target.closest('[data-st]')?.dataset.st;
      if (st) { enviar({ t: 'status', status: st }); estado.meuStatus = st; renderUsuario(); renderMembros(); fecharMenu(); }
      if (ev.target.closest('[data-a="perfil"]')) { fecharMenu(); abrirConfig(true); }
    });
    const txt = menu.querySelector('[data-txt]');
    txt.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { enviar({ t: 'status', texto: txt.value }); fecharMenu(); aviso('Status atualizado.'); }
    });
  }, true);
}

// fica "ausente" sozinho depois de 10 minutos sem mexer (menos durante call)
let ultimaAtividade = Date.now();
let ausenteAuto = false;
function atualizarAusencia() {
  const aus = !voz.canal && Date.now() - ultimaAtividade > 10 * 60e3;
  if (aus !== ausenteAuto) { ausenteAuto = aus; enviar({ t: 'ausencia', ausente: aus }); }
}
for (const ev of ['mousemove', 'keydown', 'mousedown', 'touchstart', 'wheel']) {
  addEventListener(ev, () => { ultimaAtividade = Date.now(); if (ausenteAuto) atualizarAusencia(); }, { passive: true });
}
setInterval(atualizarAusencia, 30e3);

// ------------------------------------------------------------------ visor de imagem (zoom e arrastar)
const visor = { escala: 1, x: 0, y: 0, arrastando: null };
function aplicarVisor() {
  $('#visor-img').style.transform = `translate(calc(-50% + ${visor.x}px), calc(-50% + ${visor.y}px)) scale(${visor.escala})`;
  $('#visor-zoom').textContent = Math.round(visor.escala * 100) + '%';
}
function abrirVisor(url) {
  Object.assign(visor, { escala: 1, x: 0, y: 0 });
  $('#visor-img').src = url;
  $('#visor-abrir').href = url;
  $('#visor').hidden = false;
  aplicarVisor();
}
function fecharVisor() { $('#visor').hidden = true; $('#visor-img').removeAttribute('src'); }
function zoomVisor(fator, cx, cy) {
  const nova = Math.max(0.2, Math.min(8, visor.escala * fator));
  if (cx !== undefined) {
    // mantém o ponto embaixo do mouse no lugar
    const ox = cx - innerWidth / 2 - visor.x;
    const oy = cy - innerHeight / 2 - visor.y;
    visor.x -= ox * (nova / visor.escala - 1);
    visor.y -= oy * (nova / visor.escala - 1);
  }
  visor.escala = nova;
  if (nova <= 1) { visor.x = 0; visor.y = 0; }
  aplicarVisor();
}
$('#visor').addEventListener('wheel', (e) => { e.preventDefault(); zoomVisor(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
$('#visor').addEventListener('pointerdown', (e) => {
  if (e.target.closest('.visor-barra')) return;
  visor.arrastando = { x: e.clientX, y: e.clientY, ox: visor.x, oy: visor.y, mexeu: false };
  $('#visor').classList.add('arrastando');
  $('#visor').setPointerCapture(e.pointerId);
});
$('#visor').addEventListener('pointermove', (e) => {
  const d = visor.arrastando;
  if (!d) return;
  if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.mexeu = true;
  visor.x = d.ox + e.clientX - d.x;
  visor.y = d.oy + e.clientY - d.y;
  aplicarVisor();
});
$('#visor').addEventListener('pointerup', (e) => {
  const d = visor.arrastando;
  visor.arrastando = null;
  $('#visor').classList.remove('arrastando');
  // clique no fundo (sem arrastar) fecha
  if (d && !d.mexeu && e.target === $('#visor')) fecharVisor();
});
$('#visor-img').addEventListener('dblclick', (e) => { if (visor.escala > 1) { Object.assign(visor, { escala: 1, x: 0, y: 0 }); aplicarVisor(); } else zoomVisor(2.5, e.clientX, e.clientY); });
$('#visor-mais').addEventListener('click', () => zoomVisor(1.25));
$('#visor-menos').addEventListener('click', () => zoomVisor(1 / 1.25));
$('#visor-fechar').addEventListener('click', fecharVisor);
document.addEventListener('keydown', (e) => {
  if ($('#visor').hidden) return;
  if (e.key === 'Escape') fecharVisor();
  if (e.key === '+' || e.key === '=') zoomVisor(1.25);
  if (e.key === '-') zoomVisor(1 / 1.25);
});

// ------------------------------------------------------------------ administração
function renderAdmin() {
  const ehAdmin = !!eu().admin;
  $('#secao-admin').hidden = !ehAdmin;
  if (!ehAdmin || !$('#dlg-config').open) return;
  $('#adm-codigo').textContent = estado.convite || '(sem código: cadastro aberto)';
  const todos = Object.values(estado.perfis).sort((a, b) => (a.banida - b.banida) || a.nome.localeCompare(b.nome, 'pt-BR'));
  $('#adm-membros').innerHTML = todos.map((p) => {
    const souEu = p.id === estado.uid;
    const botoes = souEu ? '' :
      (p.banida ? `<button type="button" class="btn pequeno" data-adm="desbanir" data-uid="${p.id}">Desbanir</button>` :
        `<button type="button" class="btn pequeno link" data-adm="admin" data-uid="${p.id}">${p.admin ? 'Tirar admin' : 'Tornar admin'}</button>` +
        (p.admin ? '' : `<button type="button" class="btn pequeno perigo" data-adm="banir" data-uid="${p.id}">Banir</button>`));
    return `<div class="adm-linha${p.banida ? ' banida' : ''}">${htmlAvatar(p, 'mini')}<span class="nome">${esc(p.nome)}<small>@${esc(p.usuario)}${souEu ? ' (você)' : ''}</small></span>
      ${p.admin ? '<span class="selo">ADMIN</span>' : ''}${p.banida ? '<span class="selo ban">BANIDO</span>' : ''}${botoes}</div>`;
  }).join('');
}
$('#adm-membros').addEventListener('click', (e) => {
  const b = e.target.closest('[data-adm]');
  if (!b) return;
  const uid = b.dataset.uid;
  const p = perfil(uid);
  if (b.dataset.adm === 'banir') banir(uid);
  if (b.dataset.adm === 'desbanir') enviar({ t: 'desbanir', uid });
  if (b.dataset.adm === 'admin') {
    if (p.admin || confirm(`Tornar ${p.nome} administrador(a)? Ela(e) vai poder banir pessoas e apagar qualquer mensagem.`)) enviar({ t: 'admin', uid, admin: !p.admin });
  }
});
$('#adm-copiar').addEventListener('click', () => {
  const link = `${location.origin}/?convite=${estado.convite}`;
  navigator.clipboard?.writeText(link).then(() => aviso('Link de convite copiado: ' + link), () => prompt('Copie o link:', link));
});
$('#adm-backup').addEventListener('click', async () => {
  try {
    const r = await fetch('/api/backup', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'falhou');
    const nome = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || 'resencord-backup.json.gz';
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { aviso('Não deu pra baixar o backup: ' + e.message); }
});
$('#adm-novo').addEventListener('click', () => {
  if (confirm('Gerar um código de convite novo? O código atual para de funcionar pra quem ainda não criou conta.')) enviar({ t: 'novo-convite' });
});

// ------------------------------------------------------------------ controles do filtro de ruído
$('#rng-portao').addEventListener('input', (e) => { cfg.portao = Number(e.target.value); salvarPortao(); });
$('#rng-supressao').addEventListener('input', (e) => { cfg.supressao = Number(e.target.value); salvarSupressao(); });
$('#sel-modo-ruido').addEventListener('change', async (e) => {
  cfg.modoRuido = e.target.value;
  salvarModoRuido();
  // escolheu a IA com o microfone já aberto e ela ainda não estava montada: remonta o microfone
  if (cfg.modoRuido === 'ia' && voz.mic?.extra && !voz.mic.extra.supIA) trocarMic();
});
$('#rng-forca-ia').addEventListener('input', (e) => { cfg.forcaIA = Number(e.target.value); salvarModoRuido(); });
$('#chk-ouvir-mic').addEventListener('change', () => { if (testeMic) iniciarTesteMic(); });
$('#chk-portao-auto').addEventListener('change', (e) => { cfg.portaoAuto = e.target.checked; salvarPortao(); });
$('#chk-anticlique').addEventListener('change', (e) => { cfg.antiClique = e.target.checked; salvarPortao(); });

// atalhos dentro da janela do Resencord: Ctrl+Shift+M muta, Ctrl+Shift+D ensurdece
// (os globais, que funcionam dentro do jogo, são configuráveis: novidades.js → atalhos globais)
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.repeat) return;
  if (document.querySelector('.linha-atalho.gravando')) return;
  if (e.key.toLowerCase() === 'm') { e.preventDefault(); alternarMudo(); }
  if (e.key.toLowerCase() === 'd') { e.preventDefault(); alternarSurdo(); }
});

window.addEventListener('beforeunload', () => { if (voz.canal) enviar({ t: 'voz-sair' }); });
// iniciar() é chamado no fim do extras.js, depois que tudo carregou

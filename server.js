'use strict';
/*
 * Resencord — servidor de chat + voz + tela para grupos pequenos.
 * Sem dependências: só precisa do Node.js 18 ou mais novo.
 *
 *   node server.js
 *
 * Configuração por variáveis de ambiente (todas opcionais):
 *   PORT            porta HTTP (padrão 3000)
 *   HOST            endereço pra escutar (padrão: todos; o instalador usa 127.0.0.1 atrás do Caddy)
 *   CODIGO_CONVITE  código pedido para criar conta; se vazio, qualquer um com o link cria conta
 *   NOME_SERVIDOR   nome que aparece no topo (padrão "Resencord")
 *   CANAIS_TEXTO    lista separada por vírgula (padrão "geral,jogos,memes")
 *   CANAIS_VOZ      lista separada por vírgula (padrão "Sala 1,Sala 2")
 *   TURN_URL        um ou mais servidores TURN separados por vírgula
 *   TURN_USUARIO    usuário do TURN
 *   TURN_SENHA      senha do TURN
 *   LINK_APP        link do instalador do app de Windows (vazio = esconde o botão)
 *   DATA_DIR        pasta onde ficam contas, histórico e arquivos (padrão ./data)
 *   BACKUP_URL      (opcional) endereço com permissão de escrita (ex: link pré-autenticado de um bucket
 *                   do Oracle Object Storage terminando em /o/) pra mandar o backup diário pra fora da VM
 *   PREVIAS         "0" desliga as prévias de links
 *   ESPERAR_CALL    "1" faz o atualizador esperar a call acabar (padrão: atualiza na hora e todo mundo volta sozinho pra call)
 *   KLIPY_KEY       (opcional) chave da API de GIFs da KLIPY (grátis em klipy.com/developers). Também dá pra colar
 *                   em Configurações → Administração → GIFs, sem mexer no servidor.
 *   GIPHY_KEY       (opcional) chave da API do GIPHY, alternativa à KLIPY
 *
 * Comandos de administração (rode com o servidor PARADO):
 *   node server.js --listar-contas
 *   node server.js --resetar-senha <usuario> <nova-senha>
 *   node server.js --tornar-admin <usuario> | --remover-admin <usuario> | --desbanir <usuario>
 *   node server.js --apagar-conta <usuario>
 *   node server.js --backup                      (cria um backup agora)
 *   node server.js --restaurar <arquivo.json.gz> (volta um backup)
 */

const http = require('http');
const https = require('https');
const net = require('net');
const dns = require('dns');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------- config
const PORT = Number(process.env.PORT) || 3000;
const CODIGO_CONVITE = process.env.CODIGO_CONVITE || '';
const NOME_SERVIDOR = process.env.NOME_SERVIDOR || 'Resencord';
const LINK_APP = process.env.LINK_APP ?? 'https://github.com/FogzDEV/resencord/releases/latest/download/Resencord-Setup.exe';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD = 50 * 1024 * 1024;
const MAX_SOM = 2 * 1024 * 1024;
const MAX_WS_MSG = 1024 * 1024;
const HISTORICO_MAX = 3000;
const HISTORICO_ENVIO = 150;
const SESSAO_DIAS = 180;
const BACKUPS_GUARDADOS = 14;

const slug = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'canal';
const lista = (v, padrao) => (v || padrao).split(',').map((s) => s.trim()).filter(Boolean);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const normalizar = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const canais = {
  texto: lista(process.env.CANAIS_TEXTO, 'geral,jogos,memes').map((n) => ({ id: 't-' + slug(n), nome: slug(n) })),
  voz: lista(process.env.CANAIS_VOZ, 'Sala 1,Sala 2').map((n) => ({ id: 'v-' + slug(n), nome: n })),
};
// canais que guardam mensagens: os de texto e o chat de cada sala de voz (as DMs entram sob demanda)
const CANAIS_FIXOS = new Set([...canais.texto, ...canais.voz].map((c) => c.id));

const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
if (process.env.TURN_URL) {
  ice.push({ urls: lista(process.env.TURN_URL, ''), username: process.env.TURN_USUARIO || '', credential: process.env.TURN_SENHA || '' });
}

const CORES = ['#5865f2', '#eb459e', '#3ba55c', '#faa61a', '#ed4245', '#f47b67', '#00b0f4', '#9b84ec', '#e67e22', '#1abc9c', '#57f287', '#fee75c'];
const RE_COR = /^#[0-9a-f]{6}$/i;
const RE_UPLOAD = /^\/uploads\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/; // imagens (fotos de perfil e imagens no chat)
const RE_ARQUIVO = /^\/uploads\/[a-f0-9]{32}\.[a-z0-9]{1,8}$/; // qualquer arquivo enviado
const RE_USUARIO = /^[a-z0-9_.]{3,20}$/;
const RE_DM = /^d-([a-f0-9]{16})-([a-f0-9]{16})$/;
const RE_YT = /^[A-Za-z0-9_-]{11}$/;

const TIPO_EXT = {
  png: 'imagem', jpg: 'imagem', gif: 'imagem', webp: 'imagem',
  mp4: 'video', webm: 'video', mov: 'video', m4v: 'video',
  mp3: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', flac: 'audio', weba: 'audio',
};
const EXT_DO_TIPO = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'weba', 'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/flac': 'flac', 'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
};

// sons que já vêm no soundboard
const SONS_PADRAO = [
  ['buzina', 'Buzina', '📯'], ['badumtss', 'Ba dum tss', '🥁'], ['trombone', 'Trombone triste', '🎺'],
  ['sino', 'Sino', '🔔'], ['aplausos', 'Aplausos', '👏'], ['grilos', 'Grilos', '🦗'],
  ['vitoria', 'Vitória', '🏆'], ['suspense', 'Suspense', '😱'],
].filter(([id]) => fs.existsSync(path.join(PUBLIC_DIR, 'sons', id + '.mp3')))
  .map(([id, nome, emoji]) => ({ id: 'p-' + id, nome, emoji, url: `/sons/${id}.mp3`, padrao: true }));

// versão = impressão digital dos arquivos do app; quando muda, os navegadores recarregam sozinhos
function calcularVersao() {
  const h = crypto.createHash('sha1');
  const arquivos = ['server.js', ...fs.readdirSync(PUBLIC_DIR).sort().map((n) => path.join('public', n))];
  for (const f of arquivos) {
    try { h.update(f); h.update(fs.readFileSync(path.join(__dirname, f))); } catch { /* pastas */ }
  }
  return h.digest('hex').slice(0, 12);
}
const VERSAO = calcularVersao();

// ---------------------------------------------------------------- persistência (arquivos JSON)
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function arquivoJSON(nome, padrao) {
  const caminho = path.join(DATA_DIR, nome);
  let dados = padrao;
  try { dados = JSON.parse(fs.readFileSync(caminho, 'utf8')); } catch { /* primeira vez */ }
  let timer = null;
  const arq = {
    nome,
    dados,
    salvarAgora() {
      clearTimeout(timer);
      timer = null;
      const tmp = caminho + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(arq.dados));
      fs.renameSync(tmp, caminho);
    },
    salvar() {
      if (timer) return;
      timer = setTimeout(() => { try { arq.salvarAgora(); } catch (e) { console.error(`Erro salvando ${nome}:`, e.message); } }, 800);
    },
    pendente: () => !!timer,
  };
  return arq;
}

const arqMensagens = arquivoJSON('mensagens.json', {});
const arqContas = arquivoJSON('contas.json', { contas: {} });
const arqSessoes = arquivoJSON('sessoes.json', {});
const arqConfig = arquivoJSON('config.json', {});
const arqLidas = arquivoJSON('lidas.json', {});
const arqSons = arquivoJSON('sons.json', { lista: [] });
const arqLembretes = arquivoJSON('lembretes.json', { lista: [] });
// chaves de API coladas pelo admin (ex: GIFs). Ficam só na VM: NÃO entram no backup baixável
const arqSegredos = arquivoJSON('segredos.json', {});
const TODOS_ARQUIVOS = [arqMensagens, arqContas, arqSessoes, arqConfig, arqLidas, arqSons, arqLembretes, arqSegredos];
const ARQUIVOS_BACKUP = [arqMensagens, arqContas, arqConfig, arqLidas, arqSons, arqLembretes];
const mensagens = arqMensagens.dados;
const contas = arqContas.dados.contas;
const sessoes = arqSessoes.dados;
for (const id of CANAIS_FIXOS) if (!Array.isArray(mensagens[id])) mensagens[id] = [];
const convite = () => (typeof arqConfig.dados.convite === 'string' ? arqConfig.dados.convite : CODIGO_CONVITE);

// sem nenhum administrador (servidor novo ou atualizado): a conta mais antiga vira administradora
function garantirAdmin() {
  const ativas = Object.values(contas).filter((c) => !c.banida);
  if (ativas.length && !ativas.some((c) => c.admin)) {
    const maisAntiga = ativas.sort((a, b) => a.criado - b.criado)[0];
    maisAntiga.admin = true;
    arqContas.salvar();
    console.log(`Administrador(a): ${maisAntiga.usuario}`);
  }
}

// ---------------------------------------------------------------- backup
const hojeISO = () => new Date().toISOString().slice(0, 10);
function montarBackup() {
  const arquivos = {};
  for (const a of ARQUIVOS_BACKUP) arquivos[a.nome] = a.dados;
  return zlib.gzipSync(JSON.stringify({ resencord: 1, criado: Date.now(), versao: VERSAO, arquivos }));
}
function fazerBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const nome = `resencord-${hojeISO()}.json.gz`;
  const dados = montarBackup();
  fs.writeFileSync(path.join(BACKUP_DIR, nome), dados);
  const antigos = fs.readdirSync(BACKUP_DIR).filter((n) => /^resencord-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n)).sort();
  for (const n of antigos.slice(0, Math.max(0, antigos.length - BACKUPS_GUARDADOS))) fs.unlinkSync(path.join(BACKUP_DIR, n));
  arqConfig.dados.ultimoBackup = Date.now();
  arqConfig.salvar();
  console.log(`Backup criado: ${nome} (${Math.round(dados.length / 1024)} KB)`);
  if (process.env.BACKUP_URL) enviarBackupFora(nome, dados);
  return nome;
}
function enviarBackupFora(nome, dados) {
  let url;
  try { url = new URL(process.env.BACKUP_URL.replace(/\/?$/, '/') + nome); } catch { return console.error('BACKUP_URL inválida'); }
  const req = https.request(url, { method: 'PUT', headers: { 'Content-Type': 'application/gzip', 'Content-Length': dados.length }, timeout: 60e3 }, (res) => {
    res.resume();
    if (res.statusCode >= 300) console.error(`Backup externo falhou: HTTP ${res.statusCode}`);
    else console.log('Backup externo enviado.');
  });
  req.on('error', (e) => console.error('Backup externo falhou:', e.message));
  req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
  req.end(dados);
}

// ---------------------------------------------------------------- contas e sessões
const hashSenha = (senha, sal) => new Promise((ok, erro) =>
  crypto.scrypt(senha, sal, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? erro(e) : ok(k.toString('hex')))));

async function conferirSenha(conta, senha) {
  const h = Buffer.from(await hashSenha(senha, conta.sal), 'hex');
  const esperado = Buffer.from(conta.hash, 'hex');
  return h.length === esperado.length && crypto.timingSafeEqual(h, esperado);
}
async function definirSenha(conta, senha) {
  conta.sal = crypto.randomBytes(16).toString('hex');
  conta.hash = await hashSenha(senha, conta.sal);
}
const contaPorUsuario = (u) => Object.values(contas).find((c) => c.usuario === u);

// ---- recuperar senha (sem e-mail)
// 1) código de recuperação pessoal: 16 letras/números que a pessoa guarda; com ele troca a senha sozinha.
//    Fica guardado só o hash. Usou, ganha outro na hora (cada código vale uma vez).
// 2) link de nova senha gerado por um admin: vale 24 h e uma vez só; o admin manda pra pessoa (WhatsApp etc.).
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I/L pra não confundir
const hashCodigo = (c) => crypto.createHash('sha256').update('resencord-rec:' + c).digest('hex');
const normalizarCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function novoCodigoRecuperacao(conta) {
  let c = '';
  const bytes = crypto.randomBytes(16);
  for (let i = 0; i < 16; i++) c += ALFABETO_CODIGO[bytes[i] % ALFABETO_CODIGO.length];
  conta.recuperacao = { hash: hashCodigo(c), criado: Date.now() };
  return c.match(/.{4}/g).join('-');
}
function codigoConfere(conta, codigo) {
  if (!conta.recuperacao) return false;
  const a = Buffer.from(hashCodigo(normalizarCodigo(codigo)), 'hex');
  const b = Buffer.from(conta.recuperacao.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const LINK_SENHA_HORAS = 24;
const hashLink = (t) => crypto.createHash('sha256').update('resencord-link:' + t).digest('hex');
function contaDoLink(tokenLink) {
  if (typeof tokenLink !== 'string' || !/^[A-Za-z0-9_-]{30,80}$/.test(tokenLink)) return null;
  const h = hashLink(tokenLink);
  return Object.values(contas).find((c) => c.linkSenha && c.linkSenha.hash === h && c.linkSenha.ate > Date.now()) || null;
}
// troca a senha por um dos caminhos de recuperação: derruba todas as sessões abertas e entra de novo
async function senhaRecuperada(conta, nova, como) {
  await definirSenha(conta, nova);
  delete conta.linkSenha;
  for (const [k, s] of Object.entries(sessoes)) if (s.uid === conta.id) delete sessoes[k];
  derrubarSessoes(conta.id);
  arqContas.salvar();
  arqSessoes.salvar();
  console.log(`[conta] @${conta.usuario} trocou a senha ${como}`);
  return criarSessao(conta);
}
const STATUS = ['online', 'ausente', 'ocupado', 'invisivel'];
const perfilPublico = (c) => ({
  id: c.id, usuario: c.usuario, nome: c.nome, cor: c.cor, avatar: c.avatar || null,
  admin: !!c.admin, banida: !!c.banida, statusTexto: c.statusTexto || '',
  // perfil completo (cartão estilo Discord)
  bio: c.bio || '', pronomes: c.pronomes || '', banner: c.banner || null, bannerCor: c.bannerCor || null,
  tema: Array.isArray(c.tema) ? c.tema : null, criado: c.criado || null,
});
const todosPerfis = () => Object.values(contas).map(perfilPublico);
const chaveSessao = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function criarSessao(conta) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessoes[chaveSessao(token)] = { uid: conta.id, criado: Date.now(), usado: Date.now() };
  arqSessoes.salvar();
  return token;
}
function contaDaSessao(token) {
  if (typeof token !== 'string' || !token) return null;
  const s = sessoes[chaveSessao(token)];
  if (!s) return null;
  const conta = contas[s.uid];
  if (!conta || conta.banida || Date.now() - s.usado > SESSAO_DIAS * 864e5) {
    delete sessoes[chaveSessao(token)];
    arqSessoes.salvar();
    return null;
  }
  if (Date.now() - s.usado > 864e5) { s.usado = Date.now(); arqSessoes.salvar(); }
  return conta;
}
const tokenDoPedido = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

// limite de tentativas de login/cadastro por IP
const tentativas = new Map();
function ipDe(req) {
  const local = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '');
  const xff = req.headers['x-forwarded-for'];
  if (local && xff) return String(xff).split(',').pop().trim();
  return req.socket.remoteAddress || '?';
}
// só tentativas que FALHARAM contam (senha errada, convite errado)
function excedeuLimite(req) {
  const t = tentativas.get(ipDe(req));
  return !!t && t.ate > Date.now() && t.n >= 10;
}
function registrarFalha(req) {
  const ip = ipDe(req);
  const agora = Date.now();
  let t = tentativas.get(ip);
  if (!t || t.ate < agora) t = { n: 0, ate: agora + 15 * 60e3 };
  t.n++;
  tentativas.set(ip, t);
}

const iguaisSeguro = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

// ---------------------------------------------------------------- comandos de administração
const args = process.argv.slice(2);
if (args.length) {
  (async () => {
    const [cmd, usuario, nova] = args;
    if (cmd === '--listar-contas') {
      const cs = Object.values(contas);
      if (!cs.length) console.log('Nenhuma conta ainda.');
      for (const c of cs) console.log(`${c.usuario.padEnd(22)} ${c.nome.padEnd(32)} criada em ${new Date(c.criado).toLocaleString('pt-BR')}${c.admin ? '  [ADMIN]' : ''}${c.banida ? '  [BANIDO]' : ''}`);
    } else if (cmd === '--resetar-senha' && usuario && nova) {
      const c = contaPorUsuario(usuario.toLowerCase());
      if (!c) { console.error('Conta não encontrada.'); process.exit(1); }
      if (nova.length < 6) { console.error('A senha precisa ter pelo menos 6 caracteres.'); process.exit(1); }
      await definirSenha(c, nova);
      for (const [k, s] of Object.entries(sessoes)) if (s.uid === c.id) delete sessoes[k];
      arqContas.salvarAgora();
      arqSessoes.salvarAgora();
      console.log(`Senha de "${c.usuario}" trocada.`);
    } else if ((cmd === '--tornar-admin' || cmd === '--remover-admin') && usuario) {
      const c = contaPorUsuario(usuario.toLowerCase());
      if (!c) { console.error('Conta não encontrada.'); process.exit(1); }
      c.admin = cmd === '--tornar-admin';
      arqContas.salvarAgora();
      console.log(`"${c.usuario}" ${c.admin ? 'agora é administrador(a)' : 'não é mais administrador(a)'}.`);
    } else if (cmd === '--desbanir' && usuario) {
      const c = contaPorUsuario(usuario.toLowerCase());
      if (!c) { console.error('Conta não encontrada.'); process.exit(1); }
      c.banida = false;
      arqContas.salvarAgora();
      console.log(`"${c.usuario}" foi desbanido(a).`);
    } else if (cmd === '--apagar-conta' && usuario) {
      const c = contaPorUsuario(usuario.toLowerCase());
      if (!c) { console.error('Conta não encontrada.'); process.exit(1); }
      delete contas[c.id];
      for (const [k, s] of Object.entries(sessoes)) if (s.uid === c.id) delete sessoes[k];
      arqContas.salvarAgora();
      arqSessoes.salvarAgora();
      console.log(`Conta "${c.usuario}" apagada (as mensagens antigas continuam no histórico).`);
    } else if (cmd === '--backup') {
      const nome = fazerBackup();
      arqConfig.salvarAgora();
      console.log(`Salvo em ${path.join(BACKUP_DIR, nome)}`);
    } else if (cmd === '--restaurar' && usuario) {
      let pacote;
      try { pacote = JSON.parse(zlib.gunzipSync(fs.readFileSync(usuario)).toString('utf8')); } catch (e) { console.error('Não consegui ler o backup:', e.message); process.exit(1); }
      if (!pacote || pacote.resencord !== 1 || typeof pacote.arquivos !== 'object') { console.error('Esse arquivo não é um backup do Resencord.'); process.exit(1); }
      const guarda = path.join(BACKUP_DIR, 'antes-de-restaurar-' + Date.now());
      fs.mkdirSync(guarda, { recursive: true });
      for (const a of ARQUIVOS_BACKUP) {
        const atual = path.join(DATA_DIR, a.nome);
        if (fs.existsSync(atual)) fs.copyFileSync(atual, path.join(guarda, a.nome));
        if (pacote.arquivos[a.nome] !== undefined) fs.writeFileSync(atual, JSON.stringify(pacote.arquivos[a.nome]));
      }
      console.log(`Backup de ${new Date(pacote.criado).toLocaleString('pt-BR')} restaurado. Os dados de antes ficaram em ${guarda}`);
    } else {
      console.log('Uso:\n  node server.js --listar-contas\n  node server.js --resetar-senha <usuario> <nova-senha>\n  node server.js --tornar-admin <usuario>\n  node server.js --remover-admin <usuario>\n  node server.js --desbanir <usuario>\n  node server.js --apagar-conta <usuario>\n  node server.js --backup\n  node server.js --restaurar <arquivo.json.gz>');
      process.exit(1);
    }
    process.exit(0);
  })();
  return;
}
garantirAdmin();
// "não lidas" começam a contar a partir daqui pra quem já tinha conta antes desse recurso existir
if (!arqConfig.dados.inicioLidas) { arqConfig.dados.inicioLidas = Date.now(); arqConfig.salvar(); }
setInterval(() => { const agora = Date.now(); for (const [ip, t] of tentativas) if (t.ate < agora) tentativas.delete(ip); }, 60e3).unref();

// ---------------------------------------------------------------- estado em memória
/** conexões autenticadas: cid -> { cid, uid, conn, voz, mudo, surdo, tela, ausente, jogo } */
const conectados = new Map();
/** assistir junto: canal de voz -> { video, titulo, tocando, pos, ts, por } */
const assistindo = new Map();

// presença: quem aparece online, com qual status e o que está jogando (invisível não aparece)
function online() {
  const porConta = new Map();
  for (const c of conectados.values()) {
    const p = porConta.get(c.uid) || { todasAusentes: true, jogo: null };
    if (!c.ausente) p.todasAusentes = false;
    if (c.jogo && !p.jogo) p.jogo = c.jogo;
    porConta.set(c.uid, p);
  }
  const res = [];
  for (const [uid, p] of porConta) {
    const conta = contas[uid];
    if (!conta) continue;
    const escolhido = conta.status || 'online';
    if (escolhido === 'invisivel') continue;
    const item = { uid, status: escolhido === 'online' && p.todasAusentes ? 'ausente' : escolhido };
    if (p.jogo) item.jogo = p.jogo;
    res.push(item);
  }
  return res;
}
const avisarPresenca = () => transmitir({ t: 'online', online: online() });
function derrubarConta(uid, msg) {
  for (const c of conectados.values()) {
    if (c.uid === uid) {
      c.conn.send(JSON.stringify({ t: 'erro', codigo: 'sessao', msg }));
      c.conn.close();
    }
  }
}
function estadoVoz() {
  const voz = {};
  for (const c of canais.voz) voz[c.id] = [];
  for (const c of conectados.values()) {
    if (c.voz && voz[c.voz]) voz[c.voz].push({ id: c.cid, uid: c.uid, mudo: c.mudo, surdo: c.surdo, tela: c.tela });
  }
  return voz;
}
function transmitir(obj, excetoCid) {
  const s = JSON.stringify(obj);
  for (const c of conectados.values()) if (c.cid !== excetoCid) c.conn.send(s);
}
function transmitirSala(canalVoz, obj) {
  const s = JSON.stringify(obj);
  for (const c of conectados.values()) if (c.voz === canalVoz) c.conn.send(s);
}

// ---- canais de mensagem: texto, chat das salas de voz e DMs (conversa entre duas contas)
const ehDM = (id) => typeof id === 'string' && RE_DM.test(id);
const membrosDM = (id) => { const m = RE_DM.exec(id); return m ? [m[1], m[2]] : []; };
const idDM = (a, b) => 'd-' + [a, b].sort().join('-');
function podeVer(conta, canal) {
  if (CANAIS_FIXOS.has(canal)) return true;
  return ehDM(canal) && membrosDM(canal).includes(conta.id);
}
function transmitirCanal(canal, obj, excetoCid) {
  if (!ehDM(canal)) return transmitir(obj, excetoCid);
  const quem = membrosDM(canal);
  const s = JSON.stringify(obj);
  for (const c of conectados.values()) if (quem.includes(c.uid) && c.cid !== excetoCid) c.conn.send(s);
}
function canaisVisiveis(conta) {
  return [...CANAIS_FIXOS, ...Object.keys(mensagens).filter((id) => ehDM(id) && membrosDM(id).includes(conta.id))];
}

function extrairMencoes(texto) {
  const uids = new Set();
  let todos = false;
  for (const [, u] of String(texto || '').matchAll(/(?:^|[^\w@])@([a-z0-9_.]{2,20})/gi)) {
    const nome = u.toLowerCase().replace(/\.+$/, '');
    if (['todos', 'everyone', 'here', 'aqui'].includes(nome)) todos = true;
    else { const c = contaPorUsuario(nome); if (c) uids.add(c.id); }
  }
  return { mencoes: [...uids], todos };
}

function acharMsg(conta, canal, id) {
  if (!podeVer(conta, canal)) return null;
  const arr = mensagens[canal];
  return arr ? arr.find((x) => x.id === id) || null : null;
}

function limparNomeArquivo(n) {
  return str(n, 120).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim();
}
function validarArquivo(a) {
  if (!a || typeof a !== 'object' || typeof a.url !== 'string' || !RE_ARQUIVO.test(a.url)) return null;
  let tamanho;
  try { tamanho = fs.statSync(path.join(UPLOAD_DIR, path.basename(a.url))).size; } catch { return null; }
  const ext = a.url.split('.').pop();
  let tipo = TIPO_EXT[ext] || 'outro';
  if (a.voz && tipo === 'audio') tipo = 'voz';
  const res = { url: a.url, nome: limparNomeArquivo(a.nome) || 'arquivo.' + ext, tamanho, tipo };
  const d = Number(a.duracao);
  if (Number.isFinite(d) && d > 0 && d < 7200) res.duracao = Math.round(d * 10) / 10;
  return res;
}
// GIF de fora (KLIPY/GIPHY): só endereços https desses sites
const HOSTS_GIF = [/(^|\.)klipy\.(com|co)$/i, /(^|\.)giphy\.com$/i];
function urlGifOk(u) {
  if (typeof u !== 'string' || u.length > 600) return false;
  try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.port && HOSTS_GIF.some((r) => r.test(x.hostname)); } catch { return false; }
}
function validarGif(g) {
  if (!g || typeof g !== 'object' || !urlGifOk(g.url)) return null;
  const w = Math.round(Number(g.w)) || 0;
  const h = Math.round(Number(g.h)) || 0;
  const res = { url: g.url, w: Math.max(0, Math.min(w, 4000)), h: Math.max(0, Math.min(h, 4000)), titulo: str(g.titulo, 100).trim() };
  if (urlGifOk(g.previa)) res.previa = g.previa;
  if (urlGifOk(g.mp4) && /\.mp4(\?|$)/i.test(g.mp4)) res.mp4 = g.mp4;
  return res;
}
// provedor de GIFs: chave colada no painel de admin vale mais que a do /etc/resencord.env
function provedorGif() {
  const seg = arqSegredos.dados.gif;
  if (seg && seg.chave && (seg.provedor === 'klipy' || seg.provedor === 'giphy')) return seg;
  if (process.env.KLIPY_KEY) return { provedor: 'klipy', chave: process.env.KLIPY_KEY };
  if (process.env.GIPHY_KEY) return { provedor: 'giphy', chave: process.env.GIPHY_KEY };
  return null;
}
function pegarJSON(url, ms = 7000) {
  return new Promise((ok, erro) => {
    const req = https.get(url, { timeout: ms, headers: { 'User-Agent': 'Resencord/1.0', Accept: 'application/json', 'Accept-Encoding': 'gzip' } }, (res) => {
      const partes = [];
      let total = 0;
      const fluxo = String(res.headers['content-encoding'] || '').includes('gzip') ? res.pipe(zlib.createGunzip()) : res;
      fluxo.on('data', (d) => { total += d.length; if (total > 3 * 1024 * 1024) { req.destroy(); erro(new Error('grande')); } else partes.push(d); });
      fluxo.on('end', () => {
        let corpo = null;
        try { corpo = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { /* não é JSON */ }
        if (res.statusCode !== 200) return erro(Object.assign(new Error('HTTP ' + res.statusCode), { status: res.statusCode, corpo }));
        if (!corpo) return erro(new Error('resposta inválida'));
        ok(corpo);
      });
      fluxo.on('error', erro);
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', erro);
  });
}
// tamanho preferido de cada formato da KLIPY (o "sm" é leve pra grade; o "md"/"hd" vai no chat)
function arquivoKlipy(file, tamanhos, formato) {
  for (const t of tamanhos) {
    const f = file?.[t]?.[formato];
    if (f && f.url) return { url: f.url, w: f.width || f.w || 0, h: f.height || f.h || 0 };
  }
  return null;
}
function normalizarKlipy(corpo) {
  const d = corpo?.data;
  const itens = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : Array.isArray(corpo?.results) ? corpo.results : [];
  const lista = [];
  for (const it of itens) {
    if (it.type && it.type !== 'gif') continue; // anúncios e outros tipos ficam de fora
    const file = it.file || it.files || {};
    const grande = arquivoKlipy(file, ['md', 'hd', 'sm'], 'gif') || arquivoKlipy(file, ['md', 'hd', 'sm'], 'webp');
    const pequena = arquivoKlipy(file, ['sm', 'xs', 'md'], 'webp') || arquivoKlipy(file, ['sm', 'xs', 'md'], 'gif') || grande;
    const mp4 = arquivoKlipy(file, ['md', 'hd', 'sm'], 'mp4');
    if (!grande || !urlGifOk(grande.url)) continue;
    lista.push({ id: String(it.id || it.slug || grande.url).slice(0, 80), titulo: str(it.title || '', 100), url: grande.url, previa: pequena && urlGifOk(pequena.url) ? pequena.url : grande.url, mp4: mp4 && urlGifOk(mp4.url) ? mp4.url : null, w: grande.w || pequena?.w || 0, h: grande.h || pequena?.h || 0 });
  }
  return { lista, mais: !!(d && (d.has_next ?? (itens.length >= 24))) };
}
function normalizarGiphy(corpo) {
  const lista = [];
  for (const it of Array.isArray(corpo?.data) ? corpo.data : []) {
    const im = it.images || {};
    const grande = im.downsized_medium || im.fixed_height || im.original;
    const pequena = im.fixed_width || im.fixed_width_downsampled || grande;
    if (!grande?.url || !urlGifOk(grande.url)) continue;
    const mp4 = im.fixed_height?.mp4 || im.original?.mp4;
    lista.push({ id: String(it.id).slice(0, 80), titulo: str(it.title || '', 100), url: grande.url, previa: urlGifOk(pequena?.webp) ? pequena.webp : pequena.url, mp4: urlGifOk(mp4) ? mp4 : null, w: Number(grande.width) || 0, h: Number(grande.height) || 0 });
  }
  const pg = corpo?.pagination || {};
  return { lista, mais: (pg.offset || 0) + (pg.count || 0) < (pg.total_count || 0) };
}
const cacheGif = new Map();
const limiteGif = new Map(); // uid -> { n, ate }
async function buscarGifs(conta, q, pagina) {
  const prov = provedorGif();
  if (!prov) return { erro: 'sem-chave' };
  q = str(q, 60).trim();
  pagina = Math.max(1, Math.min(20, Math.floor(Number(pagina)) || 1));
  const chave = `${prov.provedor}|${q.toLowerCase()}|${pagina}`;
  const c = cacheGif.get(chave);
  if (c && Date.now() - c.t < 10 * 60e3) return c.r;
  const lim = limiteGif.get(conta.id);
  if (lim && lim.ate > Date.now() && lim.n >= 60) return { erro: 'limite' };
  if (!lim || lim.ate < Date.now()) limiteGif.set(conta.id, { n: 1, ate: Date.now() + 60e3 }); else lim.n++;
  const POR = 30;
  const cliente = crypto.createHash('sha256').update('resencord-' + conta.id).digest('hex').slice(0, 32);
  let url;
  if (prov.provedor === 'klipy') {
    const base = `https://api.klipy.com/api/v1/${encodeURIComponent(prov.chave)}/gifs/${q ? 'search' : 'trending'}`;
    const ps = new URLSearchParams({ page: String(pagina), per_page: String(POR), customer_id: cliente, locale: 'pt_BR', content_filter: 'medium' });
    if (q) ps.set('q', q);
    url = `${base}?${ps}`;
  } else {
    const ps = new URLSearchParams({ api_key: prov.chave, limit: String(POR), offset: String((pagina - 1) * POR), rating: 'pg-13', lang: 'pt', random_id: cliente });
    if (q) ps.set('q', q);
    url = `https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}?${ps}`;
  }
  try {
    const corpo = await pegarJSON(url);
    const r = prov.provedor === 'klipy' ? normalizarKlipy(corpo) : normalizarGiphy(corpo);
    if (cacheGif.size > 300) cacheGif.delete(cacheGif.keys().next().value);
    cacheGif.set(chave, { t: Date.now(), r });
    return r;
  } catch (e) {
    console.error(`GIFs (${prov.provedor}):`, e.message);
    return { erro: e.status === 401 || e.status === 403 ? 'chave-invalida' : 'falhou' };
  }
}

// ---------------------------------------------------------------- monitor do servidor (painel de admin)
const os = require('os');
const { monitorEventLoopDelay } = require('perf_hooks');
const atrasoLoop = monitorEventLoopDelay({ resolution: 20 });
atrasoLoop.enable();
const INICIO_PROCESSO = Date.now();
const logs = [];
for (const nivel of ['log', 'warn', 'error']) {
  const original = console[nivel].bind(console);
  console[nivel] = (...args) => {
    original(...args);
    const texto = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ');
    logs.push({ ts: Date.now(), nivel, texto: texto.slice(0, 2000) });
    if (logs.length > 400) logs.splice(0, logs.length - 400);
  };
}
function lerProc(arquivo) { try { return fs.readFileSync(arquivo, 'utf8'); } catch { return ''; } }
function memoria() {
  const info = {};
  for (const l of lerProc('/proc/meminfo').split('\n')) { const m = /^(\w+):\s+(\d+)/.exec(l); if (m) info[m[1]] = Number(m[2]) * 1024; }
  const total = info.MemTotal || os.totalmem();
  const livre = info.MemAvailable ?? os.freemem();
  return { total, usada: total - livre, swapTotal: info.SwapTotal || 0, swapUsada: (info.SwapTotal || 0) - (info.SwapFree || 0) };
}
function bytesRede() {
  let rx = 0;
  let tx = 0;
  for (const l of lerProc('/proc/net/dev').split('\n').slice(2)) {
    const [nome, resto] = l.split(':');
    if (!resto || /^\s*lo$/.test(nome)) continue;
    const c = resto.trim().split(/\s+/).map(Number);
    rx += c[0] || 0;
    tx += c[8] || 0;
  }
  return { rx, tx };
}
const amostras = [];
let cpuAntes = os.cpus().map((c) => c.times);
let procAntes = process.cpuUsage();
let redeAntes = { ...bytesRede(), t: Date.now() };
function amostrar() {
  const agora = os.cpus().map((c) => c.times);
  let ocupado = 0;
  let total = 0;
  agora.forEach((t, i) => {
    const a = cpuAntes[i] || t;
    const tot = (t.user + t.nice + t.sys + t.idle + t.irq) - (a.user + a.nice + a.sys + a.idle + a.irq);
    total += tot;
    ocupado += tot - (t.idle - a.idle);
  });
  cpuAntes = agora;
  const proc = process.cpuUsage(procAntes);
  procAntes = process.cpuUsage();
  const rede = { ...bytesRede(), t: Date.now() };
  const dt = Math.max(0.5, (rede.t - redeAntes.t) / 1000);
  const mem = memoria();
  amostras.push({
    t: Date.now(),
    cpu: total ? Math.round((ocupado / total) * 1000) / 10 : 0,
    cpuApp: Math.round(((proc.user + proc.system) / 1000 / (dt * 1000)) * 1000 / os.cpus().length) / 10,
    mem: mem.usada,
    rx: Math.max(0, (rede.rx - redeAntes.rx) / dt),
    tx: Math.max(0, (rede.tx - redeAntes.tx) / dt),
    // o histograma conta o próprio intervalo de medida (20 ms): o atraso de verdade é o que passa disso
    loop: Math.max(0, Math.round((atrasoLoop.mean / 1e6 - 20) * 100) / 100),
  });
  redeAntes = rede;
  atrasoLoop.reset();
  if (amostras.length > 150) amostras.shift();
}
setInterval(amostrar, 2000).unref();
let tamanhoDados = { t: 0 };
function medirDados() {
  if (Date.now() - tamanhoDados.t < 5 * 60e3) return;
  const pasta = (dir, filtro = () => true) => {
    let n = 0;
    let bytes = 0;
    try { for (const f of fs.readdirSync(dir)) { if (!filtro(f)) continue; try { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { n++; bytes += st.size; } } catch { /* sumiu */ } } } catch { /* sem pasta */ }
    return { n, bytes };
  };
  tamanhoDados = { t: Date.now(), uploads: pasta(UPLOAD_DIR), backups: pasta(BACKUP_DIR), json: pasta(DATA_DIR, (f) => f.endsWith('.json')) };
}
function relatorioMonitor() {
  medirDados();
  const mem = memoria();
  let disco = null;
  try { const st = fs.statfsSync(DATA_DIR); disco = { total: st.blocks * st.bsize, livre: st.bavail * st.bsize }; } catch { /* Node antigo */ }
  const pm = process.memoryUsage();
  const salas = canais.voz.map((c) => {
    const quem = [...conectados.values()].filter((x) => x.voz === c.id);
    return { nome: c.nome, pessoas: quem.map((x) => contas[x.uid]?.nome || '?'), telas: quem.filter((x) => x.tela).length, assistindo: assistindo.has(c.id) };
  });
  let totalMsgs = 0;
  let dms = 0;
  for (const [id, arr] of Object.entries(mensagens)) { totalMsgs += arr.length; if (RE_DM.test(id)) dms++; }
  const lista = Object.values(contas);
  return {
    agora: Date.now(),
    sistema: { host: os.hostname(), so: `${os.type()} ${os.release()}`, arq: os.arch(), nucleos: os.cpus().length, modeloCpu: os.cpus()[0]?.model || '', uptime: os.uptime(), carga: os.loadavg(), mem, disco },
    app: { versao: VERSAO, node: process.version, inicio: INICIO_PROCESSO, rss: pm.rss, heap: pm.heapUsed, heapTotal: pm.heapTotal, pid: process.pid },
    uso: {
      contas: lista.length, banidas: lista.filter((c) => c.banida).length, admins: lista.filter((c) => c.admin).length,
      online: online().length, conexoes: conectados.size, sockets: conexoes.size, emVoz: [...conectados.values()].filter((x) => x.voz).length,
      salas, mensagens: totalMsgs, dms, canais: canais.texto.length + canais.voz.length, sons: listaSons().length,
      lembretes: arqLembretes.dados.lista.length, sessoes: Object.keys(sessoes).length,
    },
    dados: { ...tamanhoDados, ultimoBackup: arqConfig.dados.ultimoBackup || null, backupFora: !!process.env.BACKUP_URL },
    config: { turn: !!process.env.TURN_URL, gifs: provedorGif()?.provedor || null, convite: !!convite(), previas: process.env.PREVIAS !== '0' },
    amostras,
    logs: logs.slice(-200),
  };
}

function validarEnquete(e) {
  if (!e || typeof e !== 'object') return null;
  const pergunta = str(e.pergunta, 200).trim();
  const opcoes = (Array.isArray(e.opcoes) ? e.opcoes : []).map((o) => str(o, 80).trim()).filter(Boolean).slice(0, 10);
  if (!pergunta || opcoes.length < 2) return null;
  return { pergunta, opcoes: opcoes.map((texto) => ({ texto, votos: [] })), multipla: !!e.multipla, encerrada: false };
}
function validarEvento(e, uid) {
  if (!e || typeof e !== 'object') return null;
  const texto = str(e.texto, 120).trim();
  const quando = Number(e.quando);
  if (!texto || !Number.isFinite(quando) || quando < Date.now() + 20e3 || quando > Date.now() + 90 * 864e5) return null;
  return { texto, quando, vao: [uid], disparado: false };
}

function publicar(msg) {
  const arr = (mensagens[msg.canal] ||= []);
  arr.push(msg);
  if (arr.length > HISTORICO_MAX) arr.splice(0, arr.length - HISTORICO_MAX);
  arqMensagens.salvar();
  transmitirCanal(msg.canal, { t: 'msg', msg });
  if (msg.evento) {
    arqLembretes.dados.lista.push({ canal: msg.canal, id: msg.id, quando: msg.evento.quando });
    arqLembretes.salvar();
  }
  if (msg.texto) gerarPrevia(msg).catch(() => {});
}
const novoId = () => crypto.randomBytes(6).toString('hex');
function msgDoBot(canal, texto, extra = {}) {
  return { id: novoId(), canal, uid: null, bot: true, autor: 'Resencord', cor: '#5865f2', texto, ts: Date.now(), ...extra };
}

// ---- eventos marcados: na hora, o bot avisa no canal
setInterval(() => {
  const agora = Date.now();
  const lista = arqLembretes.dados.lista;
  const vencidos = lista.filter((l) => l.quando <= agora);
  if (!vencidos.length) return;
  arqLembretes.dados.lista = lista.filter((l) => l.quando > agora);
  arqLembretes.salvar();
  for (const l of vencidos) {
    const orig = (mensagens[l.canal] || []).find((x) => x.id === l.id);
    if (!orig || !orig.evento || orig.evento.disparado) continue;
    orig.evento.disparado = true;
    arqMensagens.salvar();
    transmitirCanal(l.canal, { t: 'evento', canal: l.canal, id: orig.id, evento: orig.evento });
    const quem = orig.evento.vao.map((uid) => contas[uid]?.usuario).filter(Boolean);
    const texto = `⏰ Chegou a hora: **${orig.evento.texto}**` + (ehDM(l.canal) ? '' : ' @todos') +
      (quem.length > 1 ? `\nConfirmaram: ${quem.map((u) => '@' + u).join(' ')}` : '');
    publicar(msgDoBot(l.canal, texto, {
      ...extrairMencoes(texto),
      resposta: { id: orig.id, uid: orig.uid, autor: orig.autor, texto: '📅 ' + orig.evento.texto },
    }));
  }
}, 5000).unref();

// ---- prévias de links (com proteção pra não acessar a rede interna da VM)
const PREVIAS = process.env.PREVIAS !== '0';
function ipPrivado(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:')) return ipPrivado(x.slice(7));
  return x === '::' || x === '::1' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('ff');
}
function lookupSeguro(host, opcoes, cb) {
  if (typeof opcoes === 'function') { cb = opcoes; opcoes = {}; }
  dns.lookup(host, { all: true }, (err, enderecos) => {
    if (err) return cb(err);
    if (!enderecos.length || enderecos.some((e) => ipPrivado(e.address))) return cb(new Error('endereço bloqueado'));
    if (opcoes && opcoes.all) return cb(null, enderecos);
    cb(null, enderecos[0].address, enderecos[0].family);
  });
}
function baixar(url, max = 600 * 1024, redirecionamentos = 3) {
  return new Promise((ok, erro) => {
    let u;
    try { u = new URL(url); } catch { return erro(new Error('url')); }
    if (!/^https?:$/.test(u.protocol) || (u.port && !['80', '443'].includes(u.port))) return erro(new Error('url'));
    if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && ipPrivado(u.hostname.replace(/^\[|\]$/g, ''))) return erro(new Error('endereço bloqueado'));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, {
      lookup: lookupSeguro, timeout: 6000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ResencordBot/1.0)', Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5', 'Accept-Encoding': 'gzip, deflate, br', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.6' },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (!redirecionamentos) return erro(new Error('redirecionamentos'));
        return baixar(new URL(res.headers.location, u).href, max, redirecionamentos - 1).then(ok, erro);
      }
      if (res.statusCode !== 200) { res.resume(); return erro(new Error('HTTP ' + res.statusCode)); }
      const tipo = String(res.headers['content-type'] || '');
      if (!/text\/html|application\/(xhtml\+xml|json)/i.test(tipo)) { res.destroy(); return ok({ url: u.href, tipo, corpo: Buffer.alloc(0) }); }
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      const fluxo = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const partes = [];
      let total = 0;
      let fim = false;
      const terminar = () => { if (fim) return; fim = true; ok({ url: u.href, tipo, corpo: Buffer.concat(partes) }); };
      fluxo.on('data', (d) => { if (fim) return; partes.push(d); total += d.length; if (total >= max) { terminar(); res.destroy(); } });
      fluxo.on('end', terminar);
      fluxo.on('error', () => (partes.length ? terminar() : erro(new Error('leitura'))));
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', erro);
    // tempo máximo total (um site lento de propósito não segura a conexão)
    setTimeout(() => req.destroy(new Error('tempo esgotado')), 10000).unref();
  });
}
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const desescapar = (s) => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (t, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); try { return String.fromCodePoint(n); } catch { return t; } }
  return ENTIDADES[e.toLowerCase()] ?? t;
}).replace(/\s+/g, ' ').trim();
function idYoutube(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^(www|m|music)\./, '');
    let id = null;
    if (h === 'youtu.be') id = u.pathname.slice(1, 12);
    else if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else { const m = /^\/(shorts|embed|live|v)\/([^/?#]{11})/.exec(u.pathname); if (m) id = m[2]; }
    }
    return id && RE_YT.test(id) ? id : null;
  } catch { return null; }
}
const RE_LINK = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"'*]/;
async function previaDe(url) {
  const yt = idYoutube(url);
  if (yt) {
    let titulo = '';
    let autor = '';
    try {
      const r = await baixar('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + yt));
      const j = JSON.parse(r.corpo.toString('utf8'));
      titulo = str(j.title, 200);
      autor = str(j.author_name, 100);
    } catch { /* sem título */ }
    return { tipo: 'youtube', video: yt, titulo, autor, url };
  }
  const r = await baixar(url);
  if (/^image\/(png|jpeg|gif|webp)/i.test(r.tipo) && r.url.startsWith('https:')) return { tipo: 'imagem', url, imagem: r.url };
  if (!r.corpo.length) return null;
  let html = r.corpo.toString('utf8');
  const cs = /<meta[^>]+charset=["']?([\w-]+)/i.exec(html)?.[1] || /charset=([\w-]+)/i.exec(r.tipo)?.[1];
  if (cs && !/utf-?8/i.test(cs)) { try { html = new TextDecoder(cs).decode(r.corpo); } catch { /* fica utf-8 */ } }
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const at = {};
    for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) at[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5];
    const chave = (at.property || at.name || '').toLowerCase();
    if (chave && at.content && !(chave in meta)) meta[chave] = desescapar(at.content);
  }
  const titulo = meta['og:title'] || meta['twitter:title'] || desescapar(/<title[^>]*>([^<]{1,300})/i.exec(html)?.[1] || '');
  const descricao = meta['og:description'] || meta['twitter:description'] || meta.description || '';
  let imagem = meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || '';
  try { imagem = imagem ? new URL(imagem, r.url).href : ''; } catch { imagem = ''; }
  if (!imagem.startsWith('https:')) imagem = '';
  if (!titulo && !imagem) return null;
  const cor = /^#[0-9a-f]{6}$/i.test(meta['theme-color'] || '') ? meta['theme-color'] : null;
  return {
    tipo: 'pagina', url, site: str(meta['og:site_name'] || new URL(r.url).hostname.replace(/^www\./, ''), 80),
    titulo: str(titulo, 200), descricao: str(descricao, 300), imagem, cor, grande: meta['twitter:card'] === 'summary_large_image',
  };
}
async function gerarPrevia(msg) {
  if (!PREVIAS) return;
  const url = RE_LINK.exec(msg.texto)?.[0];
  if (!url || new RegExp('<' + url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '>').test(msg.texto)) return;
  const previa = await previaDe(url).catch(() => null);
  if (!previa) return;
  const x = (mensagens[msg.canal] || []).find((y) => y.id === msg.id);
  if (!x || RE_LINK.exec(x.texto)?.[0] !== url) return;
  x.previa = previa;
  arqMensagens.salvar();
  transmitirCanal(msg.canal, { t: 'previa', canal: msg.canal, id: msg.id, previa });
}

// ---- soundboard
const listaSons = () => [...SONS_PADRAO, ...arqSons.dados.lista];
const avisarSons = () => transmitir({ t: 'sons', sons: listaSons() });

// ---- assistir junto
const MAX_FILA = 200;
const RE_LISTA_YT = /^[A-Za-z0-9_-]{10,64}$/;
function estadoAssistir(canal) {
  const s = assistindo.get(canal);
  if (!s) return null;
  const { buscandoTitulos, ...r } = s;
  return { ...r, fila: s.fila.map(({ video, titulo, por }) => ({ video, titulo, por })) };
}
// títulos dos vídeos (oEmbed), com cache pra não perguntar de novo a cada playlist
const titulosYT = new Map();
async function tituloYT(video) {
  if (titulosYT.has(video)) return titulosYT.get(video);
  let titulo = '';
  try { titulo = (await previaDe('https://www.youtube.com/watch?v=' + video))?.titulo || ''; } catch { /* sem título */ }
  if (titulosYT.size > 3000) titulosYT.delete(titulosYT.keys().next().value);
  if (titulo) titulosYT.set(video, titulo);
  return titulo;
}
// preenche os títulos que faltam (o atual e os primeiros da fila), avisando a sala no fim
async function completarTitulos(canal) {
  const s = assistindo.get(canal);
  if (!s || s.buscandoTitulos) return;
  s.buscandoTitulos = true;
  try {
    let mudou = false;
    for (let volta = 0; volta < 60; volta++) {
      const atual = assistindo.get(canal);
      if (atual !== s) return;
      const alvo = !s.titulo ? s : s.fila.slice(0, 50).find((f) => !f.titulo && !f.semTitulo);
      if (!alvo) break;
      const t = await tituloYT(alvo.video);
      if (t) { alvo.titulo = t; mudou = true; } else if (alvo === s) { s.titulo = 'YouTube'; } else alvo.semTitulo = true;
      if (mudou && volta % 10 === 9) { transmitirSala(canal, { t: 'assistir', canal, estado: estadoAssistir(canal), agora: Date.now() }); mudou = false; }
    }
    if (mudou) transmitirSala(canal, { t: 'assistir', canal, estado: estadoAssistir(canal), agora: Date.now() });
  } finally { s.buscandoTitulos = false; }
}
// plano B quando o navegador não conseguiu ler a playlist: pega os ids na página da playlist
async function videosDaPlaylist(lista) {
  const r = await baixar('https://www.youtube.com/playlist?list=' + encodeURIComponent(lista), 4 * 1024 * 1024);
  const html = r.corpo.toString('utf8');
  const ids = [];
  for (const m of html.matchAll(/"playlistVideoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g)) if (!ids.includes(m[1])) ids.push(m[1]);
  if (!ids.length) for (const m of html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)) if (!ids.includes(m[1])) ids.push(m[1]);
  const titulo = desescapar(/<meta property="og:title" content="([^"]*)"/.exec(html)?.[1] || '').slice(0, 200);
  return { ids: ids.slice(0, MAX_FILA), titulo };
}
function videosValidos(lista) {
  if (!Array.isArray(lista)) return [];
  const vistos = new Set();
  return lista.filter((v) => typeof v === 'string' && RE_YT.test(v) && !vistos.has(v) && vistos.add(v)).slice(0, MAX_FILA);
}
function limparSalasVazias() {
  const ocupadas = new Set([...conectados.values()].map((c) => c.voz).filter(Boolean));
  for (const canal of assistindo.keys()) if (!ocupadas.has(canal)) assistindo.delete(canal);
}

// ---------------------------------------------------------------- websocket mínimo (RFC 6455)
class Conexao {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.fragmentos = null;
    this.vivo = true;
    this.fechado = false;
    this.onmessage = () => {};
    this.onclose = () => {};
    socket.on('data', (d) => this._dados(d));
    socket.on('close', () => this._fim());
    socket.on('error', () => this._fim());
  }
  _fim() {
    if (this.fechado) return;
    this.fechado = true;
    this.socket.destroy();
    this.onclose();
  }
  _dados(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const op = b[0] & 0x0f;
      const mascarado = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        const grande = b.readBigUInt64BE(2);
        if (grande > BigInt(MAX_WS_MSG)) return this._fim();
        len = Number(grande);
        off = 10;
      }
      if (!mascarado || len > MAX_WS_MSG) return this._fim();
      if (b.length < off + 4 + len) return;
      const mascara = b.subarray(off, off + 4);
      off += 4;
      const payload = Buffer.from(b.subarray(off, off + len));
      for (let i = 0; i < len; i++) payload[i] ^= mascara[i & 3];
      this.buf = b.subarray(off + len);

      if (op === 0x8) { this._frame(0x8, Buffer.alloc(0)); return this._fim(); }
      if (op === 0x9) { this._frame(0xa, payload); continue; }
      if (op === 0xa) { this.vivo = true; continue; }
      if (op === 0x1 || op === 0x2) {
        if (fin) this._entregar(payload);
        else this.fragmentos = [payload];
      } else if (op === 0x0 && this.fragmentos) {
        this.fragmentos.push(payload);
        const total = this.fragmentos.reduce((n, p) => n + p.length, 0);
        if (total > MAX_WS_MSG) return this._fim();
        if (fin) { const p = Buffer.concat(this.fragmentos); this.fragmentos = null; this._entregar(p); }
      }
    }
  }
  _entregar(payload) {
    let msg;
    try { msg = JSON.parse(payload.toString('utf8')); } catch { return; }
    if (msg && typeof msg === 'object') {
      try { this.onmessage(msg); } catch (e) { console.error('Erro processando mensagem:', e); }
    }
  }
  _frame(op, data) {
    if (this.fechado) return;
    let cab;
    if (data.length < 126) cab = Buffer.from([0x80 | op, data.length]);
    else if (data.length < 65536) { cab = Buffer.alloc(4); cab[0] = 0x80 | op; cab[1] = 126; cab.writeUInt16BE(data.length, 2); }
    else { cab = Buffer.alloc(10); cab[0] = 0x80 | op; cab[1] = 127; cab.writeBigUInt64BE(BigInt(data.length), 2); }
    this.socket.write(Buffer.concat([cab, data]));
  }
  send(s) { this._frame(0x1, Buffer.from(s, 'utf8')); }
  ping() { this._frame(0x9, Buffer.alloc(0)); }
  close() { this._frame(0x8, Buffer.alloc(0)); this._fim(); }
}

const conexoes = new Set();
setInterval(() => {
  for (const c of conexoes) {
    if (!c.vivo) { c._fim(); continue; }
    c.vivo = false;
    c.ping();
  }
}, 25000);

function busca(conta, consulta) {
  let q = normalizar(str(consulta, 200));
  const filtro = {};
  q = q.replace(/\b(de|em|tem):(\S+)/g, (_, k, v) => { filtro[k] = v.replace(/^[@#]/, ''); return ' '; });
  const termos = q.split(/\s+/).filter(Boolean);
  let autor = null;
  if (filtro.de) {
    autor = Object.values(contas).find((c) => c.usuario === filtro.de) || Object.values(contas).find((c) => normalizar(c.nome).includes(filtro.de));
    if (!autor) return [];
  }
  let lista = canaisVisiveis(conta);
  if (filtro.em) lista = lista.filter((id) => (canais.texto.find((c) => c.id === id)?.nome || canais.voz.find((c) => c.id === id)?.nome || '').toLowerCase().includes(filtro.em));
  const tem = {
    imagem: (m) => !!m.imagem || m.arquivo?.tipo === 'imagem', arquivo: (m) => !!m.arquivo, link: (m) => RE_LINK.test(m.texto || ''),
    video: (m) => m.arquivo?.tipo === 'video', audio: (m) => ['audio', 'voz'].includes(m.arquivo?.tipo), enquete: (m) => !!m.enquete, evento: (m) => !!m.evento,
  }[filtro.tem];
  if (!termos.length && !autor && !tem) return [];
  const res = [];
  for (const canal of lista) {
    for (const m of mensagens[canal] || []) {
      if (autor && m.uid !== autor.id) continue;
      if (tem && !tem(m)) continue;
      if (termos.length) {
        const alvo = normalizar([m.texto, m.arquivo?.nome, m.enquete?.pergunta, m.evento?.texto].filter(Boolean).join(' '));
        if (!termos.every((t) => alvo.includes(t))) continue;
      }
      res.push({ canal, msg: m });
    }
  }
  res.sort((a, b) => b.msg.ts - a.msg.ts);
  return res.slice(0, 60);
}

// ================================================================== anti-spam
// Só um freio pra quando é muita mensagem mesmo (servidor de amigos, sem castigo nem silenciar ninguém):
// passou de N mensagens em X segundos, a mensagem é segurada e volta pra caixa de texto com o aviso.
// Os outros filtros (repetida, menções, linhas, links de conta nova) ficam desligados (0) e o admin liga se quiser.
// O modo lento por canal também é opcional. Admins não respeitam o modo lento.
const ANTISPAM_PADRAO = { v: 2, ativo: true, msgs: 10, segundos: 8, repetidas: 0, mencoes: 0, linhas: 0, linksContaNova: 0 };
const LIMITES_ANTISPAM = { msgs: [3, 50], segundos: [2, 120], repetidas: [0, 20], mencoes: [0, 50], linhas: [0, 500], linksContaNova: [0, 1440] };
const TEMPOS_LENTO = [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
// configuração antiga (da versão com castigo): volta pro padrão novo, mais folgado
if (arqConfig.dados.antispam && arqConfig.dados.antispam.v !== 2) { delete arqConfig.dados.antispam; arqConfig.salvar(); }
// castigos que ficaram de antes: some com eles
{
  let mudou = false;
  for (const c of Object.values(contas)) if (c.castigoAte) { delete c.castigoAte; mudou = true; }
  if (mudou) arqContas.salvar();
}
function cfgSpam() {
  return { ...ANTISPAM_PADRAO, ...(arqConfig.dados.antispam || {}) };
}
function modoLento() {
  return (arqConfig.dados.modoLento ||= {});
}
const spam = new Map(); // uid -> { eventos: {chave: [ts]}, textos: [{h, ts}], porCanal: {canal: ts} }
function estadoSpam(uid) {
  let e = spam.get(uid);
  if (!e) spam.set(uid, (e = { eventos: {}, textos: [], porCanal: {} }));
  return e;
}
// janela deslizante: true = pode; registra o uso
function limitar(uid, chave, max, janelaMs, registrar = true) {
  const e = estadoSpam(uid);
  const agora = Date.now();
  const lista = (e.eventos[chave] || []).filter((t) => agora - t < janelaMs);
  e.eventos[chave] = lista;
  if (lista.length >= max) return false;
  if (registrar) lista.push(agora);
  return true;
}
setInterval(() => {
  const agora = Date.now();
  for (const [uid, e] of spam) {
    const recente = Math.max(0, ...Object.values(e.eventos).flat(), ...e.textos.map((t) => t.ts), ...Object.values(e.porCanal));
    if (agora - recente > 2 * 3600e3) spam.delete(uid);
  }
}, 10 * 60e3).unref();
function textoTempo(ms) {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
// tira acentos, caixa, pontuação, espaços e letras esticadas: "COMPRE   AGORA!!!" e "compre agora" são a mesma coisa
function chaveRepeticao(texto) {
  return normalizar(texto).replace(/[^\p{L}\p{N}\p{Extended_Pictographic}\s]/gu, '').replace(/\s+/g, ' ').replace(/(.)\1{2,}/gu, '$1$1').trim();
}
// "zalgo": letras com dezenas de acentos empilhados que sujam a tela
const limparZalgo = (t) => t.replace(/(\p{M}{2})\p{M}+/gu, '$1');

// null = pode mandar; senão { motivo, ate? } explicando por quê
function checarSpam(conta, canal, { texto, mencoes }) {
  const cfg = cfgSpam();
  const agora = Date.now();
  const e = estadoSpam(conta.id);
  // modo lento do canal (opcional, o admin liga por canal)
  const lento = !ehDM(canal) && !conta.admin ? Number(modoLento()[canal]) || 0 : 0;
  if (lento && agora - (e.porCanal[canal] || 0) < lento * 1000) {
    const ate = (e.porCanal[canal] || 0) + lento * 1000;
    return { motivo: `Modo lento neste canal: espere ${textoTempo(ate - agora)} pra mandar outra mensagem.`, ate, lento: true };
  }
  if (!cfg.ativo) return null;
  // muitas mensagens seguidas
  if (!limitar(conta.id, 'msg', cfg.msgs, cfg.segundos * 1000, false)) {
    return { motivo: 'Calma! Muitas mensagens seguidas. Espere uns segundos.' };
  }
  // os outros só valem se o admin ligar (0 = desligado)
  if (cfg.repetidas && texto) {
    const h = chaveRepeticao(texto);
    e.textos = e.textos.filter((t) => agora - t.ts < 60e3);
    if (h && e.textos.filter((t) => t.h === h).length >= cfg.repetidas - 1) return { motivo: 'Você já mandou essa mensagem várias vezes agora há pouco.' };
  }
  if (cfg.mencoes && mencoes.length >= cfg.mencoes) return { motivo: `Mensagem com menções demais (máximo ${cfg.mencoes - 1}).` };
  if (cfg.linhas && texto && texto.split('\n').length > cfg.linhas) return { motivo: `Mensagem com linhas demais (máximo ${cfg.linhas}). Mande como arquivo .txt.` };
  if (cfg.linksContaNova && !conta.admin && texto && RE_LINK.test(texto) && agora - (conta.criado || 0) < cfg.linksContaNova * 60e3) {
    return { motivo: `Contas novas só podem mandar links depois de ${textoTempo(cfg.linksContaNova * 60e3)} no servidor.` };
  }
  return null;
}
// a mensagem passou: registra pra próxima checagem
function registrarEnvio(conta, canal, texto) {
  const e = estadoSpam(conta.id);
  const agora = Date.now();
  limitar(conta.id, 'msg', Infinity, cfgSpam().segundos * 1000);
  if (texto && cfgSpam().repetidas) e.textos.push({ h: chaveRepeticao(texto), ts: agora });
  e.porCanal[canal] = agora;
}
function validarConfigSpam(m) {
  const atual = cfgSpam();
  const nova = { v: 2, ativo: typeof m.ativo === 'boolean' ? m.ativo : atual.ativo };
  for (const [k, [min, max]] of Object.entries(LIMITES_ANTISPAM)) {
    const v = Math.round(Number(m[k]));
    nova[k] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : atual[k];
  }
  return nova;
}
function avisarAdminsSpam() {
  const obj = JSON.stringify({ t: 'antispam', config: cfgSpam() });
  for (const c of conectados.values()) if (contas[c.uid]?.admin) c.conn.send(obj);
}

function novaConexao(conn) {
  conexoes.add(conn);
  let eu = null;
  let ultimoSom = 0;

  conn.onclose = () => {
    conexoes.delete(conn);
    if (!eu) return;
    conectados.delete(eu.cid);
    avisarPresenca();
    if (eu.voz) { transmitir({ t: 'voz', voz: estadoVoz() }); limparSalasVazias(); }
  };

  const responder = (obj) => conn.send(JSON.stringify(obj));
  // qualquer conexão: no máximo ~40 mensagens/s em média; muito acima disso é script e a conexão cai
  const fluxo = { ini: Date.now(), n: 0 };
  let avisoLimite = 0;
  const limiteAcao = (uid, chave, max, janelaMs) => {
    if (limitar(uid, chave, max, janelaMs)) return true;
    if (Date.now() - avisoLimite > 5000) { avisoLimite = Date.now(); responder({ t: 'aviso', msg: 'Calma! Você está fazendo isso rápido demais.' }); }
    return false;
  };

  conn.onmessage = (m) => {
    const agoraMsg = Date.now();
    if (agoraMsg - fluxo.ini > 10e3) { fluxo.ini = agoraMsg; fluxo.n = 0; }
    if (++fluxo.n > 400) {
      if (fluxo.n === 401) console.log(`[anti-spam] conexão ${eu ? '@' + (contas[eu.uid]?.usuario || '?') : 'anônima'} mandou mensagens demais e foi derrubada`);
      return conn.close();
    }
    if (!eu) {
      if (m.t !== 'entrar') return;
      const conta = contaDaSessao(m.token);
      if (!conta) {
        responder({ t: 'erro', codigo: 'sessao', msg: 'Sua sessão expirou. Entre de novo.' });
        return setTimeout(() => conn.close(), 100);
      }
      eu = { cid: crypto.randomBytes(8).toString('hex'), uid: conta.id, token: m.token, conn, voz: null, mudo: false, surdo: false, tela: false, ausente: false, jogo: null };
      conectados.set(eu.cid, eu);
      const historico = {};
      const temMais = {};
      const lidas = {};
      const base = Math.max(conta.criado || 0, arqConfig.dados.inicioLidas || 0);
      const minhasLidas = arqLidas.dados[conta.id] || {};
      for (const id of canaisVisiveis(conta)) {
        const arr = mensagens[id] || [];
        historico[id] = arr.slice(-HISTORICO_ENVIO);
        temMais[id] = arr.length > HISTORICO_ENVIO;
        lidas[id] = minhasLidas[id] || base;
      }
      responder({
        t: 'bemvindo', versao: VERSAO, id: eu.cid, uid: conta.id, servidor: NOME_SERVIDOR, canais, historico, temMais,
        perfis: todosPerfis(), online: online(), voz: estadoVoz(), ice, agora: Date.now(),
        meuStatus: conta.status || 'online', convite: conta.admin ? convite() : undefined,
        lidas, sons: listaSons(),
        gifs: !!provedorGif(), gifsFav: Array.isArray(conta.gifsFav) ? conta.gifsFav : [],
        codigoRecuperacao: conta.recuperacao ? conta.recuperacao.criado : 0,
        modoLento: modoLento(), antispam: conta.admin ? cfgSpam() : undefined,
      });
      transmitir({ t: 'online', online: online() }, eu.cid);
      return;
    }

    // sessão revogada (logout em outro lugar, senha resetada)
    const conta = contas[eu.uid];
    if (!conta || conta.banida || !sessoes[chaveSessao(eu.token)]) {
      responder({ t: 'erro', codigo: 'sessao', msg: 'Sua sessão terminou. Entre de novo.' });
      return conn.close();
    }

    switch (m.t) {
      case 'msg': {
        const canal = m.canal;
        if (typeof canal !== 'string') return;
        if (ehDM(canal)) {
          const [a, b] = membrosDM(canal);
          if (canal !== idDM(a, b) || a === b || !membrosDM(canal).includes(conta.id)) return;
          const outro = contas[a === conta.id ? b : a];
          if (!outro || outro.banida) return responder({ t: 'aviso', msg: 'Essa pessoa não está mais no servidor.' });
        } else if (!CANAIS_FIXOS.has(canal)) return;
        const texto = limparZalgo(str(m.texto, 4000)).trim();
        const imagem = typeof m.imagem === 'string' && RE_UPLOAD.test(m.imagem) ? m.imagem : null;
        const arquivo = validarArquivo(m.arquivo);
        const enquete = validarEnquete(m.enquete);
        const evento = validarEvento(m.evento, conta.id);
        if (m.evento && !evento) return responder({ t: 'aviso', msg: 'Escolha um horário no futuro (até 90 dias).' });
        const gif = validarGif(m.gif);
        if (!texto && !imagem && !arquivo && !enquete && !evento && !gif) return;
        const msg = { id: novoId(), canal, uid: conta.id, autor: conta.nome, cor: conta.cor, texto, imagem, ts: Date.now() };
        if (gif) msg.gif = gif;
        if (arquivo) msg.arquivo = arquivo;
        if (enquete) msg.enquete = enquete;
        if (evento) msg.evento = evento;
        const men = extrairMencoes(texto);
        const bloqueio = checarSpam(conta, canal, { texto, mencoes: men.mencoes });
        if (bloqueio) return responder({ t: 'bloqueada', canal, texto: str(m.texto, 4000), anexo: !!(imagem || arquivo || gif), ...bloqueio, falta: bloqueio.ate ? bloqueio.ate - Date.now() : 0 });
        registrarEnvio(conta, canal, texto);
        if (men.mencoes.length) msg.mencoes = men.mencoes;
        if (men.todos && !ehDM(canal)) msg.todos = true;
        if (typeof m.resposta === 'string') {
          const orig = mensagens[canal]?.find((x) => x.id === m.resposta);
          if (orig) msg.resposta = { id: orig.id, uid: orig.uid, autor: orig.autor, texto: (orig.texto || '').slice(0, 140), imagem: !!orig.imagem || !!orig.arquivo };
        }
        publicar(msg);
        break;
      }
      case 'editar': {
        const x = acharMsg(conta, m.canal, m.id);
        if (!x || x.uid !== conta.id) return;
        if (!limiteAcao(conta.id, 'editar', 15, 30e3)) return;
        const texto = limparZalgo(str(m.texto, 4000)).trim();
        if (cfgSpam().mencoes && extrairMencoes(texto).mencoes.length >= cfgSpam().mencoes && cfgSpam().ativo) return responder({ t: 'aviso', msg: `Mensagem com menções demais (máximo ${cfgSpam().mencoes - 1}).` });
        if (texto === x.texto || (!texto && !x.imagem && !x.arquivo && !x.enquete && !x.evento)) return;
        const linkAntes = RE_LINK.exec(x.texto || '')?.[0];
        x.texto = texto;
        x.editado = Date.now();
        const men = extrairMencoes(texto);
        x.mencoes = men.mencoes.length ? men.mencoes : undefined;
        x.todos = men.todos && !ehDM(m.canal) ? true : undefined;
        if (RE_LINK.exec(texto)?.[0] !== linkAntes) { delete x.previa; gerarPrevia(x).catch(() => {}); }
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'editada', canal: m.canal, id: x.id, texto, editado: x.editado, mencoes: x.mencoes, todos: x.todos, previa: x.previa || null });
        break;
      }
      case 'apagar': {
        const arr = mensagens[m.canal];
        if (!arr || !podeVer(conta, m.canal)) return;
        const i = arr.findIndex((x) => x.id === m.id);
        if (i < 0) return;
        const x = arr[i];
        const dono = x.uid === conta.id || (x.bot && (conta.admin || ehDM(m.canal)));
        if (!dono && !(conta.admin && !ehDM(m.canal))) return;
        arr.splice(i, 1);
        if (x.evento) { arqLembretes.dados.lista = arqLembretes.dados.lista.filter((l) => l.id !== x.id); arqLembretes.salvar(); }
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'apagada', canal: m.canal, id: m.id });
        break;
      }
      case 'reagir': {
        const x = acharMsg(conta, m.canal, m.id);
        if (!limiteAcao(conta.id, 'reagir', 25, 10e3)) return;
        const emoji = str(m.emoji, 32);
        if (!x || !emoji || /\s/.test(emoji) || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(emoji)) return;
        x.reacoes ||= {};
        if (!x.reacoes[emoji] && Object.keys(x.reacoes).length >= 20) return;
        const quem = (x.reacoes[emoji] ||= []);
        const i = quem.indexOf(conta.id);
        if (i >= 0) quem.splice(i, 1); else quem.push(conta.id);
        if (!quem.length) delete x.reacoes[emoji];
        if (!Object.keys(x.reacoes).length) delete x.reacoes;
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'reacoes', canal: m.canal, id: x.id, reacoes: x.reacoes || {} });
        break;
      }
      case 'fixar': {
        const x = acharMsg(conta, m.canal, m.id);
        if (!x) return;
        if (m.fixada && !x.fixada && mensagens[m.canal].filter((y) => y.fixada).length >= 50) return responder({ t: 'aviso', msg: 'Esse canal já tem 50 mensagens fixadas. Desafixe alguma antes.' });
        if (m.fixada) x.fixada = true; else delete x.fixada;
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'fixada', canal: m.canal, id: x.id, fixada: !!x.fixada, uid: conta.id });
        break;
      }
      case 'fixadas': {
        if (!podeVer(conta, m.canal)) return;
        responder({ t: 'fixadas', canal: m.canal, msgs: (mensagens[m.canal] || []).filter((x) => x.fixada).reverse() });
        break;
      }
      case 'votar': {
        if (!limiteAcao(conta.id, 'votar', 30, 30e3)) return;
        const x = acharMsg(conta, m.canal, m.id);
        const e = x?.enquete;
        const op = e?.opcoes[m.opcao];
        if (!op || e.encerrada) return;
        const i = op.votos.indexOf(conta.id);
        if (i >= 0) op.votos.splice(i, 1);
        else {
          if (!e.multipla) for (const o of e.opcoes) o.votos = o.votos.filter((u) => u !== conta.id);
          op.votos.push(conta.id);
        }
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'enquete', canal: m.canal, id: x.id, enquete: e });
        break;
      }
      case 'encerrar-enquete': {
        const x = acharMsg(conta, m.canal, m.id);
        if (!x?.enquete || (x.uid !== conta.id && !conta.admin)) return;
        x.enquete.encerrada = true;
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'enquete', canal: m.canal, id: x.id, enquete: x.enquete });
        break;
      }
      case 'evento-ir': {
        if (!limiteAcao(conta.id, 'votar', 30, 30e3)) return;
        const x = acharMsg(conta, m.canal, m.id);
        if (!x?.evento) return;
        const vao = x.evento.vao;
        const i = vao.indexOf(conta.id);
        if (i >= 0) vao.splice(i, 1); else vao.push(conta.id);
        arqMensagens.salvar();
        transmitirCanal(m.canal, { t: 'evento', canal: m.canal, id: x.id, evento: x.evento });
        break;
      }
      case 'historico': {
        if (!podeVer(conta, m.canal)) return;
        const arr = mensagens[m.canal] || [];
        let fim = arr.findIndex((x) => x.id === m.antes);
        if (fim < 0) { fim = arr.findIndex((x) => x.ts >= Number(m.antesTs)); if (fim < 0) fim = arr.length; }
        let inicio = Math.max(0, fim - 100);
        if (typeof m.ate === 'string') {
          const i = arr.findIndex((x) => x.id === m.ate);
          if (i >= 0 && i < inicio) inicio = Math.max(0, i - 25);
        }
        responder({ t: 'historico', canal: m.canal, msgs: arr.slice(inicio, fim), mais: inicio > 0, ate: m.ate || null });
        break;
      }
      case 'buscar':
        responder({ t: 'busca', q: str(m.q, 200), resultados: busca(conta, m.q) });
        break;
      case 'lido': {
        if (!podeVer(conta, m.canal)) return;
        const ts = Math.min(Number(m.ts) || 0, Date.now());
        const minhas = (arqLidas.dados[conta.id] ||= {});
        if (ts > (minhas[m.canal] || 0)) { minhas[m.canal] = ts; arqLidas.salvar(); }
        break;
      }
      case 'digitando':
        if (!limitar(conta.id, 'digitando', 1, 1500)) return;
        if (podeVer(conta, m.canal)) transmitirCanal(m.canal, { t: 'digitando', canal: m.canal, uid: conta.id }, eu.cid);
        break;
      case 'perfil': {
        if (!limiteAcao(conta.id, 'perfil', 20, 60e3)) return;
        const nome = limparZalgo(str(m.nome, 32)).trim();
        if (nome) conta.nome = nome;
        if (typeof m.cor === 'string' && RE_COR.test(m.cor)) conta.cor = m.cor;
        if (m.avatar === null) conta.avatar = null;
        else if (typeof m.avatar === 'string' && RE_UPLOAD.test(m.avatar)) conta.avatar = m.avatar;
        // cartão do perfil: só muda o que veio no pedido
        if (typeof m.bio === 'string') conta.bio = str(m.bio, 190).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
        if (typeof m.pronomes === 'string') conta.pronomes = str(m.pronomes, 40).replace(/[\x00-\x1f]/g, '').trim();
        if (m.banner === null) conta.banner = null;
        else if (typeof m.banner === 'string' && RE_UPLOAD.test(m.banner)) conta.banner = m.banner;
        if (m.bannerCor === null) conta.bannerCor = null;
        else if (typeof m.bannerCor === 'string' && RE_COR.test(m.bannerCor)) conta.bannerCor = m.bannerCor;
        if (m.tema === null) conta.tema = null;
        else if (Array.isArray(m.tema) && m.tema.length === 2 && m.tema.every((c) => typeof c === 'string' && RE_COR.test(c))) conta.tema = [m.tema[0], m.tema[1]];
        arqContas.salvar();
        transmitir({ t: 'perfil', perfil: perfilPublico(conta) });
        break;
      }
      case 'status': {
        if (!limiteAcao(conta.id, 'perfil', 20, 60e3)) return;
        if (STATUS.includes(m.status)) conta.status = m.status;
        if (typeof m.texto === 'string') conta.statusTexto = str(m.texto, 60).trim();
        arqContas.salvar();
        transmitir({ t: 'perfil', perfil: perfilPublico(conta) });
        avisarPresenca();
        responder({ t: 'meu-status', status: conta.status || 'online' });
        break;
      }
      case 'ausencia':
        if (eu.ausente !== !!m.ausente) { eu.ausente = !!m.ausente; avisarPresenca(); }
        break;
      // diagnóstico do app de celular (transmissão de tela etc.): vai pro log do monitor
      case 'diag': {
        if (!limitar(conta.id, 'diag', 40, 60e3)) return;
        const txt = str(m.evento, 60).replace(/[^\w .:-]/g, '') + ' ' + str(JSON.stringify(m.dados ?? ''), 600);
        console.log(`[diag @${conta.usuario}] ${txt}`);
        break;
      }
      case 'gif-fav': {
        const g = validarGif(m.gif);
        if (!g) return;
        const lista = (conta.gifsFav = (Array.isArray(conta.gifsFav) ? conta.gifsFav : []).filter((x) => x.url !== g.url));
        if (m.fav) lista.unshift(g);
        if (lista.length > 150) lista.length = 150;
        arqContas.salvar();
        for (const c of conectados.values()) if (c.uid === conta.id) c.conn.send(JSON.stringify({ t: 'gifs-fav', lista }));
        break;
      }
      case 'jogando': {
        const jogo = str(m.jogo, 64).replace(/[\x00-\x1f]/g, '').trim() || null;
        if (jogo !== eu.jogo) { eu.jogo = jogo; avisarPresenca(); }
        break;
      }
      // ---- administração
      case 'banir':
      case 'desbanir':
      case 'admin': {
        if (!conta.admin) return;
        const alvo = contas[m.uid];
        if (!alvo || alvo.id === conta.id) return;
        if (m.t === 'banir') {
          if (alvo.admin) return responder({ t: 'aviso', msg: 'Tire o cargo de administrador antes de banir.' });
          alvo.banida = true;
          for (const [k, sess] of Object.entries(sessoes)) if (sess.uid === alvo.id) delete sessoes[k];
          arqSessoes.salvar();
          derrubarConta(alvo.id, 'Você foi banido(a) deste servidor.');
          console.log(`${conta.usuario} baniu ${alvo.usuario}`);
        } else if (m.t === 'desbanir') {
          alvo.banida = false;
        } else {
          alvo.admin = !!m.admin;
          if (alvo.admin) {
            for (const c of conectados.values()) if (c.uid === alvo.id) c.conn.send(JSON.stringify({ t: 'convite', codigo: convite() }));
            for (const c of conectados.values()) if (c.uid === alvo.id) c.conn.send(JSON.stringify({ t: 'antispam', config: cfgSpam() }));
          }
        }
        arqContas.salvar();
        transmitir({ t: 'perfil', perfil: perfilPublico(alvo) });
        avisarPresenca();
        break;
      }
      // ---- anti-spam (admin)
      case 'modo-lento': {
        if (!conta.admin || !CANAIS_FIXOS.has(m.canal) || ehDM(m.canal)) return;
        const seg = Number(m.segundos);
        if (!TEMPOS_LENTO.includes(seg)) return;
        if (seg) modoLento()[m.canal] = seg; else delete modoLento()[m.canal];
        arqConfig.salvar();
        transmitir({ t: 'modo-lento', modoLento: modoLento() });
        console.log(`[anti-spam] @${conta.usuario} ${seg ? `ligou o modo lento (${textoTempo(seg * 1000)})` : 'desligou o modo lento'} em ${m.canal}`);
        break;
      }
      case 'antispam-config': {
        if (!conta.admin) return;
        arqConfig.dados.antispam = validarConfigSpam(m.config || {});
        arqConfig.salvar();
        avisarAdminsSpam();
        console.log(`[anti-spam] @${conta.usuario} mudou a configuração: ${JSON.stringify(arqConfig.dados.antispam)}`);
        break;
      }
      case 'novo-convite': {
        if (!conta.admin) return;
        arqConfig.dados.convite = crypto.randomBytes(5).toString('hex');
        arqConfig.salvar();
        for (const c of conectados.values()) if (contas[c.uid]?.admin) c.conn.send(JSON.stringify({ t: 'convite', codigo: convite() }));
        break;
      }
      // ---- voz
      case 'voz-entrar': {
        if (!canais.voz.some((c) => c.id === m.canal)) return;
        if (!limiteAcao(conta.id, 'voz-entrar', 12, 60e3)) return;
        // a mesma conta só fica na call uma vez: entrar por outra aba/aparelho tira a anterior (igual ao Discord)
        for (const c of conectados.values()) {
          if (c.uid !== eu.uid || c.cid === eu.cid || !c.voz) continue;
          c.voz = null;
          c.tela = false;
          try { c.conn.send(JSON.stringify({ t: 'voz-expulso', motivo: 'Você entrou na call por outra aba ou aparelho, então saiu daqui.' })); } catch { /* conexão já caiu */ }
        }
        eu.voz = m.canal;
        eu.tela = false;
        eu.mudo = !!m.mudo;
        eu.surdo = !!m.surdo;
        const pares = [...conectados.values()].filter((c) => c.voz === m.canal && c.cid !== eu.cid).map((c) => c.cid);
        limparSalasVazias();
        transmitir({ t: 'voz', voz: estadoVoz() });
        responder({ t: 'voz-pares', canal: m.canal, pares, assistir: estadoAssistir(m.canal), agora: Date.now() });
        break;
      }
      case 'voz-sair':
        if (!eu.voz) return;
        eu.voz = null;
        eu.tela = false;
        limparSalasVazias();
        transmitir({ t: 'voz', voz: estadoVoz() });
        break;
      case 'voz-estado':
        eu.mudo = !!m.mudo;
        eu.surdo = !!m.surdo;
        eu.tela = !!m.tela && !!eu.voz;
        transmitir({ t: 'voz', voz: estadoVoz() });
        break;
      case 'sinal': {
        const alvo = conectados.get(m.para);
        if (alvo && alvo.voz && alvo.voz === eu.voz) alvo.conn.send(JSON.stringify({ t: 'sinal', de: eu.cid, dados: m.dados }));
        break;
      }
      // ---- soundboard
      case 'som-tocar': {
        if (!eu.voz || Date.now() - ultimoSom < 1200) return;
        const som = listaSons().find((s) => s.id === m.id);
        if (!som || !limiteAcao(conta.id, 'som', 10, 30e3)) return;
        ultimoSom = Date.now();
        transmitirSala(eu.voz, { t: 'som-tocou', id: som.id, uid: conta.id });
        break;
      }
      case 'som-add': {
        if (!limiteAcao(conta.id, 'som-add', 10, 10 * 60e3)) return;
        const nome = str(m.nome, 24).trim();
        const emoji = str(m.emoji, 16).trim() || '🔊';
        if (!nome || typeof m.url !== 'string' || !RE_ARQUIVO.test(m.url) || TIPO_EXT[m.url.split('.').pop()] !== 'audio') return;
        let tam = 0;
        try { tam = fs.statSync(path.join(UPLOAD_DIR, path.basename(m.url))).size; } catch { return; }
        if (tam > MAX_SOM) return responder({ t: 'aviso', msg: 'O som precisa ter no máximo 2 MB.' });
        if (arqSons.dados.lista.length >= 60) return responder({ t: 'aviso', msg: 'O soundboard já tem 60 sons. Apague algum antes.' });
        arqSons.dados.lista.push({ id: novoId(), nome, emoji, url: m.url, uid: conta.id });
        arqSons.salvar();
        avisarSons();
        break;
      }
      case 'som-del': {
        const i = arqSons.dados.lista.findIndex((s) => s.id === m.id);
        if (i < 0 || (arqSons.dados.lista[i].uid !== conta.id && !conta.admin)) return;
        arqSons.dados.lista.splice(i, 1);
        arqSons.salvar();
        avisarSons();
        break;
      }
      // ---- assistir junto (YouTube sincronizado na sala de voz, com fila/playlist)
      case 'assistir': {
        if (!eu.voz) return;
        const canal = eu.voz;
        const pos = Math.max(0, Math.min(Number(m.pos) || 0, 24 * 3600));
        let s = assistindo.get(canal);
        const lista = typeof m.lista === 'string' && RE_LISTA_YT.test(m.lista) ? m.lista : null;
        const tituloLista = str(m.tituloLista, 200);
        const avisarSala = (extra = {}) => transmitirSala(canal, { t: 'assistir', canal, estado: estadoAssistir(canal), agora: Date.now(), uid: conta.id, acao: m.acao, ...extra });
        const tocarAgora = (video, fila, inicio = 0) => {
          s = { video, titulo: titulosYT.get(video) || '', tocando: true, pos: inicio, ts: Date.now(), por: conta.id, fila, lista: lista ? { id: lista, titulo: tituloLista } : null };
          assistindo.set(canal, s);
        };
        const itens = (ids) => ids.map((video) => ({ video, titulo: titulosYT.get(video) || '', por: conta.id }));
        if (m.acao === 'abrir' || m.acao === 'enfileirar') {
          let videos = videosValidos(m.videos);
          if (!videos.length && typeof m.video === 'string' && RE_YT.test(m.video)) videos = [m.video];
          if (!videos.length && lista) {
            // o navegador não leu a playlist: o servidor tenta (no máximo uma a cada 5 s por pessoa)
            if (Date.now() - (eu.ultimaPlaylist || 0) < 5000) return;
            eu.ultimaPlaylist = Date.now();
            videosDaPlaylist(lista).then(({ ids, titulo }) => {
              if (!ids.length) return responder({ t: 'aviso', msg: 'Não consegui abrir essa playlist (privada ou vazia?).' });
              if (eu.voz !== canal || conn.fechado) return;
              conn.onmessage({ ...m, videos: ids, tituloLista: m.tituloLista || titulo });
            }).catch(() => responder({ t: 'aviso', msg: 'Não consegui abrir essa playlist.' }));
            return;
          }
          if (!videos.length) return;
          if (m.acao === 'abrir' || !s) {
            // uma playlist nova substitui a fila; um vídeo só troca o atual e mantém a fila
            const antes = s;
            const fila = videos.length > 1 ? itens(videos.slice(1)) : (antes?.fila || []).filter((f) => f.video !== videos[0]);
            tocarAgora(videos[0], fila, m.acao === 'abrir' ? pos : 0);
            if (videos.length === 1 && !lista && fila.length && antes?.lista) s.lista = antes.lista;
          } else {
            const ja = new Set([s.video, ...s.fila.map((f) => f.video)]);
            s.fila.push(...itens(videos.filter((v) => !ja.has(v))).slice(0, Math.max(0, MAX_FILA - s.fila.length)));
            if (lista && !s.lista) s.lista = { id: lista, titulo: tituloLista };
          }
          completarTitulos(canal);
          avisarSala({ qtd: videos.length });
          break;
        }
        if (!s) return;
        if (m.acao === 'play') Object.assign(s, { tocando: true, pos, ts: Date.now() });
        else if (m.acao === 'pause') Object.assign(s, { tocando: false, pos, ts: Date.now() });
        else if (m.acao === 'seek') Object.assign(s, { pos, ts: Date.now() });
        else if (m.acao === 'fechar') { assistindo.delete(canal); s = null; }
        else if (m.acao === 'proximo') {
          // "de" = o vídeo que acabou: quando todo mundo avisa ao mesmo tempo, só o primeiro pula
          if (typeof m.de === 'string' && m.de !== s.video) return;
          const prox = s.fila.shift();
          if (!prox) { if (m.auto) { Object.assign(s, { tocando: false, pos: Math.max(s.pos, pos), ts: Date.now() }); } else return; }
          else Object.assign(s, { video: prox.video, titulo: prox.titulo, tocando: true, pos: 0, ts: Date.now(), por: prox.por });
          completarTitulos(canal);
        } else if (m.acao === 'tocar-item' || m.acao === 'remover-item') {
          const i = Number(m.i);
          if (!Number.isInteger(i) || i < 0 || i >= s.fila.length || s.fila[i].video !== m.video) return;
          const [item] = s.fila.splice(i, 1);
          if (m.acao === 'tocar-item') Object.assign(s, { video: item.video, titulo: item.titulo, tocando: true, pos: 0, ts: Date.now(), por: item.por });
        } else if (m.acao === 'limpar-fila') { s.fila = []; s.lista = null; }
        else if (m.acao === 'embaralhar') {
          for (let i = s.fila.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [s.fila[i], s.fila[j]] = [s.fila[j], s.fila[i]]; }
        } else return;
        transmitirSala(canal, { t: 'assistir', canal, estado: estadoAssistir(canal), agora: Date.now(), uid: conta.id, acao: m.acao });
        break;
      }
    }
  };
}

function derrubarSessoes(uid, exceto) {
  for (const c of conectados.values()) {
    if (c.uid === uid && c.token !== exceto) {
      c.conn.send(JSON.stringify({ t: 'erro', codigo: 'sessao', msg: 'Sua sessão terminou. Entre de novo.' }));
      c.conn.close();
    }
  }
}

// ---------------------------------------------------------------- http
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.weba': 'audio/webm', '.mp4': 'video/mp4', '.m4v': 'video/mp4',
  '.webm': 'video/webm', '.mov': 'video/quicktime', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json; charset=utf-8',
};
// arquivos enviados que o navegador pode mostrar; o resto sempre baixa (nunca roda como página do site)
const INLINE_SEGURO = new Set(['.png', '.jpg', '.gif', '.webp', '.mp3', '.ogg', '.oga', '.opus', '.wav', '.m4a', '.aac', '.flac', '.weba', '.mp4', '.m4v', '.webm', '.mov', '.pdf', '.txt']);

function servirArquivo(req, res, base, rel, ehUpload) {
  const alvo = path.resolve(base, '.' + rel);
  if (!alvo.startsWith(base + path.sep)) { res.writeHead(404); return res.end(); }
  fs.stat(alvo, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    const ext = path.extname(alvo).toLowerCase();
    const cab = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      'Cache-Control': ehUpload ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    // arquivos do app: o navegador pergunta se mudou e, se não mudou, não baixa de novo (ex: a IA de ruído, ~MB)
    if (!ehUpload) {
      const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
      cab.ETag = etag;
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, cab); return res.end(); }
    }
    if (ehUpload) {
      if (!INLINE_SEGURO.has(ext)) { cab['Content-Type'] = 'application/octet-stream'; cab['Content-Disposition'] = 'attachment'; }
      if (ext !== '.pdf') cab['Content-Security-Policy'] = 'sandbox';
    }
    let inicio = 0;
    let fim = st.size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && st.size > 0) {
      if (range[1] === '') { inicio = Math.max(0, st.size - Number(range[2])); } else { inicio = Number(range[1]); if (range[2] !== '') fim = Math.min(fim, Number(range[2])); }
      if (inicio > fim || inicio >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      status = 206;
      cab['Content-Range'] = `bytes ${inicio}-${fim}/${st.size}`;
    }
    cab['Content-Length'] = st.size ? fim - inicio + 1 : 0;
    res.writeHead(status, cab);
    if (req.method === 'HEAD' || !st.size) return res.end();
    fs.createReadStream(alvo, { start: inicio, end: fim }).pipe(res);
  });
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function lerCorpo(req, max = 16 * 1024) {
  return new Promise((ok, erro) => {
    let total = 0;
    const partes = [];
    req.on('data', (d) => {
      total += d.length;
      if (total > max) { erro(new Error('grande')); req.destroy(); } else partes.push(d);
    });
    req.on('end', () => {
      try { ok(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); } catch (e) { erro(e); }
    });
    req.on('error', erro);
  });
}

async function api(req, res, p) {
  let corpo;
  try { corpo = await lerCorpo(req); } catch { return json(res, 400, { erro: 'Pedido inválido.' }); }

  if (p === '/api/registrar') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    const usuario = str(corpo.usuario, 40).trim().toLowerCase();
    const senha = str(corpo.senha, 200);
    const nome = limparZalgo(str(corpo.nome, 32)).trim() || usuario;
    if (convite() && !iguaisSeguro(str(corpo.convite, 200).trim(), convite())) {
      registrarFalha(req);
      return json(res, 403, { erro: 'Código de convite incorreto.', campo: 'convite' });
    }
    if (!RE_USUARIO.test(usuario)) return json(res, 400, { erro: 'Use de 3 a 20 caracteres: letras minúsculas, números, ponto ou _.', campo: 'usuario' });
    if (['todos', 'everyone', 'here', 'aqui'].includes(usuario)) return json(res, 400, { erro: 'Esse nome de usuário é reservado.', campo: 'usuario' });
    if (senha.length < 6) return json(res, 400, { erro: 'A senha precisa ter pelo menos 6 caracteres.', campo: 'senha' });
    if (contaPorUsuario(usuario)) return json(res, 409, { erro: 'Esse nome de usuário já está em uso.', campo: 'usuario' });
    if (!limitar('ip:' + ipDe(req), 'cadastro', 5, 3600e3)) return json(res, 429, { erro: 'Muitas contas criadas desta internet agora há pouco. Tente mais tarde.' });
    const conta = { id: crypto.randomBytes(8).toString('hex'), usuario, nome, cor: CORES[Object.keys(contas).length % CORES.length], avatar: null, criado: Date.now() };
    await definirSenha(conta, senha);
    const codigo = novoCodigoRecuperacao(conta);
    contas[conta.id] = conta;
    garantirAdmin();
    arqContas.salvar();
    transmitir({ t: 'perfil', perfil: perfilPublico(conta) });
    console.log(`Nova conta: ${usuario}${conta.admin ? ' (administrador(a))' : ''}`);
    return json(res, 200, { token: criarSessao(conta), codigo });
  }

  if (p === '/api/entrar') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    const conta = contaPorUsuario(str(corpo.usuario, 40).trim().toLowerCase());
    const ok = conta ? await conferirSenha(conta, str(corpo.senha, 200)) : (await hashSenha('x', 'y'), false);
    if (!ok) { registrarFalha(req); return json(res, 401, { erro: 'Usuário ou senha incorretos.' }); }
    if (conta.banida) return json(res, 403, { erro: 'Você foi banido(a) deste servidor.' });
    return json(res, 200, { token: criarSessao(conta) });
  }

  // esqueci a senha: usuário + código de recuperação
  if (p === '/api/recuperar') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    const alvo = contaPorUsuario(str(corpo.usuario, 40).trim().toLowerCase());
    const nova = str(corpo.nova, 200);
    if (nova.length < 6) return json(res, 400, { erro: 'A nova senha precisa ter pelo menos 6 caracteres.', campo: 'nova' });
    // também limita por conta, pra ninguém ficar chutando códigos de uma pessoa trocando de internet
    const podeTentar = alvo ? limitar('rec:' + alvo.id, 'tentativa', 8, 3600e3) : true;
    if (!alvo || !podeTentar || !codigoConfere(alvo, str(corpo.codigo, 60))) {
      registrarFalha(req);
      return json(res, podeTentar ? 403 : 429, { erro: podeTentar ? 'Usuário ou código de recuperação incorretos.' : 'Muitas tentativas pra essa conta. Espere uma hora ou peça um link pro admin.' });
    }
    if (alvo.banida) return json(res, 403, { erro: 'Você foi banido(a) deste servidor.' });
    const codigo = novoCodigoRecuperacao(alvo); // o código usado não vale mais
    return json(res, 200, { token: await senhaRecuperada(alvo, nova, 'com o código de recuperação'), codigo });
  }
  // link de nova senha (gerado por um admin)
  if (p === '/api/link-info' || p === '/api/nova-senha') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    const alvo = contaDoLink(str(corpo.link, 100));
    if (!alvo) { registrarFalha(req); return json(res, 404, { erro: 'Esse link de nova senha não vale mais (venceu ou já foi usado). Peça outro pro admin.' }); }
    if (alvo.banida) return json(res, 403, { erro: 'Essa conta foi banida deste servidor.' });
    if (p === '/api/link-info') return json(res, 200, { usuario: alvo.usuario, nome: alvo.nome });
    const nova = str(corpo.senha, 200);
    if (nova.length < 6) return json(res, 400, { erro: 'A nova senha precisa ter pelo menos 6 caracteres.', campo: 'senha' });
    // quem ainda não tinha código de recuperação ganha um (pra não depender do admin da próxima vez)
    const codigo = alvo.recuperacao ? undefined : novoCodigoRecuperacao(alvo);
    const tk = await senhaRecuperada(alvo, nova, 'pelo link do admin');
    return json(res, 200, { token: tk, codigo });
  }

  const token = tokenDoPedido(req);
  const conta = contaDaSessao(token);
  if (!conta) return json(res, 401, { erro: 'Sessão expirada.' });

  if (p === '/api/sair') {
    delete sessoes[chaveSessao(token)];
    arqSessoes.salvar();
    return json(res, 200, { ok: true });
  }
  if (p === '/api/senha') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    if (!(await conferirSenha(conta, str(corpo.atual, 200)))) { registrarFalha(req); return json(res, 403, { erro: 'A senha atual está errada.' }); }
    const nova = str(corpo.nova, 200);
    if (nova.length < 6) return json(res, 400, { erro: 'A nova senha precisa ter pelo menos 6 caracteres.' });
    await definirSenha(conta, nova);
    // desconecta as outras sessões dessa conta
    const minha = chaveSessao(token);
    for (const [k, s] of Object.entries(sessoes)) if (s.uid === conta.id && k !== minha) delete sessoes[k];
    arqContas.salvar();
    arqSessoes.salvar();
    derrubarSessoes(conta.id, token);
    return json(res, 200, { ok: true });
  }
  // gerar (ou trocar) o meu código de recuperação: pede a senha atual
  if (p === '/api/codigo-recuperacao') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    if (!(await conferirSenha(conta, str(corpo.senha, 200)))) { registrarFalha(req); return json(res, 403, { erro: 'Senha errada.' }); }
    const codigo = novoCodigoRecuperacao(conta);
    arqContas.salvar();
    console.log(`[conta] @${conta.usuario} gerou um código de recuperação novo`);
    return json(res, 200, { codigo, criado: conta.recuperacao.criado });
  }
  // admin: link de nova senha pra alguém que esqueceu
  if (p === '/api/link-senha') {
    if (!conta.admin) return json(res, 403, { erro: 'Só administradores podem fazer isso.' });
    const alvo = contas[str(corpo.uid, 40)];
    if (!alvo || alvo.id === conta.id) return json(res, 400, { erro: 'Conta inválida.' });
    if (alvo.banida) return json(res, 400, { erro: 'Essa conta está banida.' });
    const tk = crypto.randomBytes(24).toString('base64url');
    alvo.linkSenha = { hash: hashLink(tk), ate: Date.now() + LINK_SENHA_HORAS * 3600e3, por: conta.id };
    arqContas.salvar();
    console.log(`[conta] @${conta.usuario} gerou um link de nova senha pra @${alvo.usuario}`);
    return json(res, 200, { link: `/#nova-senha=${tk}`, horas: LINK_SENHA_HORAS });
  }
  if (p === '/api/gifs') {
    return json(res, 200, await buscarGifs(conta, corpo.q, corpo.pagina));
  }
  if (p === '/api/gif-chave') {
    if (!conta.admin) return json(res, 403, { erro: 'Só administradores podem mudar isso.' });
    const provedor = corpo.provedor === 'giphy' ? 'giphy' : 'klipy';
    const chave = str(corpo.chave, 200).trim();
    if (!chave) { delete arqSegredos.dados.gif; arqSegredos.salvar(); }
    else {
      if (!/^[A-Za-z0-9_-]{8,200}$/.test(chave)) return json(res, 400, { erro: 'Essa chave não parece válida.' });
      // testa antes de salvar
      const antes = arqSegredos.dados.gif;
      arqSegredos.dados.gif = { provedor, chave };
      cacheGif.clear();
      const teste = await buscarGifs({ id: conta.id + '-teste' }, '', 1);
      if (teste.erro) {
        if (antes) arqSegredos.dados.gif = antes; else delete arqSegredos.dados.gif;
        return json(res, 400, { erro: teste.erro === 'chave-invalida' ? `A ${provedor === 'klipy' ? 'KLIPY' : 'GIPHY'} recusou essa chave.` : 'Não consegui falar com o serviço de GIFs agora. Tente de novo.' });
      }
      arqSegredos.salvar();
    }
    cacheGif.clear();
    transmitir({ t: 'gifs-config', gifs: !!provedorGif() });
    console.log(`GIFs: ${provedorGif() ? 'ativados (' + provedorGif().provedor + ')' : 'desativados'} por ${conta.usuario}`);
    return json(res, 200, { ok: true, provedor: provedorGif()?.provedor || null });
  }
  if (p === '/api/monitor') {
    if (!conta.admin) return json(res, 403, { erro: 'Só administradores podem ver o monitor.' });
    return json(res, 200, relatorioMonitor());
  }
  if (p === '/api/backup') {
    if (!conta.admin) return json(res, 403, { erro: 'Só administradores podem baixar o backup.' });
    const dados = montarBackup();
    res.writeHead(200, {
      'Content-Type': 'application/gzip', 'Content-Length': dados.length, 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="resencord-backup-${hojeISO()}.json.gz"`,
    });
    return res.end(dados);
  }
  return json(res, 404, { erro: 'Não encontrado' });
}

function upload(req, res, url) {
  const contaUp = contaDaSessao(tokenDoPedido(req));
  if (!contaUp) return json(res, 401, { erro: 'Sessão expirada.' });
  if (!limitar(contaUp.id, 'upload', 40, 10 * 60e3)) return json(res, 429, { erro: 'Arquivos demais em pouco tempo. Espere alguns minutos.' });
  const tipo = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const nomeOriginal = str(url.searchParams.get('nome'), 200);
  let ext = EXT_DO_TIPO[tipo];
  if (!ext || !tipo.startsWith('image/')) {
    const doNome = (/\.([a-z0-9]{1,8})$/i.exec(nomeOriginal)?.[1] || '').toLowerCase().replace(/^jpeg$/, 'jpg');
    if (doNome && !['png', 'jpg', 'gif', 'webp'].includes(doNome)) ext = doNome; // imagem só vale com o tipo certo
    else if (!ext) ext = 'bin';
  }
  if (Number(req.headers['content-length']) > MAX_UPLOAD) return json(res, 413, { erro: 'Arquivo maior que 50 MB.' });
  const nome = crypto.randomBytes(16).toString('hex') + '.' + ext;
  const destino = path.join(UPLOAD_DIR, nome);
  const out = fs.createWriteStream(destino);
  let total = 0;
  let abortado = false;
  req.on('data', (d) => {
    total += d.length;
    if (total > MAX_UPLOAD && !abortado) {
      abortado = true;
      out.destroy();
      fs.unlink(destino, () => {});
      json(res, 413, { erro: 'Arquivo maior que 50 MB.' });
      req.destroy();
    }
  });
  req.pipe(out);
  out.on('finish', () => { if (!abortado) json(res, 200, { url: '/uploads/' + nome, tamanho: total, tipo: TIPO_EXT[ext] || 'outro' }); });
  out.on('error', () => { if (!abortado) json(res, 500, { erro: 'Falha ao salvar.' }); });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }

  if (req.method === 'GET' && p === '/config') return json(res, 200, { servidor: NOME_SERVIDOR, precisaConvite: !!convite(), versao: VERSAO, linkApp: LINK_APP });
  // usado pelo atualizador automático (só responde pra própria máquina, nunca pela internet)
  if (req.method === 'GET' && p === '/status') {
    const local = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'];
    if (!local) { res.writeHead(404); return res.end(); }
    // o atualizador só espera a call acabar se ESPERAR_CALL=1; por padrão atualiza na hora
    // (os apps recarregam e voltam sozinhos pra mesma sala)
    const emVoz = [...conectados.values()].filter((c) => c.voz).length;
    return json(res, 200, { versao: VERSAO, online: online().length, emVoz: process.env.ESPERAR_CALL === '1' ? emVoz : 0, pessoasEmCall: emVoz });
  }
  if (req.method === 'POST' && p.startsWith('/api/')) {
    return api(req, res, p).catch((e) => { console.error(e); if (!res.headersSent) json(res, 500, { erro: 'Erro no servidor.' }); });
  }
  if (req.method === 'POST' && p === '/upload') return upload(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (p.startsWith('/uploads/')) return servirArquivo(req, res, UPLOAD_DIR, p.slice('/uploads'.length), true);
  return servirArquivo(req, res, PUBLIC_DIR, p === '/' ? '/index.html' : p, false);
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  const chave = req.headers['sec-websocket-key'];
  if (url.pathname !== '/ws' || !chave) return socket.destroy();
  const aceite = crypto.createHash('sha1').update(chave + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${aceite}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 30000);
  novaConexao(new Conexao(socket));
});

server.listen(PORT, process.env.HOST || undefined, () => {
  console.log(`\n  ${NOME_SERVIDOR} rodando em http://localhost:${PORT}`);
  console.log(convite() ? `  Código de convite: ${convite()}` : '  Cadastro aberto (defina CODIGO_CONVITE=... para exigir convite)');
  console.log(process.env.TURN_URL ? '  TURN configurado' : '  Sem TURN (só STUN) — veja o README se alguém não conseguir ouvir');
  console.log(`  Contas cadastradas: ${Object.keys(contas).length}`);
  console.log(`  Versão: ${VERSAO}\n`);
});

// backup diário dos dados (fica em DATA_DIR/backups, guarda os últimos 14 dias)
function backupSeVencido() {
  if (!Object.keys(contas).length) return;
  if (Date.now() - (arqConfig.dados.ultimoBackup || 0) < 23 * 3600e3) return;
  try { fazerBackup(); } catch (e) { console.error('Backup falhou:', e.message); }
}
setTimeout(backupSeVencido, 60e3).unref();
setInterval(backupSeVencido, 3600e3).unref();

function salvarESair() {
  for (const a of TODOS_ARQUIVOS) if (a.pendente()) a.salvarAgora();
  process.exit(0);
}
process.on('SIGINT', salvarESair);
process.on('SIGTERM', salvarESair);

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
 *   DATA_DIR        pasta onde ficam contas, histórico e imagens (padrão ./data)
 *
 * Comandos de administração (rode com o servidor PARADO):
 *   node server.js --listar-contas
 *   node server.js --resetar-senha <usuario> <nova-senha>
 *   node server.js --tornar-admin <usuario> | --remover-admin <usuario> | --desbanir <usuario>
 *   node server.js --apagar-conta <usuario>
 */

const http = require('http');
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
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD = 10 * 1024 * 1024;
const MAX_WS_MSG = 1024 * 1024;
const HISTORICO_MAX = 1000;
const HISTORICO_ENVIO = 150;
const SESSAO_DIAS = 180;

const slug = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'canal';
const lista = (v, padrao) => (v || padrao).split(',').map((s) => s.trim()).filter(Boolean);

const canais = {
  texto: lista(process.env.CANAIS_TEXTO, 'geral,jogos,memes').map((n) => ({ id: 't-' + slug(n), nome: slug(n) })),
  voz: lista(process.env.CANAIS_VOZ, 'Sala 1,Sala 2').map((n) => ({ id: 'v-' + slug(n), nome: n })),
};

const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
if (process.env.TURN_URL) {
  ice.push({ urls: lista(process.env.TURN_URL, ''), username: process.env.TURN_USUARIO || '', credential: process.env.TURN_SENHA || '' });
}

const CORES = ['#5865f2', '#eb459e', '#3ba55c', '#faa61a', '#ed4245', '#f47b67', '#00b0f4', '#9b84ec', '#e67e22', '#1abc9c', '#57f287', '#fee75c'];
const RE_COR = /^#[0-9a-f]{6}$/i;
const RE_UPLOAD = /^\/uploads\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/;
const RE_USUARIO = /^[a-z0-9_.]{3,20}$/;

// versão = impressão digital dos arquivos do app; quando muda, os navegadores recarregam sozinhos
function calcularVersao() {
  const h = crypto.createHash('sha1');
  const arquivos = ['server.js', ...fs.readdirSync(PUBLIC_DIR).sort().map((n) => path.join('public', n))];
  for (const f of arquivos) {
    try { h.update(f); h.update(fs.readFileSync(path.join(__dirname, f))); } catch { /* ignora */ }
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
const mensagens = arqMensagens.dados;
const contas = arqContas.dados.contas;
const sessoes = arqSessoes.dados;
for (const c of canais.texto) if (!Array.isArray(mensagens[c.id])) mensagens[c.id] = [];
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
garantirAdmin();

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
const STATUS = ['online', 'ausente', 'ocupado', 'invisivel'];
const perfilPublico = (c) => ({
  id: c.id, usuario: c.usuario, nome: c.nome, cor: c.cor, avatar: c.avatar || null,
  admin: !!c.admin, banida: !!c.banida, statusTexto: c.statusTexto || '',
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
setInterval(() => { const agora = Date.now(); for (const [ip, t] of tentativas) if (t.ate < agora) tentativas.delete(ip); }, 60e3).unref();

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
    } else {
      console.log('Uso:\n  node server.js --listar-contas\n  node server.js --resetar-senha <usuario> <nova-senha>\n  node server.js --tornar-admin <usuario>\n  node server.js --remover-admin <usuario>\n  node server.js --desbanir <usuario>\n  node server.js --apagar-conta <usuario>');
      process.exit(1);
    }
    process.exit(0);
  })();
  return;
}

// ---------------------------------------------------------------- estado em memória
/** conexões autenticadas: cid -> { cid, uid, conn, voz, mudo, surdo, tela } */
const conectados = new Map();

// presença: quem aparece online e com qual status (invisível não aparece)
function online() {
  const porConta = new Map();
  for (const c of conectados.values()) {
    const p = porConta.get(c.uid) || { todasAusentes: true };
    if (!c.ausente) p.todasAusentes = false;
    porConta.set(c.uid, p);
  }
  const lista = [];
  for (const [uid, p] of porConta) {
    const conta = contas[uid];
    if (!conta) continue;
    const escolhido = conta.status || 'online';
    if (escolhido === 'invisivel') continue;
    lista.push({ uid, status: escolhido === 'online' && p.todasAusentes ? 'ausente' : escolhido });
  }
  return lista;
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
  send(str) { this._frame(0x1, Buffer.from(str, 'utf8')); }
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

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function novaConexao(conn) {
  conexoes.add(conn);
  let eu = null;

  conn.onclose = () => {
    conexoes.delete(conn);
    if (!eu) return;
    conectados.delete(eu.cid);
    avisarPresenca();
    if (eu.voz) transmitir({ t: 'voz', voz: estadoVoz() });
  };

  conn.onmessage = (m) => {
    if (!eu) {
      if (m.t !== 'entrar') return;
      const conta = contaDaSessao(m.token);
      if (!conta) {
        conn.send(JSON.stringify({ t: 'erro', codigo: 'sessao', msg: 'Sua sessão expirou. Entre de novo.' }));
        return setTimeout(() => conn.close(), 100);
      }
      eu = { cid: crypto.randomBytes(8).toString('hex'), uid: conta.id, token: m.token, conn, voz: null, mudo: false, surdo: false, tela: false, ausente: false };
      conectados.set(eu.cid, eu);
      const historico = {};
      for (const c of canais.texto) historico[c.id] = mensagens[c.id].slice(-HISTORICO_ENVIO);
      conn.send(JSON.stringify({
        t: 'bemvindo', versao: VERSAO, id: eu.cid, uid: conta.id, servidor: NOME_SERVIDOR, canais, historico,
        perfis: todosPerfis(), online: online(), voz: estadoVoz(), ice,
        meuStatus: conta.status || 'online', convite: conta.admin ? convite() : undefined,
      }));
      transmitir({ t: 'online', online: online() }, eu.cid);
      return;
    }

    // sessão revogada (logout em outro lugar, senha resetada)
    const conta = contas[eu.uid];
    if (!conta || conta.banida || !sessoes[chaveSessao(eu.token)]) {
      conn.send(JSON.stringify({ t: 'erro', codigo: 'sessao', msg: 'Sua sessão terminou. Entre de novo.' }));
      return conn.close();
    }

    switch (m.t) {
      case 'msg': {
        const canal = canais.texto.find((c) => c.id === m.canal);
        const texto = str(m.texto, 4000).trim();
        const imagem = typeof m.imagem === 'string' && RE_UPLOAD.test(m.imagem) ? m.imagem : null;
        if (!canal || (!texto && !imagem)) return;
        const msg = { id: crypto.randomBytes(6).toString('hex'), canal: canal.id, uid: conta.id, autor: conta.nome, cor: conta.cor, texto, imagem, ts: Date.now() };
        if (typeof m.resposta === 'string') {
          const orig = mensagens[canal.id].find((x) => x.id === m.resposta);
          if (orig) msg.resposta = { id: orig.id, uid: orig.uid, autor: orig.autor, texto: (orig.texto || '').slice(0, 140), imagem: !!orig.imagem };
        }
        const arr = mensagens[canal.id];
        arr.push(msg);
        if (arr.length > HISTORICO_MAX) arr.splice(0, arr.length - HISTORICO_MAX);
        arqMensagens.salvar();
        transmitir({ t: 'msg', msg });
        break;
      }
      case 'apagar': {
        const arr = mensagens[m.canal];
        const i = arr ? arr.findIndex((x) => x.id === m.id) : -1;
        if (i < 0 || (arr[i].uid !== conta.id && !conta.admin)) return;
        arr.splice(i, 1);
        arqMensagens.salvar();
        transmitir({ t: 'apagada', canal: m.canal, id: m.id });
        break;
      }
      case 'digitando':
        if (canais.texto.some((c) => c.id === m.canal)) transmitir({ t: 'digitando', canal: m.canal, uid: conta.id }, eu.cid);
        break;
      case 'perfil': {
        const nome = str(m.nome, 32).trim();
        if (nome) conta.nome = nome;
        if (typeof m.cor === 'string' && RE_COR.test(m.cor)) conta.cor = m.cor;
        if (m.avatar === null) conta.avatar = null;
        else if (typeof m.avatar === 'string' && RE_UPLOAD.test(m.avatar)) conta.avatar = m.avatar;
        arqContas.salvar();
        transmitir({ t: 'perfil', perfil: perfilPublico(conta) });
        break;
      }
      case 'status': {
        if (STATUS.includes(m.status)) conta.status = m.status;
        if (typeof m.texto === 'string') conta.statusTexto = str(m.texto, 60).trim();
        arqContas.salvar();
        transmitir({ t: 'perfil', perfil: perfilPublico(conta) });
        avisarPresenca();
        conn.send(JSON.stringify({ t: 'meu-status', status: conta.status || 'online' }));
        break;
      }
      case 'ausencia':
        if (eu.ausente !== !!m.ausente) { eu.ausente = !!m.ausente; avisarPresenca(); }
        break;
      // ---- administração
      case 'banir':
      case 'desbanir':
      case 'admin': {
        if (!conta.admin) return;
        const alvo = contas[m.uid];
        if (!alvo || alvo.id === conta.id) return;
        if (m.t === 'banir') {
          if (alvo.admin) return conn.send(JSON.stringify({ t: 'aviso', msg: 'Tire o cargo de administrador antes de banir.' }));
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
          }
        }
        arqContas.salvar();
        transmitir({ t: 'perfil', perfil: perfilPublico(alvo) });
        avisarPresenca();
        break;
      }
      case 'novo-convite': {
        if (!conta.admin) return;
        arqConfig.dados.convite = crypto.randomBytes(5).toString('hex');
        arqConfig.salvar();
        for (const c of conectados.values()) if (contas[c.uid]?.admin) c.conn.send(JSON.stringify({ t: 'convite', codigo: convite() }));
        break;
      }
      case 'voz-entrar': {
        if (!canais.voz.some((c) => c.id === m.canal)) return;
        eu.voz = m.canal;
        eu.tela = false;
        eu.mudo = !!m.mudo;
        eu.surdo = !!m.surdo;
        const pares = [...conectados.values()].filter((c) => c.voz === m.canal && c.cid !== eu.cid).map((c) => c.cid);
        transmitir({ t: 'voz', voz: estadoVoz() });
        conn.send(JSON.stringify({ t: 'voz-pares', canal: m.canal, pares }));
        break;
      }
      case 'voz-sair':
        if (!eu.voz) return;
        eu.voz = null;
        eu.tela = false;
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
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const EXT_IMAGEM = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

function servirArquivo(res, base, rel, cacheLongo) {
  const alvo = path.resolve(base, '.' + rel);
  if (!alvo.startsWith(base + path.sep)) { res.writeHead(404); return res.end(); }
  fs.stat(alvo, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(alvo).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': cacheLongo ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(alvo).pipe(res);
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
    const nome = str(corpo.nome, 32).trim() || usuario;
    if (convite() && !iguaisSeguro(str(corpo.convite, 200).trim(), convite())) {
      registrarFalha(req);
      return json(res, 403, { erro: 'Código de convite incorreto.', campo: 'convite' });
    }
    if (!RE_USUARIO.test(usuario)) return json(res, 400, { erro: 'Use de 3 a 20 caracteres: letras minúsculas, números, ponto ou _.', campo: 'usuario' });
    if (senha.length < 6) return json(res, 400, { erro: 'A senha precisa ter pelo menos 6 caracteres.', campo: 'senha' });
    if (contaPorUsuario(usuario)) return json(res, 409, { erro: 'Esse nome de usuário já está em uso.', campo: 'usuario' });
    const conta = { id: crypto.randomBytes(8).toString('hex'), usuario, nome, cor: CORES[Object.keys(contas).length % CORES.length], avatar: null, criado: Date.now() };
    await definirSenha(conta, senha);
    contas[conta.id] = conta;
    garantirAdmin();
    arqContas.salvar();
    transmitir({ t: 'perfil', perfil: perfilPublico(conta) });
    console.log(`Nova conta: ${usuario}${conta.admin ? ' (administrador(a))' : ''}`);
    return json(res, 200, { token: criarSessao(conta) });
  }

  if (p === '/api/entrar') {
    if (excedeuLimite(req)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    const conta = contaPorUsuario(str(corpo.usuario, 40).trim().toLowerCase());
    const ok = conta ? await conferirSenha(conta, str(corpo.senha, 200)) : (await hashSenha('x', 'y'), false);
    if (!ok) { registrarFalha(req); return json(res, 401, { erro: 'Usuário ou senha incorretos.' }); }
    if (conta.banida) return json(res, 403, { erro: 'Você foi banido(a) deste servidor.' });
    return json(res, 200, { token: criarSessao(conta) });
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
  return json(res, 404, { erro: 'Não encontrado' });
}

function upload(req, res) {
  if (!contaDaSessao(tokenDoPedido(req))) return json(res, 401, { erro: 'Sessão expirada.' });
  const ext = EXT_IMAGEM[(req.headers['content-type'] || '').split(';')[0].trim()];
  if (!ext) return json(res, 415, { erro: 'Só imagens PNG, JPG, GIF ou WEBP.' });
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
      json(res, 413, { erro: 'Imagem maior que 10 MB.' });
      req.destroy();
    }
  });
  req.pipe(out);
  out.on('finish', () => { if (!abortado) json(res, 200, { url: '/uploads/' + nome }); });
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
    return json(res, 200, { versao: VERSAO, online: online().length, emVoz: [...conectados.values()].filter((c) => c.voz).length });
  }
  if (req.method === 'POST' && p.startsWith('/api/')) {
    return api(req, res, p).catch((e) => { console.error(e); if (!res.headersSent) json(res, 500, { erro: 'Erro no servidor.' }); });
  }
  if (req.method === 'POST' && p === '/upload') return upload(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (p.startsWith('/uploads/')) return servirArquivo(res, UPLOAD_DIR, p.slice('/uploads'.length), true);
  return servirArquivo(res, PUBLIC_DIR, p === '/' ? '/index.html' : p, false);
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

function salvarESair() {
  for (const a of [arqMensagens, arqContas, arqSessoes, arqConfig]) if (a.pendente()) a.salvarAgora();
  process.exit(0);
}
process.on('SIGINT', salvarESair);
process.on('SIGTERM', salvarESair);

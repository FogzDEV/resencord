'use strict';
/* global $, estado, eu, perfil, esc, enviar, aviso, embrulhar, inMsg, ajustarAltura, infoCanal, fmtHora, htmlAvatar, abrirFormulario */
// ================================================================== moderação: freio de flood e modo lento
// O servidor decide tudo (server.js → "anti-spam"); aqui só mostra: o texto segurado volta pra caixa
// e o modo lento (se o admin ligar num canal) aparece em cima da caixa com o tempo que falta.
// Não existe castigo/silenciar: é um servidor de amigos.

const mod = {
  dif: 0, // relógio do servidor - relógio daqui
  lento: {}, // canal -> segundos
  config: null, // só admins recebem
  ultimoEnvio: {}, // canal -> quando eu mandei a última (relógio daqui)
};
const eDM = (canal) => infoCanal(canal).tipo === 'dm';
function tempoTexto(ms) {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

// quanto falta pra eu poder mandar no canal (modo lento); admins não esperam
function esperaLento(canal = estado.canalAtual) {
  const seg = !canal || eDM(canal) || eu()?.admin ? 0 : Number(mod.lento[canal]) || 0;
  return { seg, falta: seg ? Math.max(0, (mod.ultimoEnvio[canal] || 0) + seg * 1000 - Date.now()) : 0 };
}

// ---------------------------------------------------------------- caixa de mensagem
function atualizarCompositor() {
  if (!estado.uid) return;
  const barra = $('#barra-lento');
  const { seg, falta } = esperaLento();
  barra.hidden = !seg;
  if (seg) {
    barra.classList.toggle('esperando', falta > 0);
    barra.textContent = falta > 0 ? `🐢 Modo lento: espere ${tempoTexto(falta)} pra mandar outra mensagem` : `🐢 Modo lento ligado: uma mensagem a cada ${tempoTexto(seg * 1000)}`;
  }
}
setInterval(atualizarCompositor, 1000);

// trocar de canal: a barra do modo lento passa a ser a do canal novo
embrulhar('mostrarVista', (orig) => function (...a) {
  const r = orig.apply(this, a);
  atualizarCompositor();
  return r;
});
// segura o envio antes de mandar (o texto fica na caixa)
embrulhar('enviarTexto', (orig) => function (...a) {
  const { falta } = esperaLento();
  if (falta > 0 && inMsg.value.trim() && !inMsg.value.trim().startsWith('/')) return aviso(`🐢 Modo lento: espere ${tempoTexto(falta)}.`);
  return orig.apply(this, a);
});

// ---------------------------------------------------------------- mensagens do servidor
embrulhar('tratar', (orig) => function (m) {
  const r = orig.apply(this, arguments);
  if (m.t === 'bemvindo') {
    mod.dif = (m.agora || Date.now()) - Date.now();
    mod.lento = m.modoLento || {};
    mod.config = m.antispam || null;
    atualizarCompositor();
  } else if (m.t === 'msg' && m.msg?.uid === estado.uid) {
    mod.ultimoEnvio[m.msg.canal] = Date.now();
  }
  return r;
});
embrulhar('tratarExtra', (orig) => function (m) {
  switch (m.t) {
    case 'bloqueada':
      aviso('🛡️ ' + m.motivo, 6000);
      if (m.lento && m.falta > 0) {
        const { seg } = esperaLento(m.canal);
        mod.ultimoEnvio[m.canal] = Date.now() + m.falta - seg * 1000;
      }
      // devolve o texto pra caixa, pra não perder o que foi escrito
      if (m.texto && m.canal === estado.canalAtual && !inMsg.value.trim()) {
        inMsg.value = m.texto;
        ajustarAltura();
      }
      atualizarCompositor();
      return;
    case 'modo-lento':
      mod.lento = m.modoLento || {};
      atualizarCompositor();
      renderSpamAdmin();
      return;
    case 'antispam':
      mod.config = m.config;
      renderSpamAdmin();
      return;
    default:
      return orig.apply(this, arguments);
  }
});

// ---------------------------------------------------------------- painel de administração
const CAMPOS_SPAM = { msgs: '#spam-msgs', segundos: '#spam-segundos', repetidas: '#spam-repetidas', mencoes: '#spam-mencoes', linhas: '#spam-linhas', linksContaNova: '#spam-links' };
const TEMPOS_LENTO = [[0, 'desligado'], [5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min'], [900, '15 min'], [1800, '30 min'], [3600, '1 h']];
function renderSpamAdmin() {
  const box = $('#adm-spam');
  if (!box || !eu()?.admin || !$('#dlg-config').open) return;
  const cfg = mod.config;
  if (cfg) {
    const ativo = $('#spam-ativo');
    if (document.activeElement !== ativo) ativo.checked = !!cfg.ativo;
    for (const [k, sel] of Object.entries(CAMPOS_SPAM)) {
      const inp = $(sel);
      if (document.activeElement !== inp) inp.value = cfg[k];
      inp.disabled = !cfg.ativo;
    }
  }
  const lento = $('#spam-lento');
  if (!lento.contains(document.activeElement)) {
    lento.innerHTML = estado.canais.texto.map((c) => `<label># ${esc(c.nome)}<select data-lento="${esc(c.id)}">${TEMPOS_LENTO.map(([s, n]) => `<option value="${s}" ${Number(mod.lento[c.id] || 0) === s ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('');
  }
}
embrulhar('renderAdmin', (orig) => function (...a) { const r = orig.apply(this, a); renderSpamAdmin(); return r; });
let salvarSpamT = null;
function salvarSpam() {
  clearTimeout(salvarSpamT);
  salvarSpamT = setTimeout(() => {
    const config = { ativo: $('#spam-ativo').checked };
    for (const [k, sel] of Object.entries(CAMPOS_SPAM)) config[k] = Number($(sel).value);
    enviar({ t: 'antispam-config', config });
  }, 500);
}
$('#adm-spam').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-lento]');
  if (sel) return enviar({ t: 'modo-lento', canal: sel.dataset.lento, segundos: Number(sel.value) });
  if (e.target.closest('input')) salvarSpam();
});
setInterval(() => { if ($('#dlg-config').open && document.activeElement?.closest?.('#adm-spam') == null) renderSpamAdmin(); }, 15000);

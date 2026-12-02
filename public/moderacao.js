'use strict';
/* global $, estado, eu, perfil, esc, enviar, aviso, embrulhar, inMsg, ajustarAltura, infoCanal, fmtHora, htmlAvatar, abrirFormulario */
// ================================================================== moderação: anti-spam, modo lento e silenciar
// O servidor decide tudo (server.js → "anti-spam"); aqui só mostra: o texto bloqueado volta pra caixa,
// o modo lento aparece em cima da caixa com o tempo que falta, e quem está silenciado vê a caixa travada.

const mod = {
  dif: 0, // relógio do servidor - relógio daqui
  lento: {}, // canal -> segundos
  castigoAte: 0, // no relógio daqui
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
const castigoDe = (p) => (p?.castigo ? p.castigo - mod.dif : 0);

// quanto falta pra eu poder mandar no canal (modo lento); admins não esperam
function esperaLento(canal = estado.canalAtual) {
  const seg = !canal || eDM(canal) || eu()?.admin ? 0 : Number(mod.lento[canal]) || 0;
  return { seg, falta: seg ? Math.max(0, (mod.ultimoEnvio[canal] || 0) + seg * 1000 - Date.now()) : 0 };
}

// ---------------------------------------------------------------- caixa de mensagem
function atualizarCompositor() {
  if (!estado.uid) return;
  const agora = Date.now();
  const castigado = mod.castigoAte > agora;
  if (castigado) {
    if (inMsg.dataset.ph === undefined) inMsg.dataset.ph = inMsg.placeholder;
    inMsg.placeholder = `🔇 Você está silenciado(a) no chat até ${fmtHora.format(mod.castigoAte)} (falta ${tempoTexto(mod.castigoAte - agora)})`;
  } else if (inMsg.dataset.ph !== undefined) {
    inMsg.placeholder = inMsg.dataset.ph;
    delete inMsg.dataset.ph;
  }
  inMsg.disabled = castigado;
  for (const id of ['#btn-anexo', '#btn-gravar']) { const b = $(id); if (b) b.disabled = castigado; }
  document.body.classList.toggle('castigado', castigado);

  const barra = $('#barra-lento');
  const { seg, falta } = esperaLento();
  barra.hidden = !seg || castigado;
  if (seg) {
    barra.classList.toggle('esperando', falta > 0);
    barra.textContent = falta > 0 ? `🐢 Modo lento: espere ${tempoTexto(falta)} pra mandar outra mensagem` : `🐢 Modo lento ligado: uma mensagem a cada ${tempoTexto(seg * 1000)}`;
  }
}
setInterval(atualizarCompositor, 1000);

// trocar de canal muda o texto da caixa: reaplica o "silenciado"
embrulhar('mostrarVista', (orig) => function (...a) {
  delete inMsg.dataset.ph;
  const r = orig.apply(this, a);
  atualizarCompositor();
  return r;
});
// segura o envio antes de mandar (o texto fica na caixa)
embrulhar('enviarTexto', (orig) => function (...a) {
  if (mod.castigoAte > Date.now()) return aviso(`🔇 Você está silenciado(a) no chat por mais ${tempoTexto(mod.castigoAte - Date.now())}.`);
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
    mod.castigoAte = m.castigoFalta > 0 ? Date.now() + m.castigoFalta : 0;
    atualizarCompositor();
  } else if (m.t === 'msg' && m.msg?.uid === estado.uid) {
    mod.ultimoEnvio[m.msg.canal] = Date.now();
  } else if (m.t === 'perfil') {
    if (m.perfil?.id === estado.uid) { mod.castigoAte = castigoDe(m.perfil); atualizarCompositor(); }
    renderSpamAdmin();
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
      if (m.castigo && m.falta > 0) mod.castigoAte = Date.now() + m.falta;
      // devolve o texto pra caixa, pra não perder o que foi escrito
      if (m.texto && m.canal === estado.canalAtual && !inMsg.value.trim()) {
        inMsg.value = m.texto;
        ajustarAltura();
      }
      atualizarCompositor();
      return;
    case 'castigo':
      mod.castigoAte = m.falta > 0 ? Date.now() + m.falta : 0;
      if (m.falta > 0) aviso(`🔇 Você foi silenciado(a) no chat por ${tempoTexto(m.falta)}${m.motivo ? ` (${m.motivo})` : ''}. Ainda dá pra ler e ficar na call.`, 8000);
      else aviso('🔊 Você pode mandar mensagens de novo.');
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

// ---------------------------------------------------------------- silenciar alguém (admin)
const DURACOES = [[1, '1 minuto'], [5, '5 minutos'], [10, '10 minutos'], [60, '1 hora'], [1440, '1 dia'], [10080, '1 semana']];
function abrirCastigar(uid) {
  const p = perfil(uid);
  abrirFormulario({
    titulo: `Silenciar ${p.nome} no chat`,
    ok: 'Silenciar',
    corpo: `<div class="form-campos"><p class="castigo-explica">${esc(p.nome)} continua lendo e entrando nas calls, mas não manda mensagem, reação nem som até acabar o tempo.</p>
      <div class="castigo-tempos">${DURACOES.map(([min, nome], i) => `<label class="check"><input type="radio" name="castigo-min" value="${min}" ${i === 2 ? 'checked' : ''}> ${nome}</label>`).join('')}</div>
      <label>Motivo <small>(opcional, aparece pra pessoa)</small><input id="castigo-motivo" maxlength="120" placeholder="ex: flood no #geral"></label></div>`,
    aoEnviar: (c) => {
      enviar({ t: 'castigar', uid, minutos: Number(c.querySelector('[name="castigo-min"]:checked').value), motivo: c.querySelector('#castigo-motivo').value.trim() });
    },
  });
}
window.abrirCastigar = abrirCastigar;

// ---------------------------------------------------------------- painel de administração
const CAMPOS_SPAM = { msgs: '#spam-msgs', segundos: '#spam-segundos', repetidas: '#spam-repetidas', mencoes: '#spam-mencoes', linhas: '#spam-linhas', linksContaNova: '#spam-links', castigo: '#spam-castigo' };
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
  const agora = Date.now();
  const lista = Object.values(estado.perfis).filter((p) => castigoDe(p) > agora);
  $('#spam-castigados').innerHTML = lista.length ? lista.map((p) => `<div class="adm-linha">${htmlAvatar(p, 'mini')}<span class="nome">${esc(p.nome)}<small>até ${fmtHora.format(castigoDe(p))} (falta ${tempoTexto(castigoDe(p) - agora)})</small></span>
      <button type="button" class="btn pequeno" data-descastigar="${esc(p.id)}">Tirar silêncio</button></div>`).join('')
    : '<small>Ninguém silenciado. Pra silenciar alguém na mão, clique com o botão direito na pessoa → "Silenciar no chat…".</small>';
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
$('#adm-spam').addEventListener('click', (e) => {
  const b = e.target.closest('[data-descastigar]');
  if (b) enviar({ t: 'castigar', uid: b.dataset.descastigar, minutos: 0 });
});
setInterval(() => { if ($('#dlg-config').open && document.activeElement?.closest?.('#adm-spam') == null) renderSpamAdmin(); }, 15000);

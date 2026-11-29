'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Ponte entre a página do Resencord e o app de computador.
// A página só recebe estas funções; nada do Node.js fica exposto.
const ouvir = (canal, cb) => {
  if (typeof cb !== 'function') return;
  ipcRenderer.removeAllListeners(canal);
  ipcRenderer.on(canal, (e, ...dados) => cb(...dados));
};

contextBridge.exposeInMainWorld('resencordDesktop', {
  plataforma: process.platform,
  // aperte-para-falar com o jogo na frente
  capturarTecla: () => ipcRenderer.invoke('ptt:capturar'),
  cancelarCaptura: () => ipcRenderer.send('ptt:cancelar'),
  definirPTT: (alvo) => ipcRenderer.invoke('ptt:definir', alvo || null),
  aoPTT: (cb) => ouvir('ptt', (apertado) => cb(!!apertado)),
  // Ctrl+Shift+X salva o clipe da transmissão
  aoClipe: (cb) => ouvir('clipe', () => cb()),
  // jogo aberto agora (pra mostrar "Jogando X")
  aoJogo: (cb) => { ouvir('jogo', (jogo) => cb(typeof jogo === 'string' ? jogo : null)); ipcRenderer.send('jogo:ativar'); },
  aviso: (titulo, corpo) => ipcRenderer.send('aviso', String(titulo || ''), String(corpo || '')),
  // bolinha vermelha com o número de menções em cima do ícone na barra de tarefas (png em data URL, vazio = tira)
  badge: (png, n) => ipcRenderer.send('badge', typeof png === 'string' ? png : '', Number(n) || 0),
  // botões "voltar"/"avançar" do mouse e do teclado (pra trocar de conversa)
  aoNavegar: (cb) => ouvir('navegar', (dir) => cb(dir === 'frente' ? 'frente' : 'voltar')),
  // atalhos globais (funcionam dentro do jogo): { mudo, surdo, clipe } no formato do Electron; vazio = desligado
  definirAtalhos: (mapa) => ipcRenderer.invoke('atalhos:definir', {
    mudo: String(mapa?.mudo || ''), surdo: String(mapa?.surdo || ''), clipe: String(mapa?.clipe || ''),
  }),
  aoAtalho: (cb) => ouvir('atalho', (acao) => { if (['mudo', 'surdo', 'clipe'].includes(acao)) cb(acao); }),
});

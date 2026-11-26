'use strict';
const { contextBridge } = require('electron');

// Avisa a página que ela está rodando dentro do app de computador.
contextBridge.exposeInMainWorld('resencordDesktop', {
  plataforma: process.platform,
});

'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('seletor', {
  listar: () => ipcRenderer.invoke('seletor:listar'),
  escolher: (escolha) => ipcRenderer.send('seletor:escolher', escolha),
});

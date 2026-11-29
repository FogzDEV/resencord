'use strict';
// Testes da escolha do jogo (node teste-jogos.js). No Windows também roda o PowerShell de verdade uma vez.
const assert = require('assert');
const { identificar, montarScript } = require('./jogos');

const RB = 'RobloxPlayerBeta|C:\\Users\\a\\AppData\\Local\\Roblox\\Versions\\v\\RobloxPlayerBeta.exe';
const FN = 'FortniteClient-Win64-Shipping|';
const m = new Map();
assert.equal(identificar([`${RB}|0|638000000000000000`, `${FN}|2|0`], m, 1000), 'Fortnite', 'Roblox sem janela não conta');
assert.equal(identificar([`${RB}|2|638000000000000000`, `${FN}|3|0`], m, 2000), 'Fortnite', 'primeiro plano ganha');
assert.equal(identificar([`${RB}|2|638000000000000000`, `${FN}|2|0`], m, 3000), 'Fortnite', 'alt-tab mantém o último focado');
assert.equal(identificar([`${RB}|3|638000000000000000`, `${FN}|2|0`], m, 4000), 'Roblox', 'trocou o foco');
assert.equal(identificar([`${RB}|1|638000000000000000`], m, 5000), 'Roblox', 'minimizado ainda conta');
assert.equal(identificar(['#modo|janelas', 'chrome|C:\\x\\chrome.exe|3|1', ''], new Map(), 1), null, 'nada de jogo');
assert.equal(identificar(['Game|D:\\SteamLibrary\\steamapps\\common\\Hollow Knight\\game.exe|2|5', 'EpicGamesLauncher|C:\\x\\Epic Games\\Launcher\\a.exe|3|9'], new Map(), 1), 'Hollow Knight', 'pasta da Steam');
assert.equal(identificar([`${RB}|1|9`, `${FN}|2|0`], new Map(), 1), 'Fortnite', 'visível ganha de minimizado');
assert.equal(identificar(['cs2|C:\\a\\cs2.exe|2|100', 'dota2|C:\\a\\dota2.exe|2|200'], new Map(), 1), 'Dota 2', 'modo antigo: abriu por último');
console.log('escolha do jogo: ok');

if (process.platform === 'win32') {
  const { execFileSync } = require('child_process');
  const saida = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(montarScript(true), 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 120e3 });
  console.log(saida.slice(0, 2000));
  assert.ok(saida.includes('#modo|janelas'), 'o C# das janelas não compilou');
  assert.ok(saida.includes('###FIM###'), 'o script não terminou a volta');
  console.log('PowerShell: ok');
}

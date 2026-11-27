'use strict';
/*
 * Descobre qual jogo está aberto no Windows (pro "Jogando X" do Resencord).
 * Um PowerShell fica rodando em segundo plano e lista os programas abertos a cada 15 segundos.
 * Um jogo é reconhecido pelo nome do executável (lista abaixo) ou pela pasta onde está instalado
 * (bibliotecas da Steam, Epic, Riot, Xbox, EA, Ubisoft e GOG).
 */
const { spawn } = require('child_process');

const CONHECIDOS = {
  'valorant-win64-shipping': 'VALORANT', cs2: 'Counter-Strike 2', csgo: 'Counter-Strike: Global Offensive',
  'league of legends': 'League of Legends', leagueclientux: 'League of Legends', leagueclient: 'League of Legends', 'fortniteclient-win64-shipping': 'Fortnite', robloxplayerbeta: 'Roblox',
  'minecraft.windows': 'Minecraft', gta5: 'GTA V', gta5_enhanced: 'GTA V', 'fivem': 'FiveM (GTA RP)', fivem_gtaprocess: 'FiveM (GTA RP)',
  rocketleague: 'Rocket League', dota2: 'Dota 2', r5apex: 'Apex Legends', r5apex_dx12: 'Apex Legends', overwatch: 'Overwatch 2',
  rainbowsix: 'Rainbow Six Siege', rainbowsix_vulkan: 'Rainbow Six Siege', rainbowsix_be: 'Rainbow Six Siege', tslgame: 'PUBG: Battlegrounds',
  cod: 'Call of Duty', fc24: 'EA SPORTS FC 24', fc25: 'EA SPORTS FC 25', fc26: 'EA SPORTS FC 26', eldenring: 'Elden Ring',
  terraria: 'Terraria', 'stardew valley': 'Stardew Valley', genshinimpact: 'Genshin Impact', 'lethal company': 'Lethal Company',
  phasmophobia: 'Phasmophobia', rustclient: 'Rust', 'deadbydaylight-win64-shipping': 'Dead by Daylight', brawlhalla: 'Brawlhalla',
  'warframe.x64': 'Warframe', pathofexile_x64: 'Path of Exile', pathofexile_x64steam: 'Path of Exile', pathofexile2: 'Path of Exile 2',
  project8: 'Deadlock', 'marvel-win64-shipping': 'Marvel Rivals', helldivers2: 'Helldivers 2', 'palworld-win64-shipping': 'Palworld',
  bg3: "Baldur's Gate 3", bg3_dx11: "Baldur's Gate 3", cyberpunk2077: 'Cyberpunk 2077', rdr2: 'Red Dead Redemption 2',
  discovery: 'THE FINALS', valheim: 'Valheim', sotgame: 'Sea of Thieves', destiny2: 'Destiny 2', wow: 'World of Warcraft',
  hearthstone: 'Hearthstone', 'albion-online': 'Albion Online', blackdesert64: 'Black Desert', lostark: 'Lost Ark',
  left4dead2: 'Left 4 Dead 2', gmod: "Garry's Mod", tf_win64: 'Team Fortress 2', eurotrucks2: 'Euro Truck Simulator 2',
  forzahorizon5: 'Forza Horizon 5', efootball: 'eFootball', 'osu!': 'osu!', geometrydash: 'Geometry Dash', ittakestwo: 'It Takes Two',
  splitfiction: 'Split Fiction', sonsoftheforest: 'Sons of the Forest', dontstarve_steam_x64: "Don't Starve Together", raft: 'Raft',
  factorio: 'Factorio', rimworldwin64: 'RimWorld', repo: 'R.E.P.O.', peak: 'PEAK', 'schedule i': 'Schedule I', hollow_knight: 'Hollow Knight',
  'among us': 'Among Us', fallguys_client_game: 'Fall Guys', cuphead: 'Cuphead', hades: 'Hades', hades2: 'Hades II', celeste: 'Celeste',
  contentwarning: 'Content Warning', starfield: 'Starfield', witcher3: 'The Witcher 3', skyrimse: 'Skyrim', fallout4: 'Fallout 4',
  sekiro: 'Sekiro', darksoulsiii: 'Dark Souls III', monsterhunterwilds: 'Monster Hunter Wilds', monsterhunterworld: 'Monster Hunter: World',
  deltarune: 'Deltarune', undertale: 'Undertale', balatro: 'Balatro', vampiresurvivors: 'Vampire Survivors', 'hytale': 'Hytale',
  'arc raiders': 'ARC Raiders', 'pioneergame': 'ARC Raiders', 'battlefield6': 'Battlefield 6', 'bf6': 'Battlefield 6',
  'hollowknightsilksong': 'Hollow Knight: Silksong', 'silksong': 'Hollow Knight: Silksong', 'thesims4': 'The Sims 4', 'ts4_x64': 'The Sims 4',
};
// pastas onde ficam os jogos instalados por cada loja (o nome da pasta vira o nome do jogo)
const BIBLIOTECAS = [
  /\\steamapps\\common\\([^\\]+)\\/i,
  /\\epic games\\([^\\]+)\\/i,
  /\\riot games\\([^\\]+)\\/i,
  /\\xboxgames\\([^\\]+)\\/i,
  /\\ea games\\([^\\]+)\\/i,
  /\\ubisoft game launcher\\games\\([^\\]+)\\/i,
  /\\gog galaxy\\games\\([^\\]+)\\/i,
];
const PASTAS_IGNORADAS = /^(steamworks shared|steamvr|wallpaper_engine|wallpaper engine|proton.*|steam controller configs|soundpad|lossless scaling|obs studio|spacewar|launcher|epic online services|directxredist|riot client|vcredist|_commonredist|gamesave)$/i;
const PROGRAMAS_IGNORADOS = /crash|unitycrashhandler|easyanticheat|eac_launcher|beservice|battleye|launcher|updater|install|redist|webhelper|cefprocess|uninst|setup|reporter|bugsplat|overlay|helper/i;

const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
  $l = Get-Process | ForEach-Object {
    $j = [int]($_.MainWindowHandle -ne 0)
    if ($_.Path -or $j) {
      $t = 0; try { $t = $_.StartTime.Ticks } catch {}
      $_.ProcessName + '|' + $_.Path + '|' + $j + '|' + $t
    }
  }
  [Console]::Out.WriteLine(($l -join [char]10))
  [Console]::Out.WriteLine('###FIM###')
  [Console]::Out.Flush()
  Start-Sleep -Seconds 15
}`;

function bonito(nome) {
  return nome.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
}

// cada linha: nome|caminho|tem janela (1/0)|horário em que abriu
// Só conta jogo com janela aberta (o Roblox, por exemplo, às vezes fica rodando escondido depois de fechar).
// Com mais de um jogo aberto, vale o que foi aberto por último.
function nomeDoJogo(proc, caminho) {
  if (CONHECIDOS[proc]) return CONHECIDOS[proc];
  if (proc === 'javaw' && /minecraft/i.test(caminho)) return 'Minecraft';
  if (PROGRAMAS_IGNORADOS.test(proc)) return null;
  for (const re of BIBLIOTECAS) {
    const m = re.exec(caminho);
    if (m && !PASTAS_IGNORADAS.test(m[1].trim())) return bonito(m[1]);
  }
  return null;
}
function identificar(linhas) {
  let melhor = null;
  for (const linha of linhas) {
    const [nome = '', caminho = '', janela = '0', inicio = '0'] = linha.split('|');
    if (janela.trim() !== '1') continue;
    const jogo = nomeDoJogo(nome.trim().toLowerCase(), caminho.trim());
    if (!jogo) continue;
    const quando = Number(inicio) || 0;
    if (!melhor || quando > melhor.quando) melhor = { jogo, quando };
  }
  return melhor ? melhor.jogo : null;
}

function iniciarDeteccao(aoMudar) {
  if (process.platform !== 'win32') return () => {};
  let atual;
  let parado = false;
  let ps = null;
  let buffer = '';
  const comecar = () => {
    if (parado) return;
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => {
      buffer += d;
      let fim;
      while ((fim = buffer.indexOf('###FIM###')) >= 0) {
        const bloco = buffer.slice(0, fim);
        buffer = buffer.slice(fim + 9);
        const jogo = identificar(bloco.split(/\r?\n/));
        if (jogo !== atual) { atual = jogo; aoMudar(jogo || null); }
      }
      if (buffer.length > 2e6) buffer = '';
    });
    ps.on('exit', () => { ps = null; if (!parado) setTimeout(comecar, 30e3); });
    ps.on('error', () => { ps = null; });
  };
  comecar();
  return () => { parado = true; try { ps?.kill(); } catch { /* ok */ } };
}

module.exports = { iniciarDeteccao, identificar };

'use strict';
/*
 * Descobre qual jogo está aberto no Windows (pro "Jogando X" do Resencord).
 * Um PowerShell fica rodando em segundo plano e lista, a cada 5 segundos, os programas com janela aberta.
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

// Lista só programas com JANELA DE VERDADE: visível, sem dono (não é popup) e de tamanho normal, ou minimizada.
// Antes valia "tem MainWindowHandle", e o Roblox fechado continua com uma janela escondida — aparecia
// "Jogando Roblox" com só o Fortnite aberto. Também marca qual janela está em primeiro plano.
// Estado: 3 = em primeiro plano, 2 = visível, 1 = minimizada.
const CSHARP = `
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class ResencordJanelas {
  delegate bool Proc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Proc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static string Listar() {
    IntPtr fg = GetForegroundWindow();
    Dictionary<uint, int> m = new Dictionary<uint, int>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true;
      int oculta = 0;
      try { DwmGetWindowAttribute(h, 14, out oculta, 4); } catch { }
      if (oculta != 0) return true;
      int e = 2;
      if (IsIconic(h)) e = 1;
      else {
        RECT r;
        if (!GetWindowRect(h, out r) || r.R - r.L < 200 || r.B - r.T < 150) return true;
      }
      if (h == fg) e = 3;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      int antes;
      if (!m.TryGetValue(pid, out antes) || e > antes) m[pid] = e;
      return true;
    }, IntPtr.Zero);
    StringBuilder sb = new StringBuilder();
    foreach (KeyValuePair<uint, int> kv in m) sb.Append(kv.Key).Append(':').Append(kv.Value).Append(';');
    return sb.ToString();
  }
}`;
function montarScript(umaVez = false) {
  return `
$ErrorActionPreference = 'SilentlyContinue'
$modo = 'janelas'
try { Add-Type -TypeDefinition @'
${CSHARP}
'@ -ErrorAction Stop } catch { $modo = 'antigo' }
[Console]::Out.WriteLine('#modo|' + $modo)
${umaVez ? 'for ($volta = 0; $volta -lt 1; $volta++) {' : 'while ($true) {'}
  if ($modo -eq 'janelas') {
    $estados = @{}
    foreach ($par in ([ResencordJanelas]::Listar() -split ';')) {
      if ($par) { $x = $par -split ':'; $estados[[int]$x[0]] = $x[1] }
    }
    $l = @()
    if ($estados.Count) {
      $l = Get-Process -Id @($estados.Keys) | ForEach-Object {
        $t = 0; try { $t = $_.StartTime.Ticks } catch {}
        $_.ProcessName + '|' + $_.Path + '|' + $estados[$_.Id] + '|' + $t
      }
    }
  } else {
    $l = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
      $t = 0; try { $t = $_.StartTime.Ticks } catch {}
      $_.ProcessName + '|' + $_.Path + '|2|' + $t
    }
  }
  [Console]::Out.WriteLine(($l -join [char]10))
  [Console]::Out.WriteLine('###FIM###')
  [Console]::Out.Flush()
  Start-Sleep -Seconds 5
}`;
}

function bonito(nome) {
  return nome.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
}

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
// cada linha: nome|caminho|estado da janela (3 primeiro plano, 2 visível, 1 minimizada, 0 nenhuma)|quando abriu
// Quem decide é a janela, não o processo: jogo em primeiro plano ganha sempre; senão vale o último jogo
// que esteve em primeiro plano e ainda tem janela; senão o que está visível; por fim o que abriu por último.
// (O Fortnite não deixa ler o horário em que abriu por causa do anti-cheat, então isso fica por último.)
function identificar(linhas, memoria = new Map(), agora = Date.now()) {
  const vistos = new Map();
  for (const linha of linhas) {
    if (!linha || linha.startsWith('#')) continue;
    const [nome = '', caminho = '', est = '0', inicio = '0'] = linha.split('|');
    const estado = Number(est) || 0;
    if (estado < 1) continue;
    const jogo = nomeDoJogo(nome.trim().toLowerCase(), caminho.trim());
    if (!jogo) continue;
    const quando = Number(inicio) || 0;
    const antes = vistos.get(jogo);
    if (!antes || estado > antes.estado) vistos.set(jogo, { jogo, estado, quando: Math.max(quando, antes?.quando || 0) });
  }
  for (const c of vistos.values()) if (c.estado === 3) memoria.set(c.jogo, agora);
  for (const [jogo, t] of memoria) if (!vistos.has(jogo) && agora - t > 6 * 3600e3) memoria.delete(jogo);
  const lista = [...vistos.values()].sort((a, b) =>
    (b.estado === 3) - (a.estado === 3)
    || (memoria.get(b.jogo) || 0) - (memoria.get(a.jogo) || 0)
    || b.estado - a.estado
    || b.quando - a.quando);
  return lista[0]?.jogo || null;
}

function iniciarDeteccao(aoMudar) {
  if (process.platform !== 'win32') return () => {};
  let atual;
  let parado = false;
  const memoria = new Map(); // jogo -> última vez que esteve em primeiro plano
  let ps = null;
  let buffer = '';
  const comecar = () => {
    if (parado) return;
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(montarScript(), 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    ps.stdout.setEncoding('utf8');
    ps.stdout.on('data', (d) => {
      buffer += d;
      let fim;
      while ((fim = buffer.indexOf('###FIM###')) >= 0) {
        const bloco = buffer.slice(0, fim);
        buffer = buffer.slice(fim + 9);
        const jogo = identificar(bloco.split(/\r?\n/), memoria);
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

module.exports = { iniciarDeteccao, identificar, montarScript };

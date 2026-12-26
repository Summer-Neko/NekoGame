// 自动识别本机已安装的热门游戏：Steam / Epic / 官方启动器 / Windows 安装记录。
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CATEGORY_ORDER = { '二游': 0, '网游': 1, '单机': 2 };
const DEFAULT_POSTER_VERTICAL = './assets/poster_vertical.webp';
const DEFAULT_POSTER_HORIZONTAL = './assets/poster_horizontal.webp';
const DEFAULT_ICON = './assets/icon.png';

// 常见热门游戏目录 / 可执行文件名。目录匹配不区分大小写，也兼容中文 / 英文目录名。
const CATALOG = [
    // ------------------------------------------------ 二游
    {
        id: 'genshin', name: '原神', category: '二游',
        aliases: ['原神', 'Genshin Impact', 'Genshin Impact Game', 'YuanShen'],
        exeNames: ['YuanShen.exe', 'GenshinImpact.exe'],
        exePaths: ['YuanShen.exe', 'GenshinImpact.exe', 'Genshin Impact Game/YuanShen.exe', 'Genshin Impact Game/GenshinImpact.exe']
    },
    {
        id: 'starrail', name: '崩坏：星穹铁道', category: '二游',
        aliases: ['崩坏：星穹铁道', '崩坏:星穹铁道', '崩壞：星穹鐵道', '崩壞:星穹鐵道', 'Honkai: Star Rail', 'Honkai Star Rail', 'Star Rail', 'Star Rail Game'],
        exeNames: ['StarRail.exe'],
        exePaths: ['StarRail.exe', 'Star Rail Game/StarRail.exe']
    },
    {
        id: 'zzz', name: '绝区零', category: '二游',
        aliases: ['绝区零', '絕區零', 'Zenless Zone Zero', 'ZenlessZoneZero', 'ZenlessZoneZero Game', 'Zenless Zone Zero Game'],
        exeNames: ['ZenlessZoneZero.exe'],
        exePaths: ['ZenlessZoneZero.exe', 'ZenlessZoneZero Game/ZenlessZoneZero.exe']
    },
    {
        id: 'wuthering', name: '鸣潮', category: '二游',
        aliases: ['鸣潮', '鳴潮', 'Wuthering Waves', 'Wuthering Waves Game'],
        exeNames: ['Wuthering Waves.exe', 'Client-Win64-Shipping.exe'],
        exePaths: ['Wuthering Waves.exe', 'Wuthering Waves Game/Wuthering Waves.exe',
            'Wuthering Waves Game/Client/Binaries/Win64/Client-Win64-Shipping.exe']
    },
    {
        id: 'arknights', name: '明日方舟', category: '二游',
        aliases: ['明日方舟', 'Arknights'],
        exeNames: ['Arknights.exe'], exePaths: ['Arknights.exe']
    },
    {
        id: 'endfield', name: '明日方舟：终末地', category: '二游',
        aliases: ['明日方舟：终末地', '明日方舟:终末地', '明日方舟：終末地', '明日方舟:終末地', 'Arknights: Endfield', 'Arknights Endfield', 'Endfield'],
        exeNames: ['Endfield.exe'], exePaths: ['Endfield.exe']
    },
    {
        id: 'petitplanet', name: '星布谷地', category: '二游',
        aliases: ['星布谷地', 'PetitPlanet', 'PetitPlanet Game'],
        exeNames: ['PetitPlanet.exe'], exePaths: ['PetitPlanet.exe', 'PetitPlanet Game/PetitPlanet.exe']
    },
    {
        id: 'nexusanima', name: '崩坏：因缘精灵', category: '二游',
        aliases: ['崩坏：因缘精灵', '崩坏:因缘精灵', '崩壞：因緣精靈', '崩壞:因緣精靈', 'Nexus Anima', 'NexusAnima', 'Nexus Anima Game'],
        exeNames: ['NexusAnima.exe'], exePaths: ['NexusAnima.exe', 'Nexus Anima Game/NexusAnima.exe']
    },
    {
        id: 'silverpalace', name: '白银之城', category: '二游',
        aliases: ['白银之城', '白銀之城', 'Silver Palace', 'SilverPalace', 'SilverPalaceLauncherCN', 'SilverPalaceLauncherGlobal'],
        exeNames: ['SilverPalaceClient.exe'],
        exePaths: ['SilverPalaceClient.exe', 'Silver Palace/SilverPalaceClient.exe',
            'Silver Palace/SilverPalace/Binaries/Win64/SilverPalaceClient.exe', 'SilverPalace/Binaries/Win64/SilverPalaceClient.exe']
    },
    {
        id: 'neverness', name: '异环', category: '二游',
        aliases: ['异环', '異環', 'Neverness to Everness', 'Neverness To Everness', 'NevernessToEverness'],
        exeNames: ['HTGame.exe'],
        exePaths: ['Client/WindowsNoEditor/HT/Binaries/Win64/HTGame.exe',
            'WindowsNoEditor/HT/Binaries/Win64/HTGame.exe',
            'HT/Binaries/Win64/HTGame.exe', 'HTGame.exe']
    },
    {
        id: 'honkai3', name: '崩坏3', category: '二游',
        aliases: ['崩坏3', '崩壞3', '崩坏3rd', '崩壞3rd', 'Honkai Impact 3rd'],
        exeNames: ['BH3.exe'], exePaths: ['BH3.exe', 'Game/BH3.exe']
    },
    {
        id: 'snowbreak', name: '尘白禁区', category: '二游',
        aliases: ['尘白禁区', '塵白禁區', 'Snowbreak', 'Snowbreak Containment Zone'],
        exeNames: ['Snowbreak.exe'], exePaths: ['Snowbreak.exe', 'Game/Snowbreak.exe']
    },
    {
        id: 'infinitynikki', name: '无限暖暖', category: '二游',
        aliases: ['无限暖暖', '無限暖暖', 'Infinity Nikki', 'InfinityNikki'],
        exeNames: ['InfinityNikki.exe'], exePaths: ['InfinityNikki.exe']
    },
    // ------------------------------------------------ 网游
    {
        id: 'deltaforce', name: '三角洲行动', category: '网游',
        aliases: ['三角洲行动', '三角洲行動', 'Delta Force', 'DeltaForce'],
        exeNames: ['DeltaForceClient.exe', 'DeltaForceClient-Win64-Shipping.exe'],
        exePaths: ['DeltaForceClient.exe', 'Delta Force/DeltaForceClient.exe',
            'Binaries/Win64/DeltaForceClient-Win64-Shipping.exe', 'Delta Force/Binaries/Win64/DeltaForceClient-Win64-Shipping.exe']
    },
    {
        id: 'lol', name: '英雄联盟', category: '网游',
        aliases: ['英雄联盟', '英雄聯盟', 'League of Legends', 'LeagueOfLegends', 'League of Legends CN'],
        exeNames: ['League of Legends.exe'],
        exePaths: ['Game/League of Legends.exe', 'League of Legends.exe']
    },
    {
        id: 'valorant', name: '无畏契约', category: '网游',
        aliases: ['无畏契约', '無畏契約', 'VALORANT', 'Valorant'],
        exeNames: ['VALORANT.exe', 'VALORANT-Win64-Shipping.exe'],
        exePaths: ['live/VALORANT.exe', 'live/ShooterGame/Binaries/Win64/VALORANT-Win64-Shipping.exe', 'VALORANT.exe']
    },
    {
        id: 'naraka', name: '永劫无间', category: '网游',
        aliases: ['永劫无间', '永劫無間', 'Naraka: Bladepoint', 'Naraka Bladepoint', 'NarakaBladepoint'],
        exeNames: ['NarakaBladepoint.exe'], exePaths: ['NarakaBladepoint.exe']
    },
    {
        id: 'overwatch', name: '守望先锋', category: '网游',
        aliases: ['守望先锋', '守望先鋒', 'Overwatch'],
        exeNames: ['Overwatch.exe'], exePaths: ['Overwatch.exe', '_retail_/Overwatch.exe']
    },
    {
        id: 'crossfire', name: '穿越火线', category: '网游',
        aliases: ['穿越火线', '穿越火線', 'CrossFire', 'CrossFire Client'],
        exeNames: ['crossfire.exe', 'CrossFire.exe'], exePaths: ['crossfire.exe', 'CrossFire.exe']
    },
    {
        id: 'dnf', name: '地下城与勇士', category: '网游',
        aliases: ['地下城与勇士', '地下城與勇士', 'Dungeon & Fighter', 'Dungeon Fighter Online'],
        exeNames: ['DNF.exe', 'dnf.exe'], exePaths: ['DNF.exe', 'dnf.exe']
    },
    {
        id: 'cs2', name: '反恐精英2', category: '网游',
        aliases: ['Counter-Strike 2', 'Counter-Strike: Global Offensive', 'CS2'],
        exeNames: ['cs2.exe'], exePaths: ['game/bin/win64/cs2.exe', 'cs2.exe'], steamAppIds: ['730']
    },
    {
        id: 'dota2', name: 'Dota 2', category: '网游',
        aliases: ['Dota 2', 'Dota2'],
        exeNames: ['dota2.exe'], exePaths: ['game/bin/win64/dota2.exe', 'dota2.exe'], steamAppIds: ['570']
    },
    {
        id: 'apex', name: 'Apex 英雄', category: '网游',
        aliases: ['Apex Legends', 'Apex 英雄'],
        exeNames: ['r5apex.exe'], exePaths: ['r5apex.exe'], steamAppIds: ['1172470']
    },
    {
        id: 'pubg', name: '绝地求生', category: '网游',
        aliases: ['PUBG: BATTLEGROUNDS', 'PUBG', '绝地求生', '絕地求生'],
        exeNames: ['TslGame.exe'], exePaths: ['TslGame/Binaries/Win64/TslGame.exe', 'TslGame.exe'], steamAppIds: ['578080']
    },
    // ------------------------------------------------ 单机（Steam / Epic 之外也会按目录与安装记录匹配）
    {
        id: 'wukong', name: '黑神话：悟空', category: '单机',
        aliases: ['黑神话：悟空', '黑神话:悟空', '黑神話：悟空', '黑神話:悟空', 'Black Myth: Wukong', 'BlackMythWukong', 'b1'],
        exeNames: ['b1-Win64-Shipping.exe', 'BlackMythWukong.exe'],
        exePaths: ['b1/Binaries/Win64/b1-Win64-Shipping.exe', 'b1-Win64-Shipping.exe', 'BlackMythWukong.exe'],
        steamAppIds: ['2358720']
    },
    {
        id: 'eldenring', name: '艾尔登法环', category: '单机',
        aliases: ['ELDEN RING', 'Elden Ring', '艾尔登法环', '艾爾登法環'],
        exeNames: ['eldenring.exe'], exePaths: ['Game/eldenring.exe', 'eldenring.exe'], steamAppIds: ['1245620']
    },
    {
        id: 'cyberpunk', name: '赛博朋克 2077', category: '单机',
        aliases: ['Cyberpunk 2077', '赛博朋克2077', '赛博朋克 2077', '賽博朋克2077', '賽博朋克 2077'],
        exeNames: ['Cyberpunk2077.exe'], exePaths: ['bin/x64/Cyberpunk2077.exe', 'Cyberpunk2077.exe'], steamAppIds: ['1091500']
    },
    {
        id: 'bg3', name: '博德之门3', category: '单机',
        aliases: ["Baldur's Gate 3", 'Baldurs Gate 3', '博德之门3', '柏德之門3'],
        exeNames: ['bg3.exe', 'bg3_dx11.exe'], exePaths: ['bin/bg3.exe', 'bin/bg3_dx11.exe'], steamAppIds: ['1086940']
    },
    {
        id: 'witcher3', name: '巫师3：狂猎', category: '单机',
        aliases: ['The Witcher 3', 'The Witcher 3: Wild Hunt', '巫师3', '巫師3'],
        exeNames: ['witcher3.exe'], exePaths: ['bin/x64/witcher3.exe'], steamAppIds: ['292030']
    },
    {
        id: 'rdr2', name: '荒野大镖客：救赎2', category: '单机',
        aliases: ['Red Dead Redemption 2', '荒野大镖客2', '荒野大鏢客2'],
        exeNames: ['RDR2.exe'], exePaths: ['RDR2.exe'], steamAppIds: ['1174180']
    },
    {
        id: 'sekiro', name: '只狼：影逝二度', category: '单机',
        aliases: ['Sekiro', 'Sekiro: Shadows Die Twice', '只狼', '隻狼'],
        exeNames: ['Sekiro.exe'], exePaths: ['Sekiro.exe'], steamAppIds: ['814380']
    },
    {
        id: 'monsterhunterworld', name: '怪物猎人：世界', category: '单机',
        aliases: ['Monster Hunter: World', 'Monster Hunter World', '怪物猎人：世界', '魔物獵人：世界'],
        exeNames: ['MonsterHunterWorld.exe'], exePaths: ['MonsterHunterWorld.exe'], steamAppIds: ['582010']
    },
    {
        id: 'stardew', name: '星露谷物语', category: '单机',
        aliases: ['Stardew Valley', '星露谷物语', '星露谷物語'],
        exeNames: ['Stardew Valley.exe'], exePaths: ['Stardew Valley.exe'], steamAppIds: ['413150']
    },
    {
        id: 'terraria', name: '泰拉瑞亚', category: '单机',
        aliases: ['Terraria', '泰拉瑞亚', '泰拉瑞亞'],
        exeNames: ['Terraria.exe'], exePaths: ['Terraria.exe'], steamAppIds: ['105600']
    },
    {
        id: 'gta5', name: 'Grand Theft Auto V', category: '单机',
        aliases: ['Grand Theft Auto V', 'GTA V', 'GTA5'],
        exeNames: ['GTA5.exe'], exePaths: ['GTA5.exe'], steamAppIds: ['271590']
    },
    {
        id: 'bannerlord', name: '骑马与砍杀2：霸主', category: '单机',
        aliases: ['Mount & Blade II: Bannerlord', 'Mount & Blade II Bannerlord', 'Mount and Blade II Bannerlord', '騎馬與砍殺2：霸主', '騎馬與砍殺2:霸主'],
        exeNames: ['Bannerlord.exe'],
        exePaths: ['bin/Win64_Shipping_Client/Bannerlord.exe', 'Bannerlord.exe'], steamAppIds: ['261550']
    }
];

function normalizeName(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase()
        .replace(/[\s\u3000_\-—–:：'’"“”.,，。!！?？()（）\[\]【】《》<>+&/\\]+/g, '');
}

function normalizePathKey(value) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    try {
        return path.resolve(text).replace(/\//g, '\\').toLowerCase();
    } catch {
        return text.toLowerCase();
    }
}

const CATALOG_ALIASES = CATALOG.map(definition => ({
    definition,
    aliases: [...new Set([definition.name, ...definition.aliases].map(normalizeName).filter(Boolean))]
}));
const CATALOG_BY_STEAM_APPID = new Map();
for (const definition of CATALOG) {
    for (const appId of definition.steamAppIds || []) CATALOG_BY_STEAM_APPID.set(String(appId), definition);
}

/** 按游戏名 / 目录别名匹配内置热门游戏目录。 */
function matchCatalogByName(value) {
    const key = normalizeName(value);
    if (!key) return null;
    let best = null;
    let bestScore = 0;
    for (const entry of CATALOG_ALIASES) {
        for (const alias of entry.aliases) {
            let score = 0;
            if (key === alias) score = 1000 + alias.length;
            else if (alias.length >= 4 && key.length >= 4 && key.includes(alias)) {
                score = alias.length * 10;
            }
            if (score > bestScore) {
                best = entry.definition;
                bestScore = score;
            }
        }
    }
    return best;
}

/** 目录本身或上层目录名称命中时返回游戏定义与真正的游戏根目录。 */
function matchCatalogForDirectory(directory) {
    let current = path.resolve(directory);
    for (let depth = 0; depth < 6; depth++) {
        const definition = matchCatalogByName(path.basename(current));
        if (definition) return { definition, root: current };
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
    }
    return null;
}

function parseLibraryFolders(text) {
    const paths = [];
    const seen = new Set();
    for (const match of String(text || '').matchAll(/"path"\s+"((?:[^"\\]|\\.)+)"/gi)) {
        const decoded = match[1].replace(/\\\\/g, '\\');
        const key = decoded.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            paths.push(decoded);
        }
    }
    return paths;
}

function parseAppManifest(text) {
    const entries = {};
    for (const match of String(text || '').matchAll(/"([^"]+)"\s+"([^"]*)"/g)) {
        if (!Object.hasOwn(entries, match[1])) entries[match[1]] = match[2].replace(/\\\\/g, '\\');
    }
    return { appId: entries.appid || '', name: entries.name || '', installDir: entries.installdir || '' };
}

const SKIP_SEARCH_DIRECTORIES = /^(anticheatexpert|easyanticheat|battleye|logs?|saved|crash|crashreport|crashreports|redist|_commonredist|directx|dotnet|support|installer|install|downloading|download|wecommunity|wegamelauncher|widget|webcache|node_modules|\.git|locales?)$/i;
const GENERIC_EXE_EXCLUDE = /^(unins\d*|uninstall.*|setup.*|install.*|update.*|updater.*|launcher.*|.*launcher.*|crash.*|report.*|vc_redist.*|vcredist.*|dx.*setup.*|unitycrashhandler.*|unityplayer.*|cef.*|steam.*|overlay.*|helper.*|notification.*|notif.*|diagnostic.*|tool.*|benchmark.*|editor.*|config.*|server.*|dedicatedserver.*|easyanticheat.*|start_protected_game.*|eaclauncher.*|7z.*|ffmpeg.*|ffprobe.*|obs.*|process.*|qtwebengineprocess.*|python.*|node.*|chrome.*|.*prereq.*|dotnet.*|settings.*|.*subprocess.*|platformprocess.*|icreate.*|recorder.*|ue4.*|ue5.*|bootstrap.*|playgame.*|taleWorlds.*launcher.*)\.exe$/i;
const SKIP_EXE_PATH = /(?:^|\\)(?:redist|redistributables|_commonredist|support|installer|install|setup|plugins|engine|thirdparty|3rdparty|crash|crashreport|logs|saved|screenshots|downloading|download|icreate|wecommunity|wegamelauncher|easyanticheat|anticheat|anticheatexpert|battleye|dotnet|directx|tools|paks)(?:\\|$)/i;

async function findExecutableByNames(root, names, maxDepth = 4) {
    const wanted = new Set((names || []).map(name => name.toLowerCase()));
    if (!wanted.size) return null;
    const queue = [{ dir: root, depth: 0 }];
    let visited = 0;
    while (queue.length && visited < 500) {
        const { dir, depth } = queue.shift();
        visited++;
        let entries;
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            const lower = entry.name.toLowerCase();
            if (entry.isFile() && wanted.has(lower)) return path.join(dir, entry.name);
            if (entry.isDirectory() && depth < maxDepth && !SKIP_SEARCH_DIRECTORIES.test(lower)) {
                queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
            }
        }
    }
    return null;
}

/** 按目录定义中的相对路径优先找可执行文件，再用文件名有界搜索。 */
async function findExecutable(root, definition) {
    if (!definition || !root) return null;
    for (const relative of definition.exePaths || []) {
        const candidate = path.join(root, ...relative.split('/'));
        try {
            if ((await fs.stat(candidate)).isFile()) return candidate;
        } catch {
            // 继续尝试下一个
        }
    }
    return findExecutableByNames(root, definition.exeNames || []);
}

/** 未知 Steam / Epic 游戏的通用可执行文件挑选（尽量选主程序而非安装器/启动器）。 */
async function findGenericExecutable(root) {
    const candidates = [];
    const queue = [{ dir: root, depth: 0 }];
    let visited = 0;
    while (queue.length && visited < 350) {
        const { dir, depth } = queue.shift();
        visited++;
        let entries;
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            const lower = entry.name.toLowerCase();
            const full = path.join(dir, entry.name);
            if (entry.isFile() && lower.endsWith('.exe')) {
                if (GENERIC_EXE_EXCLUDE.test(lower)) continue;
                const relative = path.relative(root, full);
                if (SKIP_EXE_PATH.test(relative)) continue;
                candidates.push({ full, depth, lower });
            } else if (entry.isDirectory() && depth < 3 && !SKIP_SEARCH_DIRECTORIES.test(lower)) {
                queue.push({ dir: full, depth: depth + 1 });
            }
        }
    }
    if (!candidates.length) return null;
    for (const candidate of candidates) {
        try {
            candidate.size = (await fs.stat(candidate.full)).size;
        } catch {
            candidate.size = 0;
        }
        let score = 0;
        if (candidate.depth === 0) score += 400;
        if (/-win64-shipping\.exe$/i.test(candidate.lower)) score += 200;
        if (candidate.lower === 'game.exe') score += 120;
        score += Math.min(candidate.size / 1024 / 1024, 300);
        candidate.score = score;
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].full;
}

// ---------------------------------------------------------------------------
// Windows 注册表快照（通过 PowerShell 一次读取，避免逐个键启动 reg.exe）
// ---------------------------------------------------------------------------

const SNAPSHOT_SCRIPT = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$roots = @(",
    "  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
    "  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
    ")",
    "$uninstall = @()",
    "foreach ($root in $roots) {",
    "  foreach ($item in (Get-ItemProperty -Path $root -ErrorAction SilentlyContinue)) {",
    "    if (-not $item.DisplayName) { continue }",
    "    $uninstall += [pscustomobject]@{ name = [string]$item.DisplayName; installLocation = [string]$item.InstallLocation; displayIcon = [string]$item.DisplayIcon; uninstallString = [string]$item.UninstallString; publisher = [string]$item.Publisher }",
    "  }",
    "}",
    "$vendor = @()",
    "foreach ($base in @('HKCU:\\Software\\miHoYo\\HYP', 'HKCU:\\Software\\Hypergryph')) {",
    "  if (-not (Test-Path -LiteralPath $base)) { continue }",
    "  Get-ChildItem -LiteralPath $base -Recurse -ErrorAction SilentlyContinue | ForEach-Object {",
    "    $key = $_",
    "    $value = $null",
    "    try { $value = $key.GetValue('GameInstallPath') } catch {}",
    "    if (-not $value) { try { $value = $key.GetValue('InstallPath') } catch {} }",
    "    if ($value) { $vendor += [pscustomobject]@{ path = [string]$value; name = [string]$key.Name } }",
    "  }",
    "}",
    "$steam = Get-ItemProperty -Path 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue",
    "[pscustomobject]@{ uninstall = @($uninstall); vendorPaths = @($vendor); steamPath = [string]$steam.SteamPath; steamExe = [string]$steam.SteamExe } | ConvertTo-Json -Depth 5 -Compress"
].join('\n');

function runPowerShellScript(script, timeoutMs = 25000) {
    return new Promise((resolve, reject) => {
        if (process.platform !== 'win32') return reject(new Error('Windows only'));
        const encoded = Buffer.from(script, 'utf16le').toString('base64');
        const child = spawn('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded
        ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const finish = (error, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (error) reject(error); else resolve(value);
        };
        const timer = setTimeout(() => {
            try { child.kill(); } catch { /* 已结束 */ }
            finish(new Error('registry scan timed out'));
        }, timeoutMs);
        child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
        child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
        child.on('error', () => finish(new Error('powershell unavailable')));
        child.on('close', code => {
            if (code !== 0) return finish(new Error('registry scan failed: ' + stderr.slice(0, 200)));
            finish(null, stdout.replace(/^\uFEFF/, '').trim());
        });
    });
}

async function readRegistrySnapshot() {
    const empty = { uninstall: [], vendorPaths: [], steamPath: '', steamExe: '' };
    if (process.platform !== 'win32') return empty;
    try {
        const output = await runPowerShellScript(SNAPSHOT_SCRIPT);
        const parsed = JSON.parse(output || '{}');
        return {
            uninstall: Array.isArray(parsed.uninstall) ? parsed.uninstall : parsed.uninstall ? [parsed.uninstall] : [],
            vendorPaths: Array.isArray(parsed.vendorPaths) ? parsed.vendorPaths : parsed.vendorPaths ? [parsed.vendorPaths] : [],
            steamPath: String(parsed.steamPath || ''),
            steamExe: String(parsed.steamExe || '')
        };
    } catch {
        return empty;
    }
}

function cleanRegistryPath(value) {
    let text = String(value ?? '').trim();
    if (!text) return '';
    if (text.startsWith('"')) {
        const end = text.indexOf('"', 1);
        if (end > 1) text = text.slice(1, end);
        else text = text.replace(/^"|"$/g, '');
    }
    return text.replace(/\\\\/g, '\\');
}

function extractExecutablePath(value) {
    let text = String(value ?? '').trim();
    if (!text) return null;
    if (text.startsWith('"')) {
        const end = text.indexOf('"', 1);
        if (end > 1) text = text.slice(1, end);
    } else {
        text = text.replace(/,\s*-?\d+\s*$/, '');
        const match = /^([A-Za-z]:[\\/].*?\.(?:exe|bat|cmd))(?=\s|,|$)/i.exec(text);
        if (match) text = match[1];
    }
    if (!/^[A-Za-z]:[\\/]/.test(text) && !text.startsWith('\\\\')) return null;
    return text;
}

function isAbsoluteWindowsPath(value) {
    return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\');
}

async function addDirectoryToScan(set, candidate) {
    if (!candidate || !isAbsoluteWindowsPath(candidate)) return;
    try {
        const info = await fs.stat(candidate);
        if (info.isDirectory()) set.add(path.resolve(candidate));
    } catch {
        // 目录可能已卸载或路径仅来自卸载程序参数
    }
}

async function candidateDirectoriesFromEntry(entry, dirs) {
    if (entry.installLocation) {
        const location = cleanRegistryPath(entry.installLocation);
        if (isAbsoluteWindowsPath(location)) {
            if (/\.(exe|bat|cmd)$/i.test(location)) await addDirectoryToScan(dirs, path.dirname(location));
            else await addDirectoryToScan(dirs, location);
        }
    }
    const icon = extractExecutablePath(entry.displayIcon);
    if (icon) await addDirectoryToScan(dirs, path.dirname(icon));
    const uninstaller = extractExecutablePath(entry.uninstallString);
    if (uninstaller) await addDirectoryToScan(dirs, path.dirname(uninstaller));
}

const IGNORE_STEAM_NAMES = /^(Steamworks Common Redistributables|Steamworks Shared|Steam Linux Runtime|Proton|Steam Controller|SteamVR|Wallpaper Engine|3DMark|Steam Play|Steam Client|SteamOS)/i;

async function scanCommonRoots(env, addResult) {
    if (process.platform !== 'win32') return;
    const roots = new Map();
    const addRoot = (dir, maxDepth) => {
        if (!dir) return;
        const key = path.resolve(dir).toLowerCase();
        if (!roots.has(key)) roots.set(key, { dir: path.resolve(dir), maxDepth });
    };
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
        addRoot(letter + ':\\Games', 2);
        addRoot(letter + ':\\Program Files', 1);
        addRoot(letter + ':\\Program Files (x86)', 1);
        addRoot(letter + ':\\WeGameApps', 2);
        addRoot(letter + ':\\Riot Games', 1);
    }
    if (env.USERPROFILE) addRoot(path.join(env.USERPROFILE, 'Games'), 2);
    if (env.LOCALAPPDATA) addRoot(path.join(env.LOCALAPPDATA, 'Programs'), 1);
    for (const { dir, maxDepth } of roots.values()) {
        try {
            if (!(await fs.stat(dir)).isDirectory()) continue;
        } catch {
            continue;
        }
        const queue = [{ dir, depth: 0 }];
        let visited = 0;
        while (queue.length && visited < 800) {
            const current = queue.shift();
            visited++;
            let entries;
            try {
                entries = await fs.readdir(current.dir, { withFileTypes: true });
            } catch {
                continue;
            }
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const child = path.join(current.dir, entry.name);
                const definition = matchCatalogByName(entry.name);
                if (definition) {
                    const executable = await findExecutable(child, definition);
                    if (executable) {
                        await addResult({
                            name: definition.name,
                            category: definition.category,
                            source: '本机安装',
                            path: executable
                        });
                    }
                    continue;
                }
                if (current.depth + 1 < maxDepth) queue.push({ dir: child, depth: current.depth + 1 });
            }
        }
    }
}

async function steamRootsFromSnapshot(snapshot, env) {
    const roots = new Set();
    const add = value => {
        const cleaned = cleanRegistryPath(value);
        if (cleaned && /^[A-Za-z]:/.test(cleaned)) roots.add(path.resolve(cleaned));
    };
    add(snapshot.steamPath);
    if (snapshot.steamExe) add(path.dirname(cleanRegistryPath(snapshot.steamExe)));
    for (const base of [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]) {
        if (base) add(path.join(base, 'Steam'));
    }
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
        add(letter + ':\\Steam');
        add(letter + ':\\SteamLibrary');
    }
    const existing = [];
    for (const root of roots) {
        try {
            if ((await fs.stat(root)).isDirectory()) existing.push(root);
        } catch {
            // 不存在
        }
    }
    return existing;
}

async function scanSteam(snapshot, env, addResult) {
    const roots = await steamRootsFromSnapshot(snapshot, env);
    const libraries = new Set();
    for (const root of roots) {
        libraries.add(root);
        for (const relative of ['steamapps/libraryfolders.vdf', 'libraryfolder.vdf']) {
            try {
                const text = await fs.readFile(path.join(root, ...relative.split('/')), 'utf8');
                for (const library of parseLibraryFolders(text)) {
                    if (library) libraries.add(path.resolve(library));
                }
            } catch {
                // 没有这个文件
            }
        }
    }
    for (const library of libraries) {
        const steamapps = path.join(library, 'steamapps');
        let files;
        try {
            files = await fs.readdir(steamapps);
        } catch {
            continue;
        }
        for (const file of files.filter(name => /^appmanifest_\d+\.acf$/i.test(name))) {
            let manifest;
            try {
                manifest = parseAppManifest(await fs.readFile(path.join(steamapps, file), 'utf8'));
            } catch {
                continue;
            }
            if (!manifest.installDir || !manifest.name || IGNORE_STEAM_NAMES.test(manifest.name)) continue;
            const installRoot = path.join(steamapps, 'common', manifest.installDir);
            try {
                if (!(await fs.stat(installRoot)).isDirectory()) continue;
            } catch {
                continue;
            }
            const definition = CATALOG_BY_STEAM_APPID.get(String(manifest.appId)) || matchCatalogByName(manifest.name);
            let executable = definition ? await findExecutable(installRoot, definition) : null;
            if (!executable) executable = await findGenericExecutable(installRoot);
            if (!executable) continue;
            await addResult({
                name: definition?.name || manifest.name,
                category: definition?.category || '单机',
                source: 'Steam',
                path: executable,
                steamAppId: String(manifest.appId)
            });
        }
    }
}

async function scanEpic(env, addResult) {
    const programData = env.ProgramData || (env.SystemDrive ? path.join(env.SystemDrive + '\\', 'ProgramData') : '');
    if (!programData) return;
    const manifests = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    let names;
    try {
        names = (await fs.readdir(manifests)).filter(name => name.toLowerCase().endsWith('.item'));
    } catch {
        return;
    }
    for (const name of names) {
        let item;
        try {
            item = JSON.parse(await fs.readFile(path.join(manifests, name), 'utf8'));
        } catch {
            continue;
        }
        const displayName = String(item.DisplayName || '').trim();
        const installLocation = String(item.InstallLocation || '').trim();
        if (!displayName || !installLocation) continue;
        const definition = matchCatalogByName(displayName);
        let executable = null;
        if (item.LaunchExecutable && isAbsoluteWindowsPath(installLocation)) {
            const candidate = path.resolve(installLocation, String(item.LaunchExecutable).replace(/[\\/]+/g, path.sep));
            if (!GENERIC_EXE_EXCLUDE.test(path.basename(candidate).toLowerCase())) {
                try {
                    if ((await fs.stat(candidate)).isFile()) executable = candidate;
                } catch {
                    // 继续按目录查找
                }
            }
        }
        if (!executable && definition) executable = await findExecutable(installLocation, definition);
        if (!executable) executable = await findGenericExecutable(installLocation);
        if (!executable) continue;
        await addResult({
            name: definition?.name || displayName,
            category: definition?.category || '单机',
            source: 'Epic',
            path: executable
        });
    }
}

// 扫描只提出路径变更建议。重名或多个账号目录无法唯一对应时，不猜测要修改哪条记录。
function classifyDetectedGames(detected, existing) {
    const paths = new Set(existing.map(game => normalizePathKey(game.path)));
    function identity(game) {
        const exe = path.win32.basename(game.path || '').toLowerCase();
        const name = normalizeName(game.name);
        const catalog = CATALOG_ALIASES.find(entry => entry.aliases.includes(name));
        return { game, exe, name: catalog?.definition.id || name };
    }
    const library = existing.map(identity);
    const results = [];
    for (const game of detected) {
        if (paths.has(normalizePathKey(game.path))) continue;
        const { name, exe } = identity(game);
        const sameName = library.filter(row => name && row.name === name);
        const sameFile = library.filter(row => exe && row.exe === exe);
        const both = sameName.filter(row => row.exe === exe);
        const generic = /^(?:game|main|start|launcher|client|client-win64-shipping|shipping|bootstrapper)\.exe$/i.test(exe);
        // 优先程序文件名，兼容用户自定义的游戏名。通用启动程序必须同时匹配游戏名。
        const matches = both.length ? both : (!generic && sameFile.length ? sameFile : sameName);
        const match = matches.length === 1 ? matches[0].game : null;
        results.push(match ? { ...game, update: { id: match.id, name: match.name, path: match.path } } : game);
    }
    return results;
}

function detectedArtwork(game) {
    const exe = path.win32.basename(game.path || '').toLowerCase();
    // Generic UE executable names are shared by unrelated games.
    const fromFile = exe !== 'client-win64-shipping.exe' && CATALOG.find(item => item.exeNames?.some(name => name.toLowerCase() === exe));
    const def = fromFile || matchCatalogByName(game.name);
    if (!['zzz','genshin','starrail','wuthering','silverpalace'].includes(def?.id)) return null;
    const base = './assets/tools/' + def.id;
    return { icon: base + '-icon.webp', poster_vertical: base + '-poster_vertical.webp',
        poster_horizontal: def.id === 'silverpalace' ? './assets/tools/silver.webp' : base + '-poster_horizontal.webp' };
}

/**
 * 扫描本机已安装游戏。所有候选都会检查可执行文件是否真实存在。
 * @param {{env?: NodeJS.ProcessEnv, includeSteam?: boolean, includeEpic?: boolean}} [options]
 */
async function detectInstalledGames(options = {}) {
    const env = options.env || process.env;
    const results = [];
    const seenPaths = new Set();

    async function addResult(candidate) {
        if (!candidate?.name || !candidate.path) return;
        const pathKey = normalizePathKey(candidate.path);
        if (!pathKey) return;
        if (seenPaths.has(pathKey)) {
            // 同一个游戏可能同时出现在卸载记录和 Steam 清单中，合并 Steam appid 以便获取商店图片。
            const existing = results.find(item => normalizePathKey(item.path) === pathKey);
            if (existing && !existing.steamAppId && candidate.steamAppId) {
                existing.steamAppId = candidate.steamAppId;
            }
            return;
        }
        try {
            if (!(await fs.stat(candidate.path)).isFile()) return;
        } catch {
            return;
        }
        seenPaths.add(pathKey);
        results.push({
            ...candidate,
            name: String(candidate.name).trim(),
            icon: DEFAULT_ICON,
            poster_vertical: DEFAULT_POSTER_VERTICAL,
            poster_horizontal: DEFAULT_POSTER_HORIZONTAL
        });
    }

    const snapshot = await readRegistrySnapshot();
    const directories = new Set();
    for (const entry of snapshot.uninstall) await candidateDirectoriesFromEntry(entry, directories);
    for (const vendor of snapshot.vendorPaths) {
        const value = cleanRegistryPath(vendor.path);
        if (isAbsoluteWindowsPath(value)) await addDirectoryToScan(directories, value);
    }

    for (const directory of directories) {
        const match = await matchCatalogForDirectory(directory);
        if (!match) continue;
        const executable = await findExecutable(match.root, match.definition);
        if (!executable) continue;
        await addResult({
            name: match.definition.name,
            category: match.definition.category,
            source: '本机安装',
            path: executable
        });
    }

    await scanCommonRoots(env, addResult);
    if (options.includeSteam !== false) await scanSteam(snapshot, env, addResult);
    if (options.includeEpic !== false) await scanEpic(env, addResult);

    results.sort((a, b) => (CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category])
        || a.name.localeCompare(b.name, 'zh-CN'));
    return results;
}

module.exports = {
    CATALOG, detectedArtwork, classifyDetectedGames,
    CATEGORY_ORDER,
    DEFAULT_ICON,
    DEFAULT_POSTER_VERTICAL,
    DEFAULT_POSTER_HORIZONTAL,
    IGNORE_STEAM_NAMES,
    normalizeName,
    normalizePathKey,
    matchCatalogByName,
    matchCatalogForDirectory,
    parseLibraryFolders,
    parseAppManifest,
    findExecutable,
    findExecutableByNames,
    findGenericExecutable,
    extractExecutablePath,
    readRegistrySnapshot,
    detectInstalledGames
};

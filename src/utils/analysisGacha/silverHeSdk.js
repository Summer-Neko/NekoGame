// 白银之城国服 / 国际服「破幕记录」官方接口访问层。
//
// 思路与 SilverPalaceGachaStats（MIT）一致：
//   读取本机 HeSDK 登录态（DPAPI 保护的 AES 密钥 + KV 文件）
//   -> HeSDK passport/authorize 换取一次性 ticket
//   -> /gacha/redirect 换取该卡池的短期访问令牌
//   -> gacha/get_list 用 next_cursor 翻页。
// 令牌只在内存中使用，不写入日志、数据库或返回给渲染进程。
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { POOL_DEFS, POOL_ORDER, normalizeLevel } = require('./silverPools');

const SDK_BASE_URL = 'https://loginapi.leyuansu.com/v3/';
const SDK_DC_APPID = 'silver_pccn_prod';
const SDK_BASE_URL_GLOBAL = 'https://login.elementagames.com/v3/';
const SDK_DC_APPID_GLOBAL = 'silver_pcen_prod';
// HeSDK 登录服务端的 P-256 公钥（SubjectPublicKeyInfo DER，Base64），国服与国际服共用。
const SDK_SERVER_PUB = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEkd8yy112w3su3dipez5r14KmsZ1U7Yz4lWB6KOwQgbSg5i2/c6c1qwPaVvNngZq5TNw6itYAlIn7U5MrLcT5GQ==';
const P256_SPKI_PREFIX = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');
const GACHA_HOST = 'pd-release-cn-gacha.happyelement.com.cn';
const GLOBAL_WORLDS = new Map([
    ['976', { region: 'asia', label: '亚洲服', timeoffset: 28800 }],
    ['977', { region: 'hmt', label: '港澳台服', timeoffset: 28800 }],
    ['978', { region: 'eu', label: '欧洲服', timeoffset: 3600 }],
    ['979', { region: 'na', label: '美洲服', timeoffset: -18000 }]
]);
const GACHA_SECRET = 'x8flJNZFMnUbEoJtueR2cyr0ytNEfs7h';
const GACHA_LIST_PATH = '/server/index.php/gacha/get_list';

const SILVER_REGIONS = {
    cn: {
        id: 'cn', label: '国服', launcherName: 'SilverPalaceLauncherCN',
        sdkBaseUrl: SDK_BASE_URL, dcAppId: SDK_DC_APPID,
        gachaHost: GACHA_HOST, region: 'cn', timeoffset: 28800, lang: 'c_zh'
    },
    global: {
        id: 'global', label: '国际服', launcherName: 'SilverPalaceLauncherGlobal',
        sdkBaseUrl: SDK_BASE_URL_GLOBAL, dcAppId: SDK_DC_APPID_GLOBAL,
        lang: 'c_zh'
    }
};

function getRegionDef(region) {
    if (!Object.hasOwn(SILVER_REGIONS, region)) throw new SilverSessionError('无法识别客户端区服。', 'region');
    return SILVER_REGIONS[region];
}

// 客户端决定登录服务，已登录角色的 world_id 决定破幕服务。绝不替换角色的区服 ID。
function resolveGachaProfile(session, selected = 'auto') {
    const client = getRegionDef(session.region);
    const serverId = String(session.serverId || session.world_id || '').trim();
    if (!serverId) throw new SilverSessionError('无法识别角色区服，请进入游戏后再试。', 'region');
    let profile = client;
    if (client.id === 'global') {
        const world = GLOBAL_WORLDS.get(serverId);
        if (!world) throw new SilverSessionError('无法识别国际服区服，请先在游戏中登录目标角色。', 'region');
        profile = { ...client, ...world, gachaHost: 'pd-release-' + world.region + '-gacha.silverpalacegame.com' };
    }
    if (selected !== 'auto' && selected !== profile.region && !(selected === 'global' && client.id === 'global')) {
        throw new SilverSessionError('当前登录的是' + profile.label + '，请在游戏中切换至所选区服后再刷新。', 'region');
    }
    return { ...profile, serverId };
}

class SilverSessionError extends Error {
    constructor(message, code = 'session') {
        super(message);
        this.name = 'SilverSessionError';
        this.code = code;
    }
}

class SilverApiError extends Error {
    constructor(message, { code = 'api', fatal = false } = {}) {
        super(message);
        this.name = 'SilverApiError';
        this.code = code;
        this.fatal = fatal;
    }
}

// ---------------------------------------------------------------------------
// 本地游戏目录 / 注册表
// ---------------------------------------------------------------------------

function winregModule() {
    try {
        return require('winreg');
    } catch {
        return null;
    }
}

function readRegistry(hive, key, name) {
    return new Promise(resolve => {
        try {
            const Registry = winregModule();
            if (!Registry) return resolve(null);
            new Registry({ hive, key }).get(name, (error, item) => {
                if (error || item?.value === undefined || item?.value === null) return resolve(null);
                const value = String(item.value).trim();
                resolve(value || null);
            });
        } catch {
            resolve(null);
        }
    });
}

async function getDeviceUdid(region = 'cn') {
    if (process.platform !== 'win32') return null;
    const Registry = winregModule();
    if (!Registry) return null;
    const launcher = getRegionDef(region).launcherName;
    const paths = [
        [Registry.HKLM, '\\Software\\Happyelements\\' + launcher],
        [Registry.HKLM, '\\Software\\WOW6432Node\\Happyelements\\' + launcher],
        [Registry.HKCU, '\\Software\\happyelements\\' + launcher]
    ];
    for (const [hive, key] of paths) {
        const value = await readRegistry(hive, key, 'DeviceUDID');
        if (value) return value;
    }
    return null;
}

async function isDirectory(target) {
    try {
        return (await fs.stat(target)).isDirectory();
    } catch {
        return false;
    }
}

async function looksLikeGameRoot(target) {
    return await isDirectory(path.join(target, 'Content', 'Paks')) && await isDirectory(path.join(target, 'Saved'));
}

function cleanPath(value) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/^["']|["']$/g, '');
}

/** 把游戏目录、启动器目录或 exe 路径归一化成包含 Content/Paks 与 Saved 的游戏根目录。 */
async function normalizeGameRoot(input) {
    let candidate = cleanPath(input);
    if (!candidate) return null;
    try {
        candidate = path.resolve(candidate);
    } catch {
        return null;
    }
    const info = await fs.stat(candidate).catch(() => null);
    if (info?.isFile()) candidate = path.dirname(candidate);
    const candidates = new Set();
    let current = candidate;
    for (let depth = 0; depth < 6; depth++) {
        candidates.add(current);
        candidates.add(path.join(current, 'SilverPalace'));
        candidates.add(path.join(current, 'Silver Palace', 'SilverPalace'));
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
    }
    if (path.basename(candidate).toLowerCase() === 'paks') {
        candidates.add(path.dirname(path.dirname(candidate)));
    }
    for (const item of candidates) {
        if (await looksLikeGameRoot(item)) return item;
    }
    return null;
}

function collectPathStrings(value, output) {
    if (typeof value === 'string') {
        if (/silver\s*palace/i.test(value) && /[\\/]/.test(value)) output.push(value);
    } else if (Array.isArray(value)) {
        value.forEach(item => collectPathStrings(item, output));
    } else if (value && typeof value === 'object') {
        Object.values(value).forEach(item => collectPathStrings(item, output));
    }
}

const launchers = { cn: 'SilverPalaceLauncherCN', bili: 'SilverPalaceLauncherBilibili', global: 'SilverPalaceLauncherGlobal' };

async function launcherBindingSeeds(appData) {
    if (!appData) return [];
    const seeds = [];
    for (const [channel, launcher] of Object.entries(launchers)) {
        const file = path.join(appData, launcher, 'game_install_binding.conf.dat');
        let text;
        try {
            text = await fs.readFile(file, 'utf8');
        } catch {
            continue;
        }
        const paths = [];
        try {
            collectPathStrings(JSON.parse(text), paths);
        } catch {
            for (const match of text.matchAll(/"([^"]+)"/g)) {
                const value = match[1].replace(/\\\\/g, '\\');
                if (/silver\s*palace/i.test(value)) paths.push(value);
            }
        }
        for (const value of paths) seeds.push({ value, channel });
    }
    return seeds;
}

async function uninstallRegistrySeeds() {
    if (process.platform !== 'win32') return [];
    const Registry = winregModule();
    if (!Registry) return [];
    const bases = [
        { hive: Registry.HKLM, key: '\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' },
        { hive: Registry.HKLM, key: '\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall' },
        { hive: Registry.HKCU, key: '\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' }
    ];
    const seeds = [];
    for (const base of bases) {
        const keys = await new Promise(resolve => {
            try {
                new Registry(base).keys((error, items) => resolve(error ? [] : items || []));
            } catch {
                resolve([]);
            }
        });
        for (const entry of keys) {
            if (!entry || typeof entry.get !== 'function') continue;
            const displayName = await new Promise(resolve => {
                try {
                    entry.get('DisplayName', (error, item) => resolve(error ? null : String(item?.value ?? '')));
                } catch {
                    resolve(null);
                }
            });
            if (!displayName || !(/白银之城|silver\s*palace/i.test(displayName))) continue;
            const location = await new Promise(resolve => {
                try {
                    entry.get('InstallLocation', (error, item) => resolve(error ? null : String(item?.value ?? '')));
                } catch {
                    resolve(null);
                }
            });
            if (location) seeds.push(location);
        }
    }
    return seeds;
}

/**
 * 找到本机所有可用的白银之城游戏根目录。
 * @param {string[]} knownPaths 游戏库中保存的 exe 路径（可为空）。
 */
async function discoverSilverClients(knownPaths = [], { appData = process.env.APPDATA, fallback = true } = {}) {
    const seeds = [];
    if (fallback && process.env.SILVER_PALACE_GAME) seeds.push(process.env.SILVER_PALACE_GAME);
    seeds.push(...(Array.isArray(knownPaths) ? knownPaths : [knownPaths]));
    for (const launcher of fallback ? [launchers.cn, launchers.global] : []) {
        seeds.push(
            'D:\\downloads\\' + launcher + '\\Silver Palace\\SilverPalace',
            'C:\\downloads\\' + launcher + '\\Silver Palace\\SilverPalace',
            'D:\\' + launcher + '\\Silver Palace\\SilverPalace',
            'C:\\' + launcher + '\\Silver Palace\\SilverPalace'
        );
    }
    const roots = [];
    const seen = new Set();
    async function add(item, channel) {
        const root = await normalizeGameRoot(item);
        if (!root) return;
        const key = root.toLowerCase();
        if (seen.has(key)) return;
        // Both CN distributions have Saved/HeSDK. A launcher binding takes priority over that folder.
        if (!channel) {
            if (/bilibili/i.test(root)) channel = 'bili';
            else if (await isDirectory(path.join(root, 'Saved', 'HeSDKGlobal'))) channel = 'global';
            else channel = 'cn';
        }
        seen.add(key);
        roots.push({ root, channel });
    }
    for (const { value, channel } of await launcherBindingSeeds(appData)) await add(value, channel);
    for (const seed of seeds) await add(seed);
    if (fallback && !roots.length) {
        for (const seed of await uninstallRegistrySeeds()) await add(seed);
    }
    return roots;
}

async function discoverGameRoots(knownPaths = []) {
    return (await discoverSilverClients(knownPaths)).filter(item => item.channel !== 'bili').map(item => item.root);
}

async function sessionCandidates(roots, selected = 'auto') {
    const candidates = [];
    for (const root of roots) {
        for (const [region, folder] of [['cn', 'HeSDK'], ['global', 'HeSDKGlobal']]) {
            if (selected !== 'auto' && (selected === 'cn') !== (region === 'cn')) continue;
            const dataDir = path.join(root, 'Saved', folder, 'Data');
            try {
                const [kv, crc] = await Promise.all(['HeSDK', 'HeSDK.crc'].map(file => fs.stat(path.join(dataDir, file))));
                if (kv.isFile() && crc.isFile()) {
                    candidates.push({ root, dataDir, region, modified: Math.max(kv.mtimeMs, crc.mtimeMs) });
                }
            } catch { /* 未安装该客户端 */ }
        }
    }
    return candidates.sort((a, b) => b.modified - a.modified);
}

// ---------------------------------------------------------------------------
// HeSDK KV / DPAPI / AES-CBC 登录态
// ---------------------------------------------------------------------------

function readVarint(data, start) {
    let position = start;
    let result = 0;
    let shift = 0;
    while (position < data.length) {
        const byte = data[position++];
        result += (byte & 0x7f) * (2 ** shift);
        shift += 7;
        if (byte < 0x80) return [result, position];
        if (shift > 49) break;
    }
    return [result, position];
}

/** 解析 HeSDK KV 文件（纯函数，便于测试）。 */
function parseHeKv(kv, crc) {
    if (!Buffer.isBuffer(kv) || !Buffer.isBuffer(crc) || kv.length < 8 || crc.length < 8) return {};
    const version = crc.readUInt32LE(4);
    let size;
    if (version >= 4 && crc.length >= 36) {
        const size28 = crc.readUInt32LE(28);
        const size32 = crc.readUInt32LE(32);
        size = size28 > 0 && 4 + size28 <= kv.length ? size28 : size32;
    } else {
        size = kv.readUInt32LE(0);
    }
    if (!size) size = kv.length - 4;
    const end = Math.min(kv.length, 4 + size);
    let position = 4;
    [, position] = readVarint(kv, position);
    const items = {};
    while (position < end) {
        let keyLength;
        [keyLength, position] = readVarint(kv, position);
        if (keyLength <= 0 || keyLength > 300 || position + keyLength > end) break;
        const key = kv.subarray(position, position + keyLength).toString('utf8');
        position += keyLength;
        let valueLength;
        [valueLength, position] = readVarint(kv, position);
        if (position + valueLength > end) break;
        items[key] = kv.subarray(position, position + valueLength);
        position += valueLength;
    }
    return items;
}

function kvString(value) {
    if (!value || !value.length) return '';
    const [length, position] = readVarint(value, 0);
    if (length <= 0 || position + length > value.length) return '';
    return value.subarray(position, position + length).toString('utf8');
}

const DPAPI_SCRIPT = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -TypeDefinition @\"",
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class NekoDpapi {',
    '    [StructLayout(LayoutKind.Sequential)]',
    '    public struct DataBlob { public int cbData; public IntPtr pbData; }',
    '    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]',
    '    public static extern bool CryptUnprotectData(ref DataBlob pDataIn, IntPtr ppszDataDescr, IntPtr pOptionalEntropy, IntPtr pvReserved, IntPtr pPromptStruct, int dwFlags, out DataBlob pDataOut);',
    '    [DllImport("kernel32.dll", SetLastError = true)]',
    '    public static extern IntPtr LocalFree(IntPtr hMem);',
    '    public static byte[] Unprotect(byte[] data) {',
    '        DataBlob input = new DataBlob();',
    '        DataBlob output = new DataBlob();',
    '        IntPtr buffer = Marshal.AllocHGlobal(data.Length);',
    '        try {',
    '            Marshal.Copy(data, 0, buffer, data.Length);',
    '            input.cbData = data.Length;',
    '            input.pbData = buffer;',
    '            if (!CryptUnprotectData(ref input, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, 0, out output)) {',
    '                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());',
    '            }',
    '            byte[] result = new byte[output.cbData];',
    '            Marshal.Copy(output.pbData, result, 0, output.cbData);',
    '            return result;',
    '        } finally {',
    '            if (output.pbData != IntPtr.Zero) LocalFree(output.pbData);',
    '            Marshal.FreeHGlobal(buffer);',
    '        }',
    '    }',
    '}',
    '"@',
    '$bytes = [Convert]::FromBase64String($env:NEKO_DPAPI_BLOB)',
    '$out = [NekoDpapi]::Unprotect($bytes)',
    '[Console]::Out.WriteLine([Convert]::ToBase64String($out))'
].join('\n');

/** 用 Windows DPAPI（当前用户）解开 .kv_mk.bin；仅通过管道传回明文，不落盘。 */
function unprotectDpapi(blob) {
    return new Promise((resolve, reject) => {
        if (process.platform !== 'win32') return reject(new SilverSessionError('仅支持在 Windows 上读取白银之城登录态。', 'platform'));
        const encoded = Buffer.from(DPAPI_SCRIPT, 'utf16le').toString('base64');
        const child = spawn('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded
        ], {
            env: { ...process.env, NEKO_DPAPI_BLOB: Buffer.from(blob).toString('base64') },
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });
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
            finish(new SilverSessionError('读取本地登录态超时，请重启游戏后再试。', 'dpapi'));
        }, 30000);
        child.stdout.on('data', chunk => {
            stdout += chunk.toString('utf8');
            if (stdout.length > 1024 * 1024) {
                try { child.kill(); } catch { /* 已结束 */ }
                finish(new SilverSessionError('读取本地登录态失败（可能登录数据损坏或已过期）。', 'dpapi'));
            }
        });
        child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
        child.on('error', () => finish(new SilverSessionError('读取本地登录态失败（无法调用系统解密服务）。', 'dpapi')));
        child.on('close', code => {
            if (settled) return;
            if (code !== 0) return finish(new SilverSessionError('读取本地登录态失败（可能登录数据损坏或已过期）。', 'dpapi'));
            const text = stdout.trim();
            const value = text ? Buffer.from(text, 'base64') : null;
            if (!value?.length) return finish(new SilverSessionError('读取本地登录态失败（可能登录数据损坏或已过期）。', 'dpapi'));
            finish(null, value);
        });
    });
}

async function decryptSessionValue(dataDir, value) {
    let encrypted;
    try {
        encrypted = await fs.readFile(path.join(dataDir, '.kv_mk.bin'));
    } catch {
        throw new SilverSessionError('找不到 .kv_mk.bin，请先启动《白银之城》并登录一次。', 'dpapi');
    }
    let keyMaterial;
    let key;
    let iv;
    let raw;
    try {
        keyMaterial = await unprotectDpapi(encrypted);
        const hex = crypto.createHash('sha256').update(keyMaterial).digest('hex');
        key = Buffer.from(hex.slice(0, 24), 'ascii');
        iv = Buffer.from(hex.slice(24, 40), 'ascii');
        const ciphertext = Buffer.from(kvString(value), 'base64');
        const decipher = crypto.createDecipheriv('aes-192-cbc', key, iv);
        raw = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        return JSON.parse(raw.toString('utf8'));
    } catch (error) {
        if (error instanceof SilverSessionError) throw error;
        throw new SilverSessionError('读取本地登录态失败（可能登录数据损坏或已过期）。', 'dpapi');
    } finally {
        keyMaterial?.fill(0);
        key?.fill(0);
        iv?.fill(0);
        raw?.fill(0);
    }
}

function secretText(value) {
    if (Buffer.isBuffer(value)) return value.toString('utf8');
    return String(value ?? '');
}

/** 清零并移除会话中的令牌缓冲区；同步结束后必须调用。 */
function wipeSession(session) {
    if (!session) return;
    for (const name of ['channelToken', 'heiToken']) {
        const value = session[name];
        if (Buffer.isBuffer(value)) value.fill(0);
        session[name] = null;
    }
}

/**
 * 读取并解密当前国服 / 国际服账号的 HeSDK 登录会话。令牌仅保留在内存中。
 * @param {string|string[]} [roots] 可选游戏根目录；不传时自动发现。
 */
async function loadSession(roots, selected = 'auto') {
    const list = Array.isArray(roots) ? roots : roots ? [roots] : await discoverGameRoots();
    if (!list.length) {
        throw new SilverSessionError('未找到《白银之城》客户端（国服或国际服）。请先在游戏库添加 SilverPalaceClient.exe，或启动一次游戏。', 'not_found');
    }
    const candidates = await sessionCandidates(list, selected);
    if (!candidates.length) {
        throw new SilverSessionError('找不到对应客户端的登录数据，请先启动游戏并登录所选区服。', 'no_data');
    }
    let firstError;
    for (const candidate of candidates) {
        try {
            return await readSession(candidate, selected);
        } catch (error) {
            // 自动模式避免在最近的账号无法识别时静默切到另一账号。
            if (selected === 'auto' || !(error instanceof SilverSessionError)) throw error;
            firstError ??= error;
        }
    }
    throw firstError;
}

async function readSession({ root, dataDir, region }, selected) {
    let kv;
    let crc;
    try {
        [kv, crc] = await Promise.all([
            fs.readFile(path.join(dataDir, 'HeSDK')),
            fs.readFile(path.join(dataDir, 'HeSDK.crc'))
        ]);
    } catch {
        throw new SilverSessionError('读取本地登录态失败（可能登录数据损坏或已过期）。', 'read');
    }
    const items = parseHeKv(kv, crc);
    const oneKey = items['HeSDKAccount.HeSDKUserInfo_onekey'];
    if (!oneKey) {
        throw new SilverSessionError('本地没有 HeSDK 登录会话，请先启动游戏并登录一次。', 'no_login');
    }
    const savedId = kvString(items['HeSDKUserInfo.HeSDKGameServerId']).trim();
    if (savedId) resolveGachaProfile({ region, serverId: savedId }, selected);
    const user = await decryptSessionValue(dataDir, oneKey);
    const serverId = savedId || String(user.world_id || user.ServerId || user.serverId || '').trim();
    if (!savedId) resolveGachaProfile({ region, serverId }, selected);
    const channelTokenText = String(user.ChannelToken || '');
    const heiTokenText = String(user.HeiToken || '');
    if (!channelTokenText || !heiTokenText) {
        throw new SilverSessionError('本地登录会话缺少令牌，请重新启动游戏登录。', 'no_login');
    }
    const udid = await getDeviceUdid(region);
    if (!udid) {
        throw new SilverSessionError('读不到启动器的 DeviceUDID（注册表 ' + getRegionDef(region).launcherName + '）。', 'no_device');
    }
    const roleId = kvString(items['HeSDKUserInfo.HeSDKGameRoleId']);
    const userId = kvString(items['HeSDKUserInfo.HeSDKGameUserId']) || String(user.SdkUid || '');
    if (!serverId || !roleId || !userId) {
        throw new SilverSessionError('本地登录数据里缺少角色/区服信息，请进入游戏后再试。', 'no_role');
    }
    // 返回对象里只保留可清零的 Buffer，不再持有令牌字符串引用。
    const channelToken = Buffer.from(channelTokenText, 'utf8');
    const heiToken = Buffer.from(heiTokenText, 'utf8');
    user.ChannelToken = '';
    user.HeiToken = '';
    return {
        region,
        serverId,
        roleId,
        userId,
        channelName: String(user.ChannelName || 'mobile'),
        channelToken,
        heiToken,
        gameVersion: kvString(items['HeSDKMetaInfo.LastVersion']) || '1.0.0.0',
        hotfixVersion: kvString(items['HeSDKMetaInfo.LastGameHotfixVersion']) || '',
        nickname: String(user.Nickname || ''),
        udid,
        root,
        dataDir
    };
}

// ---------------------------------------------------------------------------
// 官方接口
// ---------------------------------------------------------------------------

function timeoutSignal(ms) {
    return AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
}

function randomHex(bytes) {
    return crypto.randomBytes(bytes).toString('hex');
}

// gacha/get_list 翻页较快时容易触发服务端限流。每个请求之间留出 200–350ms 的随机间隔。
const PAGE_MIN_INTERVAL_MS = 200;
const PAGE_INTERVAL_JITTER_MS = 150;
const PAGE_RETRY_BASE_MS = 1500;
const PAGE_RETRY_MAX_DELAY_MS = 30000;
let lastGachaListRequest = 0;
async function throttleGachaRequest() {
    const interval = PAGE_MIN_INTERVAL_MS + Math.floor(Math.random() * (PAGE_INTERVAL_JITTER_MS + 1));
    const wait = lastGachaListRequest + interval - Date.now();
    if (wait > 0) await delay(wait);
    lastGachaListRequest = Date.now();
}

function retryAfterMs(response) {
    const value = response?.headers?.get?.('retry-after');
    if (!value) return 0;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.min(Math.max(0, seconds * 1000), PAGE_RETRY_MAX_DELAY_MS);
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? Math.min(Math.max(0, timestamp - Date.now()), PAGE_RETRY_MAX_DELAY_MS) : 0;
}

function sessionExpired(error) {
    if (error instanceof SilverSessionError) return true;
    return Boolean(error?.fatal);
}

function buildAuthorizeRequest(session) {
    const profile = getRegionDef(session.region);
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const serverPublicDer = Buffer.from(SDK_SERVER_PUB, 'base64');
    // P-256 SubjectPublicKeyInfo 的最后 65 字节是未压缩公钥点 04 || X || Y。
    const shared = ecdh.computeSecret(serverPublicDer.subarray(-65));
    const key = crypto.createHash('sha256').update(shared).digest();
    const publicKeyDer = Buffer.concat([P256_SPKI_PREFIX, ecdh.getPublicKey()]);
    const publicKeyBase64 = publicKeyDer.toString('base64');
    const body = {
        channelToken: secretText(session.channelToken),
        heiToken: secretText(session.heiToken),
        udid: session.udid,
        channelName: session.channelName || 'email'
    };
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body), 'utf8'), cipher.final()]);
    const payload = Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64');
    const headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Lys-Service': 'app',
        'Lys-Client-Pub': publicKeyBase64,
        'lys-request-base64encoded': 'true',
        'sdk-udid': session.udid,
        'sdk-appid': 'silver',
        'sdk-channelname': session.channelName || 'mobile',
        'sdk-gameversion': session.gameVersion,
        'sdk-platform': 'windows',
        'Lys-TraceId': randomHex(16),
        'Lys-DcAppId': profile.dcAppId,
        'Lys-SessionId': randomHex(16).toUpperCase(),
        'Lys-PageSource': 'login'
    };
    return { payload, headers, key };
}

function decryptAuthorizeResponse(data, key) {
    const raw = Buffer.from(String(data || ''), 'base64');
    if (raw.length < 28) throw new Error('response too short');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(raw.length - 16));
    let plain;
    try {
        plain = Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]);
        return JSON.parse(plain.toString('utf8'));
    } finally {
        plain?.fill(0);
    }
}

function quoteParam(value) {
    // 与 Python urllib.parse.quote(str(value), safe="") 保持一致。
    return encodeURIComponent(String(value)).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
}

async function authorize(session) {
    const profile = getRegionDef(session.region);
    const { payload, headers, key } = buildAuthorizeRequest(session);
    try {
        let response;
        try {
            response = await fetch(profile.sdkBaseUrl + 'api/v3/passport/authorize', {
                method: 'POST', headers, body: payload, signal: timeoutSignal(20000)
            });
        } catch {
            throw new SilverSessionError('无法连接 HeSDK 登录服务，请检查网络连接。', 'network');
        }
        let json;
        try {
            json = await response.json();
        } catch {
            throw new SilverSessionError('HeSDK 返回异常（HTTP ' + response.status + '），请稍后重试。', 'api');
        }
        if (!json || Number(json.code) !== 0) {
            throw new SilverSessionError('登录态验证失败，请重新启动游戏并登录后再试。', 'auth');
        }
        let data;
        try {
            data = decryptAuthorizeResponse(json.data, key);
        } catch {
            throw new SilverSessionError('无法解密 HeSDK 登录响应，请稍后重试。', 'api');
        }
        const ticket = Buffer.from(String(data.ticket || ''), 'utf8');
        data.ticket = '';
        if (!ticket.length) {
            ticket.fill(0);
            throw new SilverSessionError('HeSDK 未返回 ticket，请重新登录游戏后再试。', 'auth');
        }
        return ticket;
    } finally {
        key.fill(0);
    }
}

function buildRedirectUrl(session, ticket, poolId, timestamp = Math.floor(Date.now() / 1000)) {
    const profile = resolveGachaProfile(session);
    const params = {
        inapp: '1', lang: profile.lang, packtype: 'release', pool_id: String(poolId),
        region: profile.region, role_id: session.roleId, ticket: secretText(ticket),
        timeoffset: String(profile.timeoffset), timestamp: String(timestamp), udid: session.udid,
        user_id: session.userId, world_id: profile.serverId
    };
    const formatted = Object.keys(params).map(name => name + '=' + quoteParam(params[name])).join('&');
    const signature = crypto.createHash('md5').update(formatted + GACHA_SECRET).digest('hex');
    return 'https://' + profile.gachaHost + '/gacha/redirect?' + formatted + '&sign=' + signature;
}

async function getPoolToken(session, ticket, poolId) {
    const url = buildRedirectUrl(session, ticket, poolId);
    let response;
    let text;
    try {
        response = await fetch(url, { signal: timeoutSignal(30000), redirect: 'follow' });
        text = await response.text();
    } catch {
        throw new SilverApiError('无法连接破幕记录服务，请检查网络连接。', { code: 'network' });
    }
    const contentType = String(response.headers.get('content-type') || '');
    if (contentType.toLowerCase().startsWith('application/json')) {
        if (/\binvalid_ticket\b/i.test(text)) {
            throw new SilverApiError('破幕记录的一次性凭证已失效。请重新登录后刷新，或在设置中导入兼容的 JSON 备份。',
                { code: 'invalid_ticket', fatal: true });
        }
        throw new SilverApiError('破幕记录服务返回错误，请重新启动游戏登录后再试。', { code: 'auth', fatal: true });
    }
    const match = text.match(/GACHA_ACCESS_TOKEN\s*=\s*"([^"]*)"/);
    if (!match || !match[1]) {
        throw new SilverApiError('获取破幕记录令牌失败，请在游戏内打开一次「破幕记录」后重试。', { code: 'auth', fatal: true });
    }
    return Buffer.from(match[1], 'utf8');
}

async function fetchPage(token, page, cursor = '', { fetchImpl = fetch, gachaHost = GACHA_HOST } = {}) {
    const url = new URL('https://' + gachaHost + GACHA_LIST_PATH);
    url.searchParams.set('page', String(page));
    url.searchParams.set('cursor', cursor);
    url.searchParams.set('t', String(Date.now()));
    for (let attempt = 0; ; attempt++) {
        await throttleGachaRequest();
        let response;
        let text;
        try {
            response = await fetchImpl(url.href, {
                headers: { Authorization: 'Bearer ' + secretText(token) },
                signal: timeoutSignal(30000)
            });
            text = await response.text();
        } catch {
            throw new SilverApiError('拉取破幕记录失败，请检查网络连接。', { code: 'network' });
        }
        let json = null;
        try {
            json = JSON.parse(text);
        } catch {
            // 429 网关也可能返回非 JSON 页面，下面按服务繁忙统一处理。
        }
        const busy = response.status === 429 || Number(json?.code) === -7429
            || String(json?.desc || json?.message || '').toLowerCase() === 'network_busy';
        if (busy) {
            if (attempt < 4) {
                // 服务端限流时先退避再重试同一页；有 Retry-After 时以它为准。
                const waitMs = Math.min(Math.max(
                    PAGE_RETRY_BASE_MS * Math.pow(2, attempt) + Math.floor(Math.random() * 350),
                    retryAfterMs(response)
                ), PAGE_RETRY_MAX_DELAY_MS);
                await delay(waitMs);
                continue;
            }
            throw new SilverApiError('破幕记录服务繁忙，请稍后再试。', { code: 'busy' });
        }
        if (!json) {
            throw new SilverApiError('破幕记录接口返回异常（HTTP ' + response.status + '），请稍后重试。', { code: 'api' });
        }
        if (Number(json.code) !== 0) {
            throw new SilverApiError('破幕记录读取失败，请稍后重试。', { code: 'api' });
        }
        return json;
    }
}

async function fetchPool(session, poolId, { report = () => {}, fetchImpl = fetch } = {}) {
    const definition = POOL_DEFS[poolId];
    const name = definition?.name || String(poolId);
    const rows = [];
    const seenCursors = new Set();
    let page = 1;
    let cursor = '';
    let ticket;
    let token;
    try {
        const profile = resolveGachaProfile(session);
        ticket = await authorize(session);
        token = await getPoolToken(session, ticket, poolId);
        while (true) {
            const json = await fetchPage(token, page, cursor, { fetchImpl, gachaHost: profile.gachaHost });
            const data = json.data;
            if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.log_data)) {
                throw new SilverApiError('记录分页格式异常，请稍后重试。', { code: 'api' });
            }
            const got = data.log_data;
            for (const row of got) {
                if (!row || typeof row !== 'object' || Array.isArray(row) || normalizeLevel(row.level) === null) {
                    throw new SilverApiError('官方记录星级异常，请稍后重试。', { code: 'api' });
                }
                rows.push({
                    pool_id: String(poolId),
                    pool_type_name: String(row.pool_type_name ?? ''),
                    item_name: String(row.item_name ?? ''),
                    item_type_name: String(row.item_type_name ?? ''),
                    date: String(row.date ?? ''),
                    level: Number(row.level),
                    seen_order: rows.length
                });
            }
            // cursor 分页：第一页之后 total_page 也可能恒为 1，只能看 next_cursor。
            const next = data.next_cursor;
            if (!got.length && (page > 1 || (next !== null && next !== undefined && next !== '' && next !== 0))) {
                throw new SilverApiError('破幕记录分页意外中断，请稍后重试。', { code: 'api' });
            }
            if (next === null || next === undefined || next === '' || next === 0) break;
            if (seenCursors.has(String(next))) {
                throw new SilverApiError('破幕记录分页游标重复，请稍后重试。', { code: 'api' });
            }
            seenCursors.add(String(next));
            cursor = String(next);
            page++;
            if (page > 1000) throw new SilverApiError('破幕记录页数异常，请稍后重试。', { code: 'api' });
            report('正在读取「' + name + '」破幕记录 · 第 ' + page + ' 页');
            await delay(50);
        }
        return rows;
    } finally {
        if (Buffer.isBuffer(ticket)) ticket.fill(0);
        if (Buffer.isBuffer(token)) token.fill(0);
    }
}

/** 依次读取 5 个卡池；单个卡池失败不影响其它卡池。 */
async function syncAll(session, { report = () => {}, fetchImpl = fetch } = {}) {
    const pools = {};
    const errors = [];
    try {
        for (const poolId of POOL_ORDER) {
            const name = POOL_DEFS[poolId].name;
            report('正在读取「' + name + '」破幕记录…');
            try {
                pools[poolId] = await fetchPool(session, poolId, { report, fetchImpl });
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                errors.push({ poolId, poolName: name, message, code: error?.code || 'api' });
                if (sessionExpired(error)) break;
            }
        }
    } finally {
        wipeSession(session);
    }
    return { pools, errors };
}

module.exports = {
    SDK_BASE_URL,
    SDK_DC_APPID,
    SDK_BASE_URL_GLOBAL,
    SDK_DC_APPID_GLOBAL,
    SDK_SERVER_PUB,
    GACHA_HOST,
    resolveGachaProfile,
    GACHA_SECRET,
    SILVER_REGIONS,
    getRegionDef,
    SilverSessionError,
    SilverApiError,
    discoverGameRoots,
    discoverSilverClients,
    normalizeGameRoot,
    getDeviceUdid,
    sessionCandidates,
    readVarint,
    parseHeKv,
    kvString,
    unprotectDpapi,
    loadSession,
    wipeSession,
    authorize,
    buildAuthorizeRequest,
    decryptAuthorizeResponse,
    buildRedirectUrl,
    quoteParam,
    getPoolToken,
    fetchPage,
    fetchPool,
    syncAll
};

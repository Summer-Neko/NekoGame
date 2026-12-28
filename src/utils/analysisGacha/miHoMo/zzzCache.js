const fs = require('node:fs/promises');
const path = require('node:path');

const { matchesRegion, clientLogs } = require('./regions');

const GAME_EXE = 'ZenlessZoneZero.exe';
const DATA_DIR = 'ZenlessZoneZero_Data';
const API_PATH = '/common/gacha_record/api/getGachaLog';
const API_HOSTS = {
    nap_cn: ['public-operation-common.mihoyo.com', 'public-operation-nap.mihoyo.com'],
    nap_global: ['public-operation-common.hoyoverse.com', 'public-operation-nap.hoyoverse.com',
        'public-operation-nap-sg.hoyoverse.com', 'public-operation-common-sg.hoyoverse.com']
};

function playerLogs(localLow, selected) {
    return clientLogs(path.join(localLow, 'miHoYo', '绝区零', 'Player.log'),
        path.join(localLow, 'Cognosphere', 'Zenless Zone Zero', 'Player.log'), selected);
}

async function readGameDirectory(log) {
    try {
        const handle = await fs.open(log);
        try {
            const buffer = Buffer.alloc(128 * 1024);
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
            const match = buffer.toString('utf8', 0, bytesRead)
                .match(/Discovering subsystems at path (.+?)[\\/]ZenlessZoneZero_Data[\\/]UnitySubsystems/i);
            if (match) return path.normalize(match[1]);
        } finally {
            await handle.close();
        }
    } catch (error) {
        if (!['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
    }
}

async function findGameDirectory(registeredPaths, localLow, selected) {
    const logs = playerLogs(localLow, selected);
    const candidates = (await Promise.all(logs.map(readGameDirectory))).filter(Boolean);
    candidates.push(...registeredPaths.map(file => path.dirname(file)));
    for (const directory of new Set(candidates)) {
        if (await fs.stat(path.join(directory, GAME_EXE)).then(stat => stat.isFile(), () => false)) {
            return directory;
        }
    }
    throw new Error('找不到绝区零安装位置。请启动游戏，或在游戏库重新选择 ZenlessZoneZero.exe。');
}

function extractGachaUrls(data) {
    const urls = [];
    for (const [value] of data.matchAll(/https:\/\/[\x21-\x7e]+/g)) {
        if (!value.includes('auth_appid=webview_gacha') || !value.includes('authkey=')) continue;
        try {
            const url = new URL(value);
            const params = url.searchParams;
            if (!API_HOSTS[params.get('game_biz')]?.includes(url.host) || url.username || url.password
                || params.get('auth_appid') !== 'webview_gacha' || !params.get('authkey')) continue;
            if (![API_PATH, API_PATH + 'V3'].includes(url.pathname)) continue;
            url.hash = '';
            urls.push(url);
        } catch {
            // Chromium 缓存可能包含不完整的请求键。
        }
    }
    return urls;
}

function extractPlayerLogGachaUrl(log, selected) {
    let latest;
    for (const [, value] of log.matchAll(/\bweb:\s*\d+\s+url:\s*(https:\/\/[^\s"'<>]+)/g)) {
        try {
            const page = new URL(value);
            const params = page.searchParams;
            const biz = params.get('game_biz');
            const pageHosts = biz === 'nap_cn' ? ['webstatic.mihoyo.com']
                : biz === 'nap_global' ? ['webstatic.hoyoverse.com', 'act.hoyolab.com'] : [];
            if (!pageHosts.includes(page.host) || page.username || page.password
                || page.pathname !== '/nap/event/e20230424gacha-v3/index.html'
                || params.get('auth_appid') !== 'webview_gacha' || !params.get('authkey')) continue;
            if (!matchesRegion(page, 'nap', selected)) continue;
            latest = new URL('https://' + API_HOSTS[biz][0] + API_PATH + 'V3' + page.search);
        } catch {
            // Ignore incomplete lines in the game log.
        }
    }
    return latest;
}

async function readPlayerLogGachaUrl(localLow, selected) {
    for (const file of playerLogs(localLow, selected)) {
        const url = await readLogTail(file, selected);
        if (url) return url;
    }
}

async function readLogTail(file, selected) {
    let handle;
    try {
        handle = await fs.open(file);
        const { size } = await handle.stat();
        const buffer = Buffer.alloc(Math.min(size, 1024 * 1024));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, size - buffer.length);
        return extractPlayerLogGachaUrl(buffer.toString('utf8', 0, bytesRead), selected);
    } catch (error) {
        if (!['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
    } finally {
        await handle?.close();
    }
}

async function findCacheDirectory(gameDirectory) {
    const root = path.join(gameDirectory, DATA_DIR, 'webCaches');
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(error => {
        if (error.code === 'ENOENT') throw new Error('未找到网页缓存。请在游戏中打开调频记录页面。');
        throw error;
    });
    const directories = await Promise.all(entries.filter(entry => entry.isDirectory()).map(async entry => {
        const directory = path.join(root, entry.name, 'Cache', 'Cache_Data');
        const stat = await fs.stat(path.dirname(directory)).catch(() => null);
        return { directory, modified: stat?.mtimeMs || 0 };
    }));
    directories.sort((a, b) => b.modified - a.modified || b.directory.localeCompare(a.directory, undefined, { numeric: true }));
    if (!directories[0]?.modified) throw new Error('未找到调频缓存。请在游戏中打开调频记录页面。');
    return directories[0].directory;
}

async function findGachaUrls(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files = entries.filter(entry => entry.isFile() && /^(data_\d+|f_[\da-f]+)$/i.test(entry.name));
    const candidates = [];
    let locked = false;
    for (const entry of files) {
        const file = path.join(directory, entry.name);
        try {
            const stat = await fs.stat(file);
            candidates.push(...extractGachaUrls(await fs.readFile(file, 'latin1'))
                .map(url => ({ url, modified: stat.mtimeMs })));
        } catch (error) {
            if (!['ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
            if (error.code !== 'ENOENT') locked = true;
        }
    }
    candidates.sort((a, b) => (Number(b.url.searchParams.get('timestamp')) || 0) - (Number(a.url.searchParams.get('timestamp')) || 0)
        || Number(b.url.pathname.endsWith('V3')) - Number(a.url.pathname.endsWith('V3'))
        || b.modified - a.modified);
    if (candidates.length) return candidates.map(candidate => candidate.url);
    throw new Error(locked
        ? '部分调频缓存正在使用。请重新打开调频记录后重试，或关闭游戏后刷新数据。'
        : '当前缓存中没有调频记录链接。请在游戏中打开调频记录页面后重试。');
}

async function findGachaUrl(directory) {
    return (await findGachaUrls(directory))[0];
}

module.exports = { findGameDirectory, findCacheDirectory, findGachaUrl, findGachaUrls, extractGachaUrls,
    extractPlayerLogGachaUrl, readPlayerLogGachaUrl };

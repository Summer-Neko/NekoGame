const { ipcMain, app } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { db } = require('./database');
const {cacheDirectory, cacheRef} = require('./settings/gameArtwork');
const { detectedArtwork, detectInstalledGames, classifyDetectedGames, normalizePathKey } = require('./gameDetect');
const { initializeTrackedGames } = require('./gameTracker');
const { syncBackgroundMute } = require('./backgroundMute');

const STEAM_HOSTS = [
    'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/',
    'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/'
];
const STEAM_ART_CANDIDATES = {
    vertical: ['library_600x900_2x.jpg', 'library_600x900.jpg'],
    horizontal: ['library_hero.jpg', 'header.jpg', 'capsule_616x353.jpg']
};

const pathSuggestions = new WeakMap();

async function saveDetectedIcon(game) {
    try {
        const image = await app.getFileIcon(game.path, { size: 'large' });
        const png = image?.toPNG?.();
        if (!png?.length) return game.icon;
        const directory = cacheDirectory(process.env.NEKO_GAME_FOLDER_PATH, 'detected-game-icons');
        const filename = crypto.createHash('sha1').update(normalizePathKey(game.path)).digest('hex') + '.png';
        const file = path.join(directory, filename);
        await fs.writeFile(file, png);
        return cacheRef('detected-game-icons', filename);
    } catch {
        return game.icon;
    }
}

async function downloadImage(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    if (!String(response.headers.get('content-type') || '').toLowerCase().startsWith('image/')) {
        throw new Error('not an image');
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > 12 * 1024 * 1024) throw new Error('invalid image size');
    return buffer;
}

async function cachedSteamArt(appId, kind) {
    const safeId = String(appId || '').replace(/[^0-9]/g, '');
    if (!safeId) return null;
    try {
        const directory = cacheDirectory(process.env.NEKO_GAME_FOLDER_PATH, 'detected-game-art');
        const file = path.join(directory, 'steam-' + safeId + '-' + kind + '.jpg');
        try {
            if ((await fs.stat(file)).size > 0) return cacheRef('detected-game-art', path.basename(file));
        } catch {
            // 尚未缓存，继续下载
        }
        for (const host of STEAM_HOSTS) {
            for (const name of STEAM_ART_CANDIDATES[kind]) {
                try {
                    const image = await downloadImage(host + safeId + '/' + name);
                    await fs.writeFile(file, image);
                    return cacheRef('detected-game-art', path.basename(file));
                } catch {
                    // 尝试下一个候选地址 / 图片
                }
            }
        }
    } catch {
        // 离线或没有权限时保持默认海报
    }
    return null;
}

async function applySteamArt(game) {
    if (!game.steamAppId || !/^\d+$/.test(String(game.steamAppId))) return game;
    const [vertical, horizontal] = await Promise.all([
        cachedSteamArt(game.steamAppId, 'vertical'),
        cachedSteamArt(game.steamAppId, 'horizontal')
    ]);
    return {
        ...game,
        poster_vertical: vertical || game.poster_vertical,
        poster_horizontal: horizontal || game.poster_horizontal
    };
}

async function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    async function run() {
        while (next < items.length) {
            const index = next++;
            results[index] = await worker(items[index], index);
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
    return results;
}

ipcMain.handle('detect-installed-games', async ({ sender }) => {
    try {
        const suggestions = new Map();
        pathSuggestions.set(sender, suggestions);
        const detected = await detectInstalledGames();
        const candidates = classifyDetectedGames(detected, db.all('SELECT id, name, path FROM games'));
        const games = await mapLimit(candidates, 4, async game => {
            if (game.update) {
                suggestions.set(game.path, game.update);
                return game;
            }
            const artwork = detectedArtwork(game);
            if (artwork) return { ...game, ...artwork };
            const [icon, withArt] = await Promise.all([saveDetectedIcon(game), applySteamArt(game)]);
            return { ...withArt, icon };
        });
        return {
            success: true,
            games,
            existingCount: detected.length - games.length,
            total: detected.length
        };
    } catch (error) {
        console.error('自动识别游戏失败:', error);
        return { success: false, message: '自动识别游戏失败，请重试。', games: [], existingCount: 0, total: 0 };
    }
});

ipcMain.handle('update-detected-game-path', async ({ sender }, { id, path: target }) => {
    const suggestions = pathSuggestions.get(sender);
    const previous = suggestions?.get(target);
    if (!previous || previous.id !== id || !(await fs.stat(target)).isFile()) {
        throw new Error('游戏路径已失效，请重新扫描。');
    }
    // 确认期间可能已手动编辑，不能覆盖较新的修改或复用其他游戏的路径。
    const targetKey = normalizePathKey(target);
    if (suggestions !== pathSuggestions.get(sender)
        || db.all('SELECT path FROM games').some(row => normalizePathKey(row.path) === targetKey)) {
        throw new Error('游戏库已发生变化，请重新扫描。');
    }
    const result = db.run('UPDATE games SET path = ? WHERE id = ? AND path = ?', [target, id, previous.path]);
    if (!result.changes) {
        throw new Error('游戏库已发生变化，请重新扫描。');
    }
    suggestions.delete(target);
    initializeTrackedGames();
    syncBackgroundMute();
    return true;
});

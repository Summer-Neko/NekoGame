const { dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { db, db2 } = require('../../app/database');
const { registerGachaRefresh } = require('./gachaRefreshIpc');
const {
    discoverSilverClients, loadSession, resolveGachaProfile, syncAll, wipeSession, SilverSessionError, SilverApiError
} = require('./silverHeSdk');
const { hasSilverTokenConsent, grantSilverTokenConsent, revokeSilverTokenConsent } = require('./silverConsent');
const { normalizeOfficialRows, parseSilverImport, parseBiliImport, buildExportPayload } = require('./silverRecords');
const { saveRecords, loadRecords, getUids, assertUid } = require('./silverStore');
const { storedUidFor } = require('./silverIdentity');
const { POOL_DEFS } = require('./silverPools');
const { startSilverBiliCapture, SilverBiliCaptureError } = require('./silverBiliProxy');

function libraryGamePaths() {
    return new Promise(resolve => {
        try {
            db.all('SELECT path FROM games', (error, rows) => {
                if (error) return resolve([]);
                resolve((rows || []).map(row => row.path)
                    .filter(item => typeof item === 'string' && /silver\s*palace/i.test(item)));
            });
        } catch {
            resolve([]);
        }
    });
}

function publicError(error, fallback) {
    if (error instanceof SilverSessionError || error instanceof SilverApiError) return error.message;
    const message = error instanceof Error ? error.message : '';
    return /^(请|找不到|未找到|读不到|本地|登录态|破幕记录|官方记录|文件|读取|第|未能识别|缺少|无效|UP)/.test(message) ? message : fallback;
}

async function clients() {
    return discoverSilverClients(await libraryGamePaths());
}

ipcMain.handle('silver-channels', async () => [...new Set((await clients()).map(item => item.channel))]);

// 每次刷新都会重新读取本机 HeSDK 登录态并换取一次性 ticket，不依赖浏览器缓存里的短期链接。
registerGachaRefresh('fetchSilverRecords', 'gachaSilver', async (report, selected) => {
    let uid;
    let session;
    try {
        if (!['auto', 'cn', 'global', 'asia', 'hmt', 'eu', 'na'].includes(selected)) {
            return { success: false, message: 'B 服请在「刷新数据」的指引中打开游戏内破幕记录进行同步。' };
        }
        if (!await hasSilverTokenConsent(db)) {
            const message = '需要先同意使用白银之城客户端令牌，才能读取破幕记录。';
            report(message);
            return { success: false, consentRequired: true, uid, message };
        }
        report('正在查找白银之城登录状态…');
        const available = await clients();
        const roots = available.filter(({channel}) => channel !== 'bili' &&
            (selected === 'auto' || channel === (selected === 'cn' ? 'cn' : 'global'))).map(item => item.root);
        session = await loadSession(roots, selected);
        const profile = resolveGachaProfile(session, selected);
        uid = storedUidFor(profile, session.roleId);
        report('正在读取' + profile.label + '破幕记录，请稍候…');
        const { pools, errors } = await syncAll(session, { report });
        const poolIds = Object.keys(pools);
        if (!poolIds.length) {
            const message = errors[0]?.message || '破幕记录读取失败，请稍后重试。';
            report(message);
            return { success: false, uid, message, errors };
        }
        let read = 0;
        let inserted = 0;
        let savedPools = 0;
        const allErrors = [...errors];
        for (const poolId of poolIds) {
            let records;
            try {
                records = normalizeOfficialRows(poolId, pools[poolId], profile.timeoffset / 3600);
            } catch (error) {
                allErrors.push({ poolId, poolName: POOL_DEFS[poolId]?.name || poolId, message: error.message });
                continue;
            }
            try {
                const result = await saveRecords(db2, uid, records);
                read += result.read;
                inserted += result.inserted;
                savedPools++;
            } catch (error) {
                console.error('保存白银之城破幕记录失败:', error.message);
                allErrors.push({ poolId, poolName: POOL_DEFS[poolId]?.name || poolId, message: '写入本地数据库失败。' });
            }
        }
        if (!savedPools) {
            const message = allErrors[0]?.message || '破幕记录读取失败，请稍后重试。';
            report(message);
            return { success: false, uid, message, errors: allErrors };
        }
        const failedNames = [...new Set(allErrors.map(item => item.poolName).filter(Boolean))];
        let message;
        if (failedNames.length) message = '已读取 ' + read + ' 条破幕记录，新增 ' + inserted + ' 条；'
            + failedNames.join('、') + '读取失败，旧数据已保留。';
        else if (!read) message = '当前账号还没有破幕记录。';
        else message = '已读取 ' + read + ' 条破幕记录，新增 ' + inserted + ' 条。';
        message = profile.label + ' · ' + message;
        report(message);
        return { success: true, partial: failedNames.length > 0, uid, message, inserted, total: read, errors: allErrors };
    } catch (error) {
        const message = publicError(error, '读取失败，请重新启动游戏并登录后再试。');
        console.error('读取白银之城破幕记录失败:', error?.message || error);
        report(message);
        return { success: false, uid, message };
    } finally {
        if (session) wipeSession(session);
    }
});

ipcMain.handle('get-silver-token-consent', () => hasSilverTokenConsent(db));
ipcMain.handle('accept-silver-token-consent', () => grantSilverTokenConsent(db));
ipcMain.handle('revoke-silver-token-consent', () => revokeSilverTokenConsent(db));

let silverBiliSession = null;
let silverBiliStarting = false;
let silverBiliStopRequested = false;

ipcMain.handle('start-silver-bili-capture', async event => {
    const sender = event.sender;
    if (silverBiliStarting || silverBiliSession) {
        return { success: false, message: 'B 服同步已在进行中，请先结束当前同步。' };
    }
    silverBiliStarting = true;
    silverBiliStopRequested = false;
    let gone = false;
    let session = null;
    const onDestroyed = () => {
        gone = true;
        if (session) void session.stop();
    };
    sender.once('destroyed', onDestroyed);
    try {
        const onPool = async ({ poolId, uid, rows }) => {
            if (!/^\d{1,24}$/.test(String(uid))) throw new SilverBiliCaptureError('B 服角色 UID 无效。');
            const records = normalizeOfficialRows(poolId, rows, 8);
            return await saveRecords(db2, uid, records);
        };
        session = await startSilverBiliCapture({
            onProgress: state => {
                if (!sender.isDestroyed()) sender.send('silver-bili-progress', state);
            },
            onPool
        });
        silverBiliSession = session;
        if (gone || silverBiliStopRequested) void session.stop();
        return await session.finished;
    } catch (error) {
        return {
            success: false,
            message: error instanceof SilverBiliCaptureError
                ? error.message : '无法启动 B 服同步，请关闭其他代理类应用后重试。'
        };
    } finally {
        silverBiliStarting = false;
        silverBiliStopRequested = false;
        silverBiliSession = null;
        try { sender.removeListener('destroyed', onDestroyed); } catch { /* 窗口已销毁 */ }
    }
});

ipcMain.handle('stop-silver-bili-capture', () => {
    if (silverBiliSession) {
        void silverBiliSession.stop();
        return { success: true };
    }
    if (silverBiliStarting) {
        silverBiliStopRequested = true;
        return { success: true };
    }
    return { success: false, message: '当前没有正在进行的 B 服同步。' };
});

ipcMain.handle('get-silver-uids', async () => getUids(db2));

ipcMain.handle('get-silver-records', async (_event, uid) => {
    try { assertUid(uid); } catch { return []; }
    return loadRecords(db2, uid);
});

ipcMain.handle('export-silver-records', async (_event, uid) => {
    try {
        assertUid(uid);
        const records = await loadRecords(db2, uid);
        if (!records.length) return { success: false, message: '当前账号暂无破幕记录。' };
        const selected = await dialog.showSaveDialog({
            defaultPath: '白银之城-破幕记录-' + uid + '.json',
            filters: [{ name: '破幕记录', extensions: ['json'] }]
        });
        if (selected.canceled) return null;
        const data = JSON.stringify(buildExportPayload(uid, records), null, 2);
        const temporary = selected.filePath + '.' + randomUUID() + '.tmp';
        try {
            await fs.writeFile(temporary, data, { flag: 'wx' });
            await fs.rename(temporary, selected.filePath);
        } finally {
            await fs.rm(temporary, { force: true });
        }
        return { success: true, message: '已导出 ' + records.length + ' 条破幕记录。' };
    } catch (error) {
        console.error('导出白银之城破幕记录失败:', error.message);
        return { success: false, message: '导出破幕记录失败，请检查保存位置。' };
    }
});

ipcMain.handle('import-silver-records', async (_event, fallbackUid, channel) => {
    const selected = await dialog.showOpenDialog({
        properties: ['openFile'], filters: [{ name: '破幕记录', extensions: ['json'] }]
    });
    if (selected.canceled) return null;
    try {
        const file = selected.filePaths[0];
        if ((await fs.stat(file)).size > 20 * 1024 * 1024) throw new Error('文件过大（上限 20 MB）。');
        let data;
        try {
            data = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
        } catch {
            throw new Error('文件不是有效的 JSON。');
        }
        const { uid, records } = channel === 'bili'
            ? parseBiliImport(data, fallbackUid) : parseSilverImport(data, fallbackUid);
        if (!records.length) return { success: false, message: '文件中没有可导入的破幕记录。' };
        const result = await saveRecords(db2, uid, records);
        return {
            success: true, uid, inserted: result.inserted,
            message: '读取 ' + records.length + ' 条破幕记录，新增 ' + result.inserted + ' 条。'
        };
    } catch (error) {
        const message = publicError(error, '文件读取失败，请检查角色 UID 和记录格式。');
        return { success: false, message };
    }
});

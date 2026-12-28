const path = require('node:path');
const fs = require('node:fs');
const { autoUpdater } = require('electron-updater');
const { ipcMain, app, net } = require('electron');
const { renderReleaseNotes, renderReleaseChanges } = require('./releaseNotes');

const githubRepo = 'Summer-Neko/NekoGame';
const startupRetryDelays = [10_000, 10_000, 10_000, 180_000];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const previewNotes = [
    '## 本次更新',
    '- 工具卡片支持 **拖动对换**，顺序会自动保存。',
    '- 抽卡预估新增「还需多少抽」的提示。',
    '',
    '### 试跑更新流程',
    '1. 点击 **下载更新**，查看进度条。',
    '2. 下载完成后，点击 **重启并安装**，查看安装完成状态。',
    '',
    '> 这是开发版模拟，不会联网下载、安装或重启。',
    '',
    '[项目主页](https://github.com/Summer-Neko/NekoGame)'
].join('\n');

function initializeUpdater({ getWindow, getTray }) {
    let store;
    let skippedVersion;
    const preferences = import('electron-store').then(({ default: Store }) => {
        store = new Store();
        skippedVersion = store.get('skippedUpdateVersion');
    }).catch(error => console.error('读取更新设置失败:', error.message));

    const version = app.getVersion();
    const simulated = !app.isPackaged;
    const previewChannel = !simulated && version === '2.3.19' && process.argv.includes('--test-update-2-3-20');
    if (previewChannel) {
        autoUpdater.setFeedURL({ provider: 'generic', url: `https://github.com/${githubRepo}/releases/download/v2.3.20/` });
    }
    const notesDirectory = path.join(__dirname, 'notes');
    const readNotes = name => fs.readFileSync(path.join(notesDirectory, name), 'utf8');
    const releasedNotes = fs.readdirSync(notesDirectory)
        .filter(file => /^\d+\.\d+\.\d+\.md$/.test(file))
        .map(file => file.slice(0, -3))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    const installedRelease = {
        version,
        notesHtml: releasedNotes.includes(version) ? renderReleaseChanges(readNotes(version + '.md')) : '',
        historyHtml: releasedNotes
            .filter(older => older.localeCompare(version, 'en', { numeric: true }) < 0)
            .map(older => `<h3>${older}</h3>` + renderReleaseChanges(readNotes(older + '.md')))
            .join('') + renderReleaseNotes(readNotes('history.md'))
    };
    let state = { phase: simulated ? 'development' : 'idle', version, simulated, previewChannel };
    let pending;
    let offered;
    let retryTimer;

    function publish(phase, details = {}) {
        const notes = offered && details.target === offered.version
            ? { notesHtml: offered.notesHtml, releaseUrl: offered.releaseUrl } : {};
        state = { phase, version, simulated, previewChannel, ...notes, ...details };
        const window = getWindow();
        if (window && !window.isDestroyed()) window.webContents.send('app-update-state', state);
        getTray()?.setToolTip(phase === 'downloading' ? `NekoGame · 正在下载 ${state.percent}%` : 'NekoGame');
    }

    function fail(error) {
        console.error('应用更新失败:', error.message);
        publish('error');
    }

    function run(operation, onFailure = fail) {
        if (pending) return pending;
        pending = Promise.resolve().then(operation).catch(onFailure).finally(() => { pending = null; });
        return pending;
    }

    function check(manual, retry = 0) {
        if (pending || ['downloading', 'ready', 'installing'].includes(state.phase) || (simulated && !manual)) return;
        clearTimeout(retryTimer);
        offered = null;
        publish('checking');
        return run(async () => {
            if (simulated) {
                await delay(350);
                offered = { version: version + '（预览）', notesHtml: renderReleaseNotes(previewNotes) };
                publish('available', { target: offered.version });
                return;
            }
            const result = await autoUpdater.checkForUpdates();
            if (state.phase === 'checking') {
                if (!result) throw new Error('未获得更新检查结果');
                publish('current');
            }
            if (manual && state.phase === 'skipped' && offered) publish('available', { target: offered.version });
        }, error => {
            if (manual || retry >= startupRetryDelays.length || state.phase !== 'checking') return fail(error);
            // Leave the updater free for a manual check during the backoff.
            publish('retrying');
            retryTimer = setTimeout(() => {
                if (state.phase === 'retrying') check(false, retry + 1);
            }, startupRetryDelays[retry]);
        });
    }

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on('error', error => {
        if (!pending || state.phase === 'installing') fail(error);
    });
    autoUpdater.on('update-available', info => {
        const tag = encodeURIComponent(info.tag || 'v' + info.version);
        // GitHub's Atom feed returns generated HTML. Fetch the source Markdown in that case.
        const raw = typeof info.releaseNotes === 'string' && !/^\s*<[a-z]/i.test(info.releaseNotes)
            ? info.releaseNotes : '';
        const offer = {
            version: info.version,
            notesHtml: renderReleaseChanges(raw),
            releaseUrl: `https://github.com/${githubRepo}/releases/tag/${tag}`
        };
        offered = offer;
        publish(info.version === skippedVersion ? 'skipped' : 'available', { target: info.version });
        if (!offer.notesHtml) {
            net.fetch(`https://api.github.com/repos/${githubRepo}/releases/tags/${tag}`, {
                signal: AbortSignal.timeout(5000),
                headers: { Accept: 'application/vnd.github+json' }
            }).then(async response => {
                if (!response.ok) return;
                const release = await response.json();
                if (offered !== offer || state.target !== offer.version) return;
                offer.notesHtml = renderReleaseChanges(release.body);
                const { phase, target, percent, bytesPerSecond } = state;
                publish(phase, { target, percent, bytesPerSecond });
            }).catch(() => {});
        }
    });
    autoUpdater.on('update-not-available', () => publish('current'));
    autoUpdater.on('download-progress', progress => {
        publish('downloading', {
            target: offered?.version,
            percent: Math.round(Math.min(100, Math.max(0, progress.percent || 0))),
            bytesPerSecond: progress.bytesPerSecond || 0
        });
    });
    autoUpdater.on('update-downloaded', info => publish('ready', { target: info.version }));

    ipcMain.handle('app-update-state', () => state);
    ipcMain.handle('app-update-action', async (_event, action) => {
        await preferences;
        if (action === 'check') {
            await check(true);
        } else if (!pending && state.phase === 'available' && offered) {
            if (action === 'skip') {
                if (!simulated) {
                    skippedVersion = offered.version;
                    try {
                        store?.set('skippedUpdateVersion', skippedVersion);
                    } catch (error) {
                        console.error('保存版本跳过设置失败:', error.message);
                    }
                }
                publish('skipped', { target: offered.version });
            } else if (action === 'download') {
                publish('downloading', { target: offered.version, percent: 0, bytesPerSecond: 0 });
                await run(async () => {
                    if (!simulated) return autoUpdater.downloadUpdate();
                    for (const percent of [9, 24, 42, 63, 83, 100]) {
                        await delay(240);
                        publish('downloading', { target: offered.version, percent, bytesPerSecond: 0 });
                    }
                    publish('ready', { target: offered.version });
                });
            }
        } else if (action === 'install' && state.phase === 'ready') {
            await pending;
            if (state.phase === 'ready') {
                publish('installing', { target: state.target });
                await run(async () => {
                    if (!simulated) return autoUpdater.quitAndInstall(false, true);
                    await delay(500);
                    publish('simulated-installed', { target: offered.version });
                });
            }
        }
        return state;
    });
    ipcMain.handle('app-installed-release', async () => {
        await preferences;
        return {
            ...installedRelease,
            showOnStartup: !simulated && store?.get('seenInstalledReleaseNotesVersion') !== version
        };
    });
    ipcMain.handle('app-installed-release-seen', async event => {
        if (simulated || event.sender !== getWindow()?.webContents) return;
        await preferences;
        store?.set('seenInstalledReleaseNotesVersion', version);
    });

    return async function start() {
        await preferences;
        check(false);
    };
}

module.exports = { initializeUpdater };

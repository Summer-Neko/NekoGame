const fs = require('node:fs');
const { app, ipcMain, dialog } = require('electron');
const path = require('node:path');
const { files, validate, clean, checkPaths, transfer, moveMarker } = require('./dataTransfer');
const profile = app.getPath('userData');
const customPathFile = path.join(profile, 'customDataPath.json');
const defaultDataPath = path.join(profile, 'NekoGame');

// A development profile can otherwise point at the installed app or its live databases.
function checkDevTarget(folder) {
    if (app.isPackaged || process.env.NEKOGAME_DEV !== '1') return;
    const release = path.join(app.getPath('appData'), 'nekogame');
    const blocked = [release, path.join(release, 'NekoGame')];
    const config = path.join(release, 'customDataPath.json');
    if (fs.existsSync(config)) {
        const { currentPath, pending } = JSON.parse(fs.readFileSync(config, 'utf8'));
        blocked.push(currentPath, pending?.target);
    }
    const resolvePath = dir => fs.existsSync(dir) ? fs.realpathSync.native(dir) : path.resolve(dir);
    const target = resolvePath(folder);
    if (fs.existsSync(path.join(target, 'NekoGame.exe')) ||
        blocked.some(dir => dir && !path.relative(resolvePath(dir), target))) {
        throw Error('测试版不能使用正式版安装目录或数据目录，请选择独立的文件夹。');
    }
}

function save(config) {
    const tmp = customPathFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(config));
    fs.renameSync(tmp,customPathFile);
}
function notify(message) {
    app.whenReady().then(() => dialog.showMessageBox({type:'warning', title:'数据目录', message}));
}
let currentPath = defaultDataPath;
let cleanup;
if (fs.existsSync(customPathFile)) {
    try {
        const config = JSON.parse(fs.readFileSync(customPathFile, 'utf8'));
        if (config.currentPath && fs.statSync(config.currentPath).isDirectory()) {
            checkDevTarget(config.currentPath);
            currentPath = config.currentPath;
        }
        if (config.pending && currentPath === config.currentPath) {
            const source = currentPath;
            const { target, useExisting, snapshot } = config.pending;
            // Never overwrite a newly arrived database after confirmation.
            save({ currentPath });
            checkDevTarget(target);
            if (snapshot !== fingerprint(target)) throw Error('目标数据已变化，请重新选择');
            const names = transfer(source, target, useExisting, () => save({ currentPath: target }));
            if (names) {
                currentPath = target;
                cleanup = () => clean(source,names);
            }
        }
    } catch (error) { notify('未切换数据目录。原文件已保留。\n' + error.message); }
}
fs.mkdirSync(currentPath,{recursive:true});
process.env.NEKO_GAME_FOLDER_PATH = currentPath;
try { moveMarker(currentPath); } catch (error) { console.warn('无法整理白银之城旧标记',error.message); }

exports.finishTransfer = () => {
    if (!cleanup) return;
    try { cleanup(); } catch (error) { notify('已切换数据目录，部分旧数据无法清理。\n' + error.message); }
    cleanup = null;
};

function fingerprint(folder) {
    const hash = require('node:crypto').createHash('sha256');
    for (const name of files(folder).sort()) {
        const stat = fs.statSync(path.join(folder,name));
        hash.update(JSON.stringify([name,stat.size,stat.mtimeMs]));
    }
    return hash.digest('hex');
}
const cancel = { success:false, canceled:true, message:'已取消' };
let switching = false;
async function choose(reset) {
    if (switching) return cancel;
    switching = true;
    try {
        let target = defaultDataPath;
        if (!reset) {
            const choice = await dialog.showOpenDialog({ properties:['openDirectory'], defaultPath:path.dirname(currentPath) });
            if (choice.canceled || !choice.filePaths.length) return cancel;
            const folder = choice.filePaths[0];
            target = path.basename(folder).toLowerCase() === 'nekogame' &&
                (files(folder).length || !fs.existsSync(path.join(folder,'NekoGame'))) ? folder : path.join(folder,'NekoGame');
            if (!path.relative(folder,profile)) target = defaultDataPath;
        }
        checkDevTarget(target);
        if (!checkPaths(currentPath,target)) return {success:true,path:currentPath};
        const existing = files(target).length > 0;
        let usable = false;
        if (existing) {
            try { validate(target); usable = true; } catch { /* only allow explicit replacement */ }
        }
        const snapshot = fingerprint(target);
        const actions = usable ? ['使用已有数据','迁移并覆盖','取消'] : [existing ? '迁移并覆盖' : '迁移数据','取消'];
        const cancelId = actions.length - 1;
        const { response } = await dialog.showMessageBox({
            type: existing ? 'warning' : 'question', title:existing ? '检测到已有数据' : '更改数据目录',
            message: usable ? '使用目标目录的数据，还是用当前数据覆盖它？' :
                existing ? '目标目录中的应用数据不完整或无法验证，仍要覆盖吗？' : '迁移数据并重新启动 NekoGame？',
            detail:'当前位置　' + currentPath + '\n目标位置　' + target + '\n\n' +
                (usable ? '使用已有数据会丢弃当前数据，不会合并。迁移并覆盖会替换目标中的应用数据。\n' : '') +
                '切换成功后会清理原目录中的应用数据，包括数据库、备份、导出、同步配置与缓存。其他文件将保留。',
            buttons:actions, cancelId, defaultId:existing ? cancelId : 0, noLink:true
        });
        if (response < 0 || response >= cancelId || !Number.isInteger(response)) return cancel;
        save({currentPath,pending:{target,useExisting:usable && response === 0,snapshot}});
        app.relaunch();
        app.exit();
        return {success:true,path:target};
    } catch (error) {
        return {success:false,message:'路径切换失败\n' + error.message};
    } finally { switching = false; }
}
ipcMain.handle('browse-dataFile', () => choose(false));
ipcMain.handle('reset-dataFile', () => choose(true));
ipcMain.handle('get-dataFile-path', () => ({path:currentPath}));

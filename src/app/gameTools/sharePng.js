const { ipcMain, dialog, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const outputs = new WeakMap();

// Only the native file picker can grant a destination, scoped to this renderer.
ipcMain.handle('history-save-start', async ({ sender }, count) => {
    if (!Number.isInteger(count) || count < 1 || count > 5000) throw Error('图片数量异常');
    const owner = BrowserWindow.fromWebContents(sender);
    const name = 'NekoGame-' + Date.now();
    outputs.delete(sender);
    if (count === 1) {
        const { canceled, filePath } = await dialog.showSaveDialog(owner, {
            title: '保存抽卡分享图', defaultPath: name + '.png', filters: [{ name: 'PNG 图片', extensions: ['png'] }]
        });
        if (canceled || !filePath) return false;
        if (path.extname(filePath).toLowerCase() !== '.png') throw Error('请保存为 PNG');
        outputs.set(sender, { filePath, count, next: 0 });
    } else {
        const result = await dialog.showOpenDialog(owner, {
            title: '选择分享图保存目录', properties: ['openDirectory', 'createDirectory']
        });
        if (result.canceled || !result.filePaths.length) return false;
        const folder = path.join(result.filePaths[0], name);
        await fs.mkdir(folder);
        outputs.set(sender, { folder, count, next: 0 });
    }
    return true;
});

ipcMain.handle('history-save-page', async ({ sender }, index, bytes) => {
    const job = outputs.get(sender);
    if (!job || index !== job.next || !(bytes instanceof Uint8Array) || bytes.length > 48 * 1024 * 1024 ||
        Buffer.from(bytes.subarray(0, 8)).toString('hex') !== '89504e470d0a1a0a') throw Error('无法保存分享图片');
    const file = job.filePath || path.join(job.folder, String(index + 1).padStart(3, '0') + '.png');
    job.next++;
    if (job.next === job.count) outputs.delete(sender);
    await fs.writeFile(file, bytes, { flag: job.folder ? 'wx' : 'w' });
});
ipcMain.handle('history-save-end', ({ sender }) => outputs.delete(sender));

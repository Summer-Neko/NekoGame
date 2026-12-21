const { ipcMain, BrowserWindow, shell,app, dialog} = require('electron');
const { db, addGame, deleteGame, updateGame} = require('../database');
const {initializeTrackedGames} = require("../gameTracker");
const { syncBackgroundMute } = require('../backgroundMute');


// 选择路径对话框
ipcMain.handle("dialog:openDirectory", async () => {
    return dialog.showOpenDialog({ properties: ["openDirectory"] });
});

// 选择图片文件对话框
ipcMain.handle("dialog:selectImageFile", async () => {
    const result = await dialog.showOpenDialog({
        properties: ["openFile"],
        filters: [
            { name: 'Images', extensions: ['jpg', 'png', 'gif'] }
        ]
    });
    if (result.canceled || result.filePaths.length === 0) {
        return null;
    }
    return result.filePaths[0];
});

// 文件选择对话框，允许选择 .exe 文件
ipcMain.handle("dialog:openFile", async () => {
    return dialog.showOpenDialog({
        properties: ["openFile"],
        filters: [
            { name: 'Executable Files', extensions: ['exe'] },
            { name: 'All Files', extensions: ['*'] }
        ]
    });
});


// Library and tool covers do not use the home page's daily or fortnight totals.
ipcMain.handle("load-games", () => db.all(`
    SELECT g.id, g.name, g.icon, g.poster_horizontal, g.poster_vertical, g.artwork_crops, g.total_time, g.path, g.background_mute,
           (SELECT MAX(start_time) FROM game_sessions WHERE game_id = g.id) AS last_started
    FROM games g
    ORDER BY last_started DESC, g.id DESC
`));

ipcMain.handle("add-game", async (event, gameData) => {
    return new Promise((resolve, reject) => {
        addGame(gameData, (err, gameId) => {
            if (err) reject(err);
            else {
                resolve(gameId);
                initializeTrackedGames(); // 在添加新游戏后重新初始化游戏追踪
                syncBackgroundMute();
            }
        });
    });
});


// 删除游戏及相关数据
ipcMain.handle("delete-game", async (event, gameId) => {
    return new Promise((resolve, reject) => {
        deleteGame(gameId, (err) => {
            if (err) reject(err);
            else {
                initializeTrackedGames();
                syncBackgroundMute();
                resolve();
            }
        });
    });
});

// 更新游戏数据
ipcMain.handle("update-game", async (event, gameData) => {
    return new Promise((resolve, reject) => {
        updateGame(gameData, (err) => {
            if (err) reject(err);
            else {
                initializeTrackedGames();
                syncBackgroundMute();
                resolve();
            }
        });
    });
});

ipcMain.handle("set-game-background-mute", (event, gameId, enabled) => {
    const id = Number(gameId);
    if (!Number.isSafeInteger(id) || id <= 0) return { success: false, message: '游戏不存在。' };
    const value = enabled ? 1 : 0;
    try {
        const result = db.prepare('UPDATE games SET background_mute = ? WHERE id = ?').run(value, id);
        if (!result.changes) return { success: false, message: '游戏不存在。' };
        syncBackgroundMute();
        return { success: true, enabled: Boolean(value) };
    } catch (error) {
        console.error('保存后台静音设置失败:', error.message);
        return { success: false, message: '保存后台静音设置失败。' };
    }
});

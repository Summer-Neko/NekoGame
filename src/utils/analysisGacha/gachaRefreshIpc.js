const { ipcMain } = require('electron');

const activeRefreshes = new Map();

ipcMain.handle('wait-for-gacha-refresh', (event, channel) => {
    const refresh = activeRefreshes.get(channel);
    if (!refresh) return null;
    refresh.attach(event.sender);
    return refresh.pending;
});

function registerGachaRefresh(channel, route, refresh) {
    ipcMain.handle(channel, (event, selected = 'auto') => {
        const current = activeRefreshes.get(channel);
        if (current) {
            if (current.selected !== selected) {
                return { success: false, message: '其他区服正在同步，请完成后再刷新。' };
            }
            current.attach(event.sender);
            return current.pending;
        }

        const senders = new Set([event.sender]);
        let latestStatus;
        const sendStatus = (sender, message) => {
            if (!sender.isDestroyed()) sender.send('gacha-records-status', message, route);
        };
        const report = message => {
            latestStatus = message;
            for (const sender of senders) sendStatus(sender, message);
        };
        const pending = Promise.resolve().then(() => refresh(report, selected))
            .finally(() => activeRefreshes.delete(channel));
        activeRefreshes.set(channel, {
            pending, selected,
            attach(sender) {
                senders.add(sender);
                if (latestStatus) sendStatus(sender, latestStatus);
            }
        });
        return pending;
    });
}

module.exports = { registerGachaRefresh };

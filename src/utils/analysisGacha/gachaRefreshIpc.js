const { ipcMain } = require('electron');

const activeRefreshes = new Map();

ipcMain.handle('wait-for-gacha-refresh', (event, channel) => {
    const refresh = activeRefreshes.get(channel);
    if (!refresh) return null;
    refresh.attach(event.sender);
    return refresh.pending;
});

function registerGachaRefresh(channel, route, refresh) {
    ipcMain.handle(channel, event => {
        const current = activeRefreshes.get(channel);
        if (current) {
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
        const pending = Promise.resolve().then(() => refresh(report))
            .finally(() => activeRefreshes.delete(channel));
        activeRefreshes.set(channel, {
            pending,
            attach(sender) {
                senders.add(sender);
                if (latestStatus) sendStatus(sender, latestStatus);
            }
        });
        return pending;
    });
}

module.exports = { registerGachaRefresh };

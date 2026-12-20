// The main process owns the tray, game tracking and updater. Only release the
// hidden renderer, after it confirms that no dialog or interactive job is open.
function watchTrayIdle(win, ipc, remember, delay = 90000) {
    let timer;
    let generation = 0;
    const cancel = () => {
        generation++;
        clearTimeout(timer);
    };
    function schedule() {
        cancel();
        timer = setTimeout(() => {
            if (win.isDestroyed() || win.isVisible() || win.webContents.isDestroyed()) return;
            win.webContents.send('tray-idle-check', generation);
        }, delay);
    }
    function reply(event, state) {
        if (event.sender !== win.webContents || state?.generation !== generation || win.isVisible()) return;
        if (state.busy) return schedule();
        remember({ bounds: win.getNormalBounds(), maximized: win.isMaximized(),
            route: { page: state.page || 'home', tool: state.tool || '', game: state.game || '' } });
        win.destroy();
    }
    win.on('hide', schedule);
    win.on('show', cancel);
    ipc.on('tray-idle-result', reply);
    win.once('closed', () => {
        cancel();
        ipc.removeListener('tray-idle-result', reply);
    });
}
module.exports = { watchTrayIdle };

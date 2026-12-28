const uiPreferences = (() => {
    const api = window.electronAPI;
    const values = new Map();
    let connected = false;
    async function open() {
        const legacy = {};
        try {
            for (const key of Object.keys(localStorage)) {
                if (/^(?:game-tools-order|home-(?:weekly|monthly|half-year)-range|library-activity-period|gacha-(?:range|region)-\w+|\w+_hidden_pools|art\.(?:keepUpdated|lastComplete|games)|art\.prompt\.\w+|nekogame\.welcome\.art\.v1)$/.test(key)) {
                    legacy[key] = localStorage.getItem(key);
                }
            }
            const saved = await api.invoke('open-ui-preferences', legacy);
            for (const [key, value] of Object.entries(saved)) values.set(key, value);
            connected = true;
            for (const key of Object.keys(legacy)) localStorage.removeItem(key);
        } catch { /* Keep the previous store usable if migration cannot complete. */ }
    }
    return {
        ready: open(),
        getItem: key => connected ? values.get(key) ?? null : localStorage.getItem(key),
        setItem(key, value) {
            if (!connected) return localStorage.setItem(key,value);
            values.set(key,value);
            api.send('save-ui-preference', { key, value });
        }
    };
})();

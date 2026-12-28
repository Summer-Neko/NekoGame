// Store display preferences with the user's databases, separate from native app settings.
const keyPattern = /^(?:game-tools-order|home-(?:weekly|monthly|half-year)-range|library-activity-period|gacha-(?:range|region)-\w+|\w+_hidden_pools|art\.(?:keepUpdated|lastComplete|games)|art\.prompt\.\w+|nekogame\.welcome\.art\.v1)$/;
function createPreferences(db) {
    const write = db.prepare('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)');
    const add = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
    const read = db.prepare("SELECT key,value FROM settings WHERE key LIKE 'ui.%'");
    function save(statement, key, value) {
        if (!keyPattern.test(key) || typeof value !== 'string' || value.length > 32768) throw Error('无效的显示设置');
        statement.run('ui.' + key, value);
    }
    return {
        open: db.transaction(legacy => {
            for (const [key, value] of Object.entries(legacy)) save(add, key, value);
            return Object.fromEntries(read.all().map(row => [row.key.slice(3), row.value]));
        }),
        set: (key,value) => save(write,key,value)
    };
}
module.exports = { createPreferences };

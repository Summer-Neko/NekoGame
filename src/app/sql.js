const BetterSqlite = require('better-sqlite3');

// Keep the existing IPC callbacks while allowing native prepared statements
// and synchronous transactions on the same connection.
function bind(value) {
    if (value === undefined) return null;
    return typeof value === 'boolean' ? Number(value) : value;
}

class Database extends BetterSqlite {
    query(method, sql, params, callback) {
        if (typeof params === 'function') {
            callback = params;
            params = [];
        }
        let result;
        try {
            const values = Array.isArray(params) ? params.map(bind) : bind(params);
            result = this.prepare(sql)[method](values);
        } catch (error) {
            if (!callback) throw error;
            queueMicrotask(() => callback(error));
            return;
        }
        if (!callback) return result;
        if (method === 'run') {
            const info = { changes: result.changes, lastID: result.lastInsertRowid };
            queueMicrotask(() => callback.call(info, null));
        } else {
            queueMicrotask(() => callback(null, result));
        }
    }

    get(sql, values = [], callback) { return this.query('get', sql, values, callback); }
    all(sql, values = [], callback) { return this.query('all', sql, values, callback); }
    run(sql, values = [], callback) { return this.query('run', sql, values, callback); }

    batch(sql, rows) {
        const stmt = this.prepare(sql);
        return this.transaction(() => {
            let changes = 0;
            for (const row of rows) changes += stmt.run(row.map(bind)).changes;
            return changes;
        })();
    }
}

module.exports = { Database };

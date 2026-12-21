const { Database } = require('./sql');
const path = require('path');
const dayjs = require('dayjs');
const timezone = require('dayjs/plugin/timezone');
const utc = require('dayjs/plugin/utc');

dayjs.extend(utc);
dayjs.extend(timezone);
const chinaTimezone = 'Asia/Shanghai';


// 获取 nekoGameFolderPath
const nekoGameFolderPath = process.env.NEKO_GAME_FOLDER_PATH;

const db = new Database(path.join(nekoGameFolderPath, 'neko_game.db'));
const db2 = new Database(path.join(nekoGameFolderPath, 'gacha_data.db'));

function initializeDatabase() {
    db.transaction(() => db.exec(`
        CREATE TABLE IF NOT EXISTS games (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            icon BLOB,
            poster_vertical BLOB,
            poster_horizontal BLOB,
            path TEXT UNIQUE NOT NULL,
            total_time INTEGER DEFAULT 0,
            background_mute INTEGER NOT NULL DEFAULT 0,
            artwork_crops TEXT
        );
        CREATE TABLE IF NOT EXISTS game_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game_id INTEGER NOT NULL,
            start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            end_time TIMESTAMP,
            duration INTEGER,
            FOREIGN KEY (game_id) REFERENCES games (id)
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT
        );
        CREATE TABLE IF NOT EXISTS analysis_cache (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            analysis_type TEXT NOT NULL,
            date DATE NOT NULL,
            data TEXT NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(analysis_type, date)
        );
        CREATE INDEX IF NOT EXISTS idx_game_sessions_game_id ON game_sessions (game_id);
        CREATE INDEX IF NOT EXISTS idx_game_sessions_start_time ON game_sessions (start_time)
    `))();
    if (!db.pragma('table_info(games)').some(field => field.name === 'background_mute')) {
        db.exec('ALTER TABLE games ADD COLUMN background_mute INTEGER NOT NULL DEFAULT 0');
    }
    if (!db.pragma('table_info(games)').some(field => field.name === 'artwork_crops')) {
        db.exec('ALTER TABLE games ADD COLUMN artwork_crops TEXT');
    }
    db2.transaction(() => {
        db2.exec(require('../utils/analysisGacha/silverStore').SILVER_SCHEMA_SQL);
        db2.exec('CREATE INDEX IF NOT EXISTS idx_silver_history ON silver_gacha(uid, time DESC, position ASC)');
        db2.exec(`
        CREATE TABLE IF NOT EXISTS gacha_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id TEXT NOT NULL,
            card_pool_type TEXT NOT NULL,
            resource_id TEXT,
            quality_level INTEGER,
            resource_type TEXT,
            name TEXT,
            count INTEGER,
            timestamp TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_wuwa_snapshot ON gacha_logs(player_id, card_pool_type, timestamp);
        `);
        if (!db2.pragma('table_info(gacha_logs)').some(field => field.name === 'draw_order')) {
            db2.exec('ALTER TABLE gacha_logs ADD COLUMN draw_order INTEGER');
        }
        require('../utils/analysisGacha/miHoMo/insertLogs').ensureAccountKeys(db2);
        db2.exec('CREATE INDEX IF NOT EXISTS idx_wuwa_history ON gacha_logs(player_id, timestamp DESC, draw_order ASC, id DESC)');
        for (const table of ['genshin_gacha','starRail_gacha','zzz_gacha','miliastra_gacha']) {
            db2.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_history ON ${table}(uid, time DESC, length(id) DESC, id DESC)`);
        }
    })();
}

// 添加游戏信息
function addGame(gameData, callback) {
    const { name, icon, poster_vertical, poster_horizontal, path, artwork_crops } = gameData;
    db.run(
        `INSERT INTO games (name, icon, poster_vertical, poster_horizontal, path, artwork_crops) VALUES (?, ?, ?, ?, ?, ?)`,
        [name, icon, poster_vertical, poster_horizontal, path, artwork_crops || ''],
        function (err) {
            if (err) return callback(err);
            callback(null, this.lastID);
        }
    );
}


function getSetting(key, callback) {
    db.get(`SELECT value FROM settings WHERE key = ?`, [key], (err, row) => {
        if (err) {
            console.error("Error fetching setting:", err);
            callback(err);
        } else {
            callback(null, row ? row.value : "false"); // 返回默认值 "false"
        }
    });
}


function setSetting(key, value, callback) {
    db.run(`INSERT INTO settings (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, value], (err) => {
        if (err) {
            console.error("Error setting value:", err);
            callback(err);
        } else {
            callback(null);
        }
    });
}





// 获取游戏详细信息
function getGameDetails(gameId, callback) {
    db.get(`
        SELECT g.name, g.icon, g.poster_horizontal, g.poster_vertical, g.path,
               g.total_time, g.background_mute, g.artwork_crops,
               (SELECT MAX(start_time) FROM game_sessions WHERE game_id = g.id) AS last_started,
               (SELECT end_time FROM game_sessions WHERE game_id = g.id ORDER BY end_time DESC LIMIT 1) AS last_played,
               (SELECT CASE WHEN g.total_time > 0 THEN 
                   (SELECT COUNT(*) + 1 FROM games AS g2 WHERE g2.total_time > g.total_time)
                   ELSE '--' END) AS rank
        FROM games AS g
        WHERE g.id = ?
    `, [gameId], callback);
}

// 获取游戏时长趋势数据
function getGameTrendData(gameId, callback) {
    db.all(`
        SELECT DATE(start_time) AS date, SUM(duration) AS total_time
        FROM game_sessions
        WHERE game_id = ?
        GROUP BY DATE(start_time)
        ORDER BY date DESC
        LIMIT 30
    `, [gameId], (err, rows) => {
        if (err) return callback(err);
        const sortedRows = rows.sort((a, b) => new Date(a.date) - new Date(b.date));
        callback(null, sortedRows);
    });
}



function getGameTimeData(callback) {
    const now = dayjs().tz(chinaTimezone);
    const todayStart = now.startOf('day').format('YYYY-MM-DD HH:mm:ss');
    const twoWeeksAgo = now.subtract(14, 'days').format('YYYY-MM-DD HH:mm:ss');

    db.all(`
        SELECT 
            g.id,
            g.name,
            g.icon,
            g.poster_horizontal,
            g.poster_vertical,
            g.artwork_crops,
            g.total_time,
            g.path,
            MAX(s.start_time) AS last_started,
            COALESCE(SUM(CASE WHEN s.start_time >= ? THEN s.duration ELSE 0 END), 0) AS today_time,
            COALESCE(SUM(CASE WHEN s.start_time >= ? THEN s.duration ELSE 0 END), 0) AS two_weeks_time
        FROM games g
        LEFT JOIN game_sessions s ON g.id = s.game_id
        GROUP BY g.id
        ORDER BY today_time DESC
    `, [todayStart, twoWeeksAgo], (err, rows) => {
        if (err) {
            console.error("Error fetching game time data:", err);
            callback(err);
        } else {
            callback(null, rows);
        }
    });
}

function deleteGame(gameId, callback) {
    try {
        db.transaction(() => {
            db.prepare('DELETE FROM game_sessions WHERE game_id = ?').run(gameId);
            db.prepare('DELETE FROM games WHERE id = ?').run(gameId);
            db.exec('DELETE FROM analysis_cache');
        })();
    } catch (error) { return callback(error); }
    callback(null);
}

// 检查路径是否已存在
function updateGame(gameData, callback) {
    const { id, name, icon, poster_vertical, poster_horizontal, path, artwork_crops } = gameData;

    db.get(`SELECT id FROM games WHERE path = ? AND id != ?`, [path, id], (err, row) => {
        if (row) {
            return callback(new Error("游戏路径已存在"));
        }
        db.run(`
            UPDATE games SET name = ?, icon = ?, poster_vertical = ?, poster_horizontal = ?, path = ?, artwork_crops = ?
            WHERE id = ?
        `, [name, icon, poster_vertical, poster_horizontal, path, artwork_crops || '', id], callback);
    });
}

//获取过去半年的每日游戏时长数据
function getGameDailyTimeData(gameId, callback) {
    db.all(`
        SELECT start_time, SUM(duration) AS total_time
        FROM game_sessions
        WHERE game_id = ? AND start_time >= datetime('now', '-6 months')
        GROUP BY DATE(start_time)
        ORDER BY start_time ASC
    `, [gameId], (err, rows) => {
        if (err) {
            console.error("Error fetching daily time data:", err);
            callback(err);
        } else {
            // 使用 dayjs 将每个记录的 start_time 转换为 UTC-8 的日期
            const transformedRows = rows.map(row => {
                const dateInUTC8 = dayjs(row.start_time).tz('Asia/Shanghai').format('YYYY-MM-DD');
                return {
                    date: dateInUTC8,
                    total_time: row.total_time
                };
            });
            callback(null, transformedRows);
        }
    });
}


//计算逻辑以返回平均每日游戏时间。
function getGameAverageDailyTimeData(gameId, callback) {
    db.all(`
        SELECT DATE(start_time) AS date, SUM(duration) AS total_time
        FROM game_sessions
        WHERE game_id = ? AND DATE(start_time) >= DATE('now', '-6 months')
        GROUP BY DATE(start_time)
        ORDER BY date ASC
    `, [gameId], (err, rows) => {
        if (err) {
            console.error("Error fetching average daily time data:", err);
            callback(err);
        } else {
            // 计算出勤日的平均每日游戏时间
            const totalDays = rows.length;
            const totalTime = rows.reduce((sum, row) => sum + row.total_time, 0);
            const averageTimePerDay = totalDays > 0 ? (totalTime / totalDays) / 3600 : 0; // 转换为小时

            callback(null, averageTimePerDay);
        }
    });
}





// 导出数据库实例和初始化函数
module.exports = {
    db,
    db2,
    initializeDatabase,
    addGame,
    getGameTimeData,
    getGameDetails,
    getGameTrendData,
    deleteGame,
    updateGame,
    getSetting,
    setSetting,
    getGameDailyTimeData,
};

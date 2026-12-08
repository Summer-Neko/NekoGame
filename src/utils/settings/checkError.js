const { ipcMain, shell } = require('electron');
const { changeSessions, notifySessionsChanged, updateTotal } = require('../../app/pagesIpc/sessionChanges');
const dayjs = require('dayjs');
const { activeSessionIds } = require('../../app/gameTracker');

const lastRunKey = 'sessionMaintenanceLastRun';
let pending;

function checkSessions(automatic = false) {
    if (pending) return pending;
    pending = changeSessions(async ({ run, get }) => {
        const now = dayjs().tz('Asia/Shanghai');
        const lastRun = Number((await get('SELECT value FROM settings WHERE key = ?', [lastRunKey]))?.value);
        if (automatic && lastRun && now.valueOf() < dayjs(lastRun).tz('Asia/Shanghai').add(2, 'month').valueOf()) {
            return null;
        }

        const stale = now.subtract(1, 'day').format('YYYY-MM-DD HH:mm:ss');
        const archiveBefore = now.subtract(1, 'year').format('YYYY-MM-DD');
        const active = activeSessionIds();
        const excludeActive = active.length ? ' AND id NOT IN (' + active.map(() => '?').join(',') + ')' : '';
        const invalid = await run(`DELETE FROM game_sessions WHERE start_time < ?
            AND (end_time IS NULL OR end_time <= start_time OR COALESCE(duration, 0) <= 0)${excludeActive}`, [stale, ...active]);
        const duplicates = await run(`DELETE FROM game_sessions
            WHERE start_time < ? AND id NOT IN (
                SELECT MIN(id) FROM game_sessions GROUP BY game_id, start_time, end_time, duration
            )${excludeActive}`, [stale, ...active]);

        // Keep one row per archived day and keep its logged duration, including gaps.
        await run(`CREATE TEMP TABLE archive_days AS
            SELECT MIN(id) AS keep_id, game_id, DATE(start_time) AS day,
                   MIN(start_time) AS first_start, MAX(end_time) AS last_end, SUM(duration) AS seconds
            FROM game_sessions WHERE start_time < ? AND duration > 0 AND end_time > start_time
            ${excludeActive} GROUP BY game_id, DATE(start_time) HAVING COUNT(*) > 1`, [archiveBefore, ...active]);
        const removed = await run(`DELETE FROM game_sessions
            WHERE start_time < ? AND duration > 0 AND end_time > start_time
              AND EXISTS (SELECT 1 FROM archive_days AS a
                WHERE a.game_id = game_sessions.game_id AND a.day = DATE(game_sessions.start_time)
                  AND a.keep_id <> game_sessions.id)${excludeActive}`, [archiveBefore, ...active]);
        await run(`UPDATE game_sessions AS s SET (start_time, end_time, duration) = (
            SELECT first_start, last_end, seconds FROM archive_days WHERE keep_id = s.id
        ) WHERE id IN (SELECT keep_id FROM archive_days)`);

        const changedTotals = await run(updateTotal + ` WHERE total_time IS NOT COALESCE((
            SELECT SUM(duration) FROM game_sessions WHERE game_id = games.id AND duration > 0 AND end_time >= start_time
        ), 0)`);

        const cached = await run(invalid || duplicates || removed || changedTotals
            ? 'DELETE FROM analysis_cache'
            : "DELETE FROM analysis_cache WHERE updated_at < datetime('now', '-1 month')");
        await run(`INSERT INTO settings (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [lastRunKey, String(now.valueOf())]);
        return [
            invalid && `清理了 ${invalid} 条异常记录`,
            duplicates && `清理了 ${duplicates} 条重复记录`,
            removed && `合并了一年前的游玩记录，减少 ${removed} 条`,
            changedTotals && `重算了 ${changedTotals} 个游戏的总时长`,
            cached && `更新了 ${cached} 条统计缓存`
        ].filter(Boolean).join('\n') || '没有需要整理的数据';
    }).then(result => {
        if (result !== null) notifySessionsChanged();
        return result;
    }).finally(() => { pending = undefined; });
    return pending;
}

ipcMain.handle('check-errors', () => checkSessions());

ipcMain.on('open-data-path', () => {
    const dataPath = process.env.NEKO_GAME_FOLDER_PATH;
    if (dataPath) shell.openPath(dataPath).then(error => {
        if (error) console.error('Failed to open data path:', error);
    });
});

module.exports = { checkSessions };

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezone);

const activityPeriods = [7, 30, 90, 180];

function buildActivity(rows, today, period) {
    const end = dayjs.utc(today);
    const dates = Array.from({ length: period }, (_, index) => end.subtract(period - 1 - index, 'day').format('YYYY-MM-DD'));
    const totals = new Map(dates.map(date => [date, 0]));
    const sessions = [];
    let previousSeconds = 0;
    for (const row of rows) {
        const seconds = Number(row.duration);
        if (!Number.isFinite(seconds) || seconds <= 0) continue;
        const date = row.start_time.slice(0, 10);
        if (totals.has(date)) {
            totals.set(date, totals.get(date) + seconds);
            sessions.push({ ...row, date });
        } else if (date < dates[0]) {
            previousSeconds += seconds;
        }
    }

    const values = [...totals.values()];
    let consecutive = 0;
    let longestStreak = 0;
    for (const seconds of values) {
        consecutive = seconds > 0 ? consecutive + 1 : 0;
        longestStreak = Math.max(longestStreak, consecutive);
    }
    const seconds = values.reduce((total, time) => total + time, 0);
    return {
        dates, values, sessions, seconds, previousSeconds, longestStreak,
        activeDays: values.filter(time => time > 0).length,
        longestSession: sessions.reduce((longest, row) => Math.max(longest, row.duration), 0)
    };
}

function resolveActivityRange(range, today) {
    if (activityPeriods.includes(range)) return { end: today, period: range };
    const { start, end } = range || {};
    const validDay = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
        && dayjs.utc(date).format('YYYY-MM-DD') === date;
    const period = dayjs.utc(end).diff(dayjs.utc(start), 'day') + 1;
    if (!validDay(start) || !validDay(end) || end > today || period < 1 || period > 3660) {
        throw new Error('请选择有效的时间范围（最长 3660 天）。');
    }
    return { end, period };
}

async function getGameActivity(db, gameId, range) {
    if (!Number.isSafeInteger(gameId) || gameId < 1) throw new Error('无效的游戏。');
    const today = dayjs().tz('Asia/Shanghai').format('YYYY-MM-DD');
    const { end, period } = resolveActivityRange(range, today);
    const current = dayjs.utc(end);
    const firstDay = current.subtract(period * 2 - 1, 'day').format('YYYY-MM-DD');
    const afterToday = current.add(1, 'day').format('YYYY-MM-DD');
    const rows = await new Promise((resolve, reject) => {
        db.all(`SELECT id, start_time, end_time, duration FROM game_sessions
               WHERE game_id = ? AND start_time >= ? AND start_time < ? AND duration > 0 AND end_time >= start_time
               ORDER BY start_time DESC, id DESC`, [gameId, firstDay, afterToday], (error, found) => {
            if (error) reject(error);
            else resolve(found);
        });
    });
    return buildActivity(rows, end, period);
}

module.exports = { getGameActivity, buildActivity, resolveActivityRange };

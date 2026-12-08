function mountLibraryActivity(root, game, signal, refreshSummary) {
    const byId = id => root.querySelector('#' + id);
    const select = byId('library-activity-range');
    const custom = root.querySelector('.library-custom-period');
    const start = byId('library-range-start');
    const end = byId('library-range-end');
    const apply = byId('library-range-apply');
    const today = NekoCharts.dates(1)[0];
    start.max = end.max = today;
    start.value = NekoCharts.dates(30)[0];
    end.value = today;
    let selectedRange = 180;
    const dateInput = byId('library-session-date');
    const status = root.querySelector('.library-activity-status');
    const list = root.querySelector('.library-session-rows');
    const more = byId('library-sessions-more');
    const sessionStatus = root.querySelector('.library-session-status');
    const metrics = root.querySelector('.library-stats');
    const preference = 'library-activity-period';
    let revision = 0;
    let activity;
    let shown;

    const saved = localStorage.getItem(preference);
    if ([...select.options].some(option => option.value === saved && saved !== 'custom')) select.value = saved;
    selectedRange = Number(select.value);
    mountSelects(root, signal);

    function duration(seconds) {
        if (!seconds) return '0 小时';
        return seconds < 3600 ? Math.max(1, Math.round(seconds / 60)) + ' 分钟' : (seconds / 3600).toFixed(1) + ' 小时';
    }

    function updateSessions(limit = 20) {
        if (!activity) return;
        shown = limit;
        const rows = dateInput.value ? activity.sessions.filter(row => row.date === dateInput.value) : activity.sessions;
        list.replaceChildren(...rows.slice(0, shown).map(row => {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'refresh-button play-log-delete';
            remove.textContent = '删除';
            remove.setAttribute('aria-label', '删除 ' + row.start_time + ' 的游玩记录');
            remove.onclick = async () => {
                remove.disabled = true;
                remove.setAttribute('aria-busy', 'true');
                try {
                    const result = await window.electronAPI.invoke('delete-game-session', game.id, row.id);
                    if (signal.aborted) return;
                    if (result === 'active') animationMessage(false, '这条记录仍在计时，请退出游戏后再删除。');
                    if (result === 'deleted' || result === 'missing') {
                        await Promise.all([load({ keepFilter: true }), refreshSummary()]);
                    }
                } catch (error) {
                    console.error(error);
                    if (!signal.aborted) animationMessage(false, '删除游玩记录失败。');
                } finally {
                    remove.disabled = false;
                    remove.removeAttribute('aria-busy');
                }
            };
            return createPlayLog({ ...row, game_name: game.name, icon: game.icon, poster_horizontal: game.poster_horizontal }, remove);
        }));
        sessionStatus.textContent = rows.length ? '共 ' + rows.length + ' 次' : '这段时间暂无游玩记录。';
        more.hidden = shown >= rows.length;
    }

    function render(data, keepFilter) {
        activity = data;
        const { dates, values, seconds, previousSeconds, activeDays, longestSession, longestStreak, sessions } = data;
        const delta = previousSeconds > 0 ? Math.round((seconds - previousSeconds) / previousSeconds * 100) : null;
        const totals = [
            ['区间时长', duration(seconds), delta == null ? '上一周期暂无记录' : '较上一周期 ' + (delta > 0 ? '+' : '') + delta + '%'],
            ['游玩天数', activeDays + ' 天'],
            ['游玩次数', sessions.length + ' 次'],
            ['出勤日平均', activeDays ? duration(seconds / activeDays) : '—'],
            ['最长单次', longestSession ? duration(longestSession) : '—'],
            ['最长连续游玩', longestStreak ? longestStreak + ' 天' : '—']
        ];
        metrics.replaceChildren(...totals.map(([label, value, note]) => {
            const block = document.createElement('div');
            block.className = 'library-stat';
            const name = document.createElement('span');
            name.textContent = label;
            const text = document.createElement('strong');
            text.textContent = value;
            block.append(name, text);
            if (note) {
                const details = document.createElement('small');
                details.textContent = note;
                block.append(details);
            }
            return block;
        }));

        dateInput.min = dates[0];
        dateInput.max = dates.at(-1);
        if (!keepFilter) dateInput.value = '';
        dateInput.disabled = !sessions.length;
        const hours = values.map(seconds => seconds / 3600);
        root.querySelector('.attendance-card h3').textContent = dates.length > 180 ? '出勤表（区间末 180 天）' : '出勤表';
        renderAttendance(byId('daily-time-chart'), dates.slice(-180), hours.slice(-180), day => {
            dateInput.value = day;
            updateSessions();
        });
        NekoCharts.line(byId('game-trend-chart'), dates, [{ name: '游玩时长', values: hours }],
            { average: true, zoom: dates.length > 45 });
        updateSessions(keepFilter ? shown : 20);
    }

    async function load({ keepFilter = false } = {}) {
        const current = ++revision;
        root.setAttribute('aria-busy', 'true');
        status.textContent = '正在读取游玩记录…';
        try {
            const data = await window.electronAPI.invoke('get-game-activity', game.id, selectedRange);
            if (signal.aborted || current !== revision) return;
            render(data, keepFilter);
            status.textContent = data.dates[0] + ' – ' + data.dates.at(-1);
        } catch (error) {
            if (signal.aborted || current !== revision) return;
            status.textContent = '游玩记录读取失败，请重试。';
            console.error(error);
        } finally {
            if (!signal.aborted && current === revision) root.removeAttribute('aria-busy');
        }
    }

    select.addEventListener('change', () => {
        custom.hidden = select.value !== 'custom';
        if (custom.hidden) {
            localStorage.setItem(preference, select.value);
            selectedRange = Number(select.value);
            load();
        }
    }, { signal });
    apply.addEventListener('click', () => {
        const days = (Date.parse(end.value) - Date.parse(start.value)) / 86400000 + 1;
        if (!Number.isFinite(days) || days < 1 || days > 3660 || end.value > today) {
            status.textContent = '请选择有效的时间范围（最长 3660 天）。';
            return;
        }
        selectedRange = { start: start.value, end: end.value };
        load();
    }, { signal });
    dateInput.addEventListener('change', () => updateSessions(), { signal });
    byId('library-date-reset').addEventListener('click', () => {
        dateInput.value = '';
        updateSessions();
    }, { signal });
    more.addEventListener('click', () => updateSessions(shown + 20), { signal });
    load();
}

const ArtProgress = (() => {
    const jobs = new Map();
    let button, panel, selected, timer, rows, tabs, line, bar, bytes;
    function size(n) {
        if (n < 1024) return n + ' B';
        return n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
    }
    function estimate({totalBytes, unknown, count}) {
        if (!count) return '无需下载';
        return (unknown ? '约 ' : '') + size(totalBytes) + (unknown ? ' + ' + unknown + ' 项待确认' : '');
    }
    function init() {
        button = document.getElementById('art-indicator');
        panel = document.getElementById('art-transfers');
        rows = panel.querySelector('.transfer-rows');
        tabs = panel.querySelector('nav');
        line = panel.querySelector('strong');
        bar = panel.querySelector('progress');
        bytes = panel.querySelector('small');
        button.onclick = () => {
            if (panel.matches(':popover-open')) return panel.hidePopover();
            panel.showPopover({source: button});
            panel.style.right = Math.max(12, innerWidth - button.getBoundingClientRect().right) + 'px';
            render();
        };
        panel.querySelector('button').onclick = () => panel.hidePopover();
        panel.addEventListener('toggle', () => {
            if (!panel.matches(':popover-open') && [...jobs.values()].every(job => job.done)) dismissLater();
        });
    }
    function dismissLater() {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!panel.matches(':popover-open')) button.hidden = true;
        }, 12000);
    }
    function render() {
        if (!panel.matches(':popover-open')) return;
        const job = jobs.get(selected);
        for (const [game, entry] of jobs) {
            let tab = tabs.querySelector('[data-game="' + game + '"]');
            if (!tab) {
                tab = document.createElement('button');
                tab.textContent = Companion.games[game];
                tab.dataset.game = game;
                tab.onclick = () => { selected = game; rows.scrollTop = 0; render(); };
                tabs.append(tab);
            }
            tab.setAttribute('aria-pressed', String(game === selected));
            tab.classList.toggle('pending', !entry.done);
        }
        line.textContent = job.phase + '  ·  ' + (job.completed - job.failed) + ' / ' + job.total + ' 项';
        bytes.textContent = size(job.loaded) + ' / ' + size(job.totalBytes) + (job.unknown ? '，另有新增资源' : '');
        bar.value = Math.min(1, fraction(job));
        const files = job.files || [];
        while (rows.children.length > files.length) rows.lastChild.remove();
        files.forEach(([name, state, amount], index) => {
            let row = rows.children[index];
            if (!row) {
                row = document.createElement('div');
                row.innerHTML = '<span></span><small></small><b></b>';
                rows.append(row);
            }
            const status = state === '等待中' && job.phase === '下载资源包' ? '随包下载' : state;
            if (row.dataset.status === status && row.firstChild.textContent === name && row.dataset.size === String(amount)) return;
            row.dataset.size = amount;
            row.dataset.status = status;
            row.firstChild.textContent = name;
            row.children[1].textContent = amount ? size(amount) : '—';
            row.lastChild.textContent = status;
        });
    }
    function fraction(job) {
        if (job.done) return 1;
        if (job.phase === '下载资源包') return .9 * job.loaded / job.totalBytes;
        if (job.phase === '校验并解压' || job.phase === '补齐新增素材') return .9 + .1 * job.completed / job.total;
        return job.completed / (job.total || 1);
    }
    function update(state) {
        if (!button) init();
        clearTimeout(timer);
        const {game} = state;
        if (!state.done && button.hidden && !panel.matches(':popover-open')) {
            jobs.clear();
            tabs.replaceChildren();
        }
        if (!selected || !jobs.has(selected) || (jobs.get(selected)?.done && state.phase === '检查资源')) selected = game;
        jobs.set(game, {...jobs.get(game), ...state});
        const active = [...jobs.values()].filter(job => !job.done);
        button.hidden = false;
        const primary = active[0];
        button.textContent = primary ? Companion.games[primary.game] + ' · ' + primary.phase + ' ' +
            Math.floor(fraction(primary) * 100) + '%' + (primary.totalBytes ? ' / ' + size(primary.totalBytes) : '')
            : [...jobs.values()].some(job => job.failed) ? '美术资源 · 部分未完成' : '美术资源 · 已完成';
        button.style.setProperty('--download', (primary ? fraction(primary) : 1) * 100 + '%');
        if (!primary) dismissLater();
        render();
    }
    function start(game) {
        update({game,phase:'检查资源',total:0,completed:0,failed:0,totalBytes:0,loaded:0,files:[],done:false});
    }
    return {update, start, estimate};
})();

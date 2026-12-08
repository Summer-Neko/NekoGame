function createPlayLog(log, action) {
    const item = document.createElement('div');
    item.className = 'list-item play-log';
    const poster = window.electronAPI.filePathToURL(log.poster_horizontal) || './assets/poster_horizontal.webp';
    item.style.backgroundImage = `url("${poster.replaceAll('"', '%22')}")`;

    const icon = document.createElement('img');
    icon.className = 'game-icon';
    icon.alt = '';
    icon.src = window.electronAPI.filePathToURL(log.icon) || './assets/icon.png';

    const details = document.createElement('div');
    details.className = 'game-info';
    const title = document.createElement('h4');
    title.textContent = log.game_name;

    const start = new Date(log.start_time);
    const end = new Date(log.end_time);
    const minutes = Math.floor(Number(log.duration || 0) / 60);
    const duration = (minutes >= 60 ? Math.floor(minutes / 60) + '小时' : '') + minutes % 60 + '分钟';
    details.append(title);
    for (const [label, value, className] of [
        ['日期', start.toLocaleDateString(), 'log-date'],
        ['开始时间', start.toLocaleTimeString(), 'log-date'],
        ['结束时间', log.end_time ? end.toLocaleTimeString() : '—', 'log-date'],
        ['时长', duration, 'total-time']
    ]) {
        const line = document.createElement('p');
        line.className = className;
        line.textContent = label + '：' + value;
        details.append(line);
    }

    item.append(icon, details);
    if (action) item.append(action);
    return item;
}

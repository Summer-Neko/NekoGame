function createPlayLog(log, action) {
    const item = document.createElement('article');
    item.className = 'list-item play-log';
    const poster = window.electronAPI.filePathToURL(log.poster_horizontal) || './assets/poster_horizontal.webp';
    item.style.backgroundImage = `linear-gradient(90deg, #1f1b25f2, #1f1b25a8), url("${poster.replaceAll('"', '%22')}")`;

    const icon = document.createElement('img');
    icon.className = 'game-icon';
    icon.alt = '';
    icon.src = window.electronAPI.filePathToURL(log.icon) || './assets/icon.png';

    const details = document.createElement('div');
    details.className = 'play-log-details';
    const title = document.createElement('strong');
    title.textContent = log.game_name;
    const period = document.createElement('time');
    period.dateTime = log.start_time.replace(' ', 'T');
    const start = log.start_time.slice(0, 16).replace('T', ' ');
    const end = log.end_time?.slice(0, 16).replace('T', ' ');
    const endLabel = end?.startsWith(start.slice(0, 10)) ? end.slice(11) : end;
    period.textContent = start + (endLabel ? ' – ' + endLabel : '');

    const duration = document.createElement('span');
    duration.className = 'play-log-duration';
    const minutes = Math.floor(Number(log.duration || 0) / 60);
    duration.textContent = minutes < 1 ? (log.duration || 0) + ' 秒'
        : (minutes >= 60 ? Math.floor(minutes / 60) + ' 小时 ' : '') + minutes % 60 + ' 分钟';
    details.append(title, period);
    item.append(icon, details, duration);
    if (action) item.append(action);
    return item;
}

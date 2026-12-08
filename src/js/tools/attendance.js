function renderAttendance(element, dates, values, onSelect) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthRow = document.createElement('div');
    monthRow.className = 'attendance-months';
    const grid = document.createElement('div');
    grid.className = 'attendance-grid';
    grid.tabIndex = 0;
    grid.setAttribute('aria-label', '出勤表，方向键查看日期，回车筛选当天记录');
    element.style.setProperty('--attendance-weeks', Math.ceil(dates.length / 7));

    const tooltip = document.createElement('output');
    tooltip.className = 'attendance-tooltip';
    tooltip.hidden = true;
    tooltip.setAttribute('aria-live', 'polite');

    const cells = dates.map((date, index) => {
        const month = Number(date.slice(5, 7));
        if (index === 0 || date.endsWith('-01')) {
            const label = document.createElement('span');
            label.textContent = months[month - 1];
            monthRow.append(label);
        }
        const hours = values[index] || 0;
        const cell = document.createElement('span');
        cell.className = 'attendance-cell';
        cell.dataset.level = hours <= 0 ? 0 : hours < 1 ? 1 : hours < 2 ? 2 : hours < 4 ? 3 : 4;
        cell.dataset.index = index;
        grid.append(cell);
        return cell;
    });
    let active = -1;

    function show(index) {
        if (index === active) return;
        cells[active]?.classList.remove('is-active');
        active = index;
        tooltip.hidden = index < 0;
        if (index < 0) return;
        const cell = cells[index];
        cell.classList.add('is-active');
        tooltip.textContent = dates[index] + ': ' + (values[index] || 0).toFixed(2) + ' h';
        tooltip.style.left = Math.min(cell.offsetLeft + 8, Math.max(0, element.clientWidth - tooltip.offsetWidth)) + 'px';
        tooltip.style.top = cell.offsetTop + cell.offsetHeight + 5 + 'px';
    }

    grid.addEventListener('pointerover', event => {
        if (event.target.matches('.attendance-cell')) show(Number(event.target.dataset.index));
    });
    grid.addEventListener('pointerleave', () => {
        if (document.activeElement !== grid) show(-1);
    });
    grid.addEventListener('click', event => {
        if (event.target.matches('.attendance-cell')) onSelect?.(dates[Number(event.target.dataset.index)]);
    });
    grid.addEventListener('focus', () => show(active < 0 ? cells.length - 1 : active));
    grid.addEventListener('blur', () => show(-1));
    grid.addEventListener('keydown', event => {
        if (event.key === 'Enter' && active >= 0) {
            event.preventDefault();
            onSelect?.(dates[active]);
            return;
        }
        const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        show(Math.min(cells.length - 1, Math.max(0, active + step)));
    });

    element.replaceChildren(monthRow, grid, tooltip);
}

// Store relative periods as presets, never as the dates they resolved to today.
function rangePreference(key, select, start, end, maxDays) {
    const validDate = value => {
        if (value === '') return !maxDays;
        if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
        const date = new Date(value);
        return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
    };
    function valid(from, to) {
        if (!validDate(from) || !validDate(to) || (from && to && from > to)) return false;
        return !maxDays || (to <= end.max && (Date.parse(to) - Date.parse(from)) / 86400000 < maxDays);
    }
    try {
        const raw = uiPreferences.getItem(key);
        // Previous versions stored a bare preset in the library.
        const saved = raw?.startsWith('{') ? JSON.parse(raw) : { preset: raw };
        if ([...select.options].some(option => option.value === saved.preset) &&
            (saved.preset !== 'custom' || (start && end && valid(saved.from, saved.to)))) {
            if (saved.preset === 'custom') {
                start.value = saved.from || '';
                end.value = saved.to || '';
            }
            select.value = saved.preset;
            select.dispatchEvent(new Event('input'));
        }
    } catch { /* A damaged preference should not block the page. */ }
    return () => {
        const value = { preset: select.value };
        if (select.value === 'custom') {
            if (!valid(start.value, end.value)) return;
            value.from = start.value;
            value.to = end.value;
        }
        try { uiPreferences.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
    };
}

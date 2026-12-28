function mountDropdown(trigger, panel, signal) {
    panel.setAttribute('popover', 'auto');
    panel.classList.add('dropdown-panel');
    trigger.setAttribute('aria-expanded', 'false');
    const items = () => [...panel.querySelectorAll('button:not(:disabled)')]
        .filter(button => !button.closest('[hidden]'));

    function position() {
        const rect = trigger.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom - 12;
        const above = rect.top - 12;
        const upward = below < 200 && above > below;
        const width = Math.min(Math.max(rect.width, panel.scrollWidth), window.innerWidth - 24);
        panel.style.minWidth = Math.min(rect.width, window.innerWidth - 24) + 'px';
        panel.style.maxHeight = Math.max(48, Math.min(panel.classList.contains('settings-menu') ? 510 : 320, upward ? above : below)) + 'px';
        panel.style.left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) + 'px';
        panel.style.top = upward ? 'auto' : rect.bottom + 6 + 'px';
        panel.style.bottom = upward ? window.innerHeight - rect.top + 6 + 'px' : 'auto';
    }

    function open(fromEnd = false) {
        if (trigger.disabled || panel.matches(':popover-open')) return;
        panel.showPopover({ source: trigger });
        position();
        trigger.setAttribute('aria-expanded', 'true');
        const buttons = items();
        const selected = buttons.find(button => button.getAttribute('aria-checked') === 'true');
        (fromEnd ? buttons.at(-1) : selected || buttons[0])?.focus({ preventScroll: true });
    }

    function close(restoreFocus = false) {
        if (panel.matches(':popover-open')) panel.hidePopover();
        trigger.setAttribute('aria-expanded', 'false');
        if (restoreFocus) trigger.focus({ preventScroll: true });
    }

    let pointerClosedPopover = false;
    // Popover 的 light-dismiss 会在 pointerdown 时先关掉列表；若不记录按下前的状态，
    // 随后的 click 会看到列表已经关闭而立刻重新打开，导致“再点按钮收不回去”。
    trigger.addEventListener('pointerdown', () => {
        pointerClosedPopover = panel.matches(':popover-open');
    });
    trigger.addEventListener('pointerup', () => {
        setTimeout(() => { pointerClosedPopover = false; }, 0);
    });
    trigger.addEventListener('pointercancel', () => { pointerClosedPopover = false; });
    trigger.addEventListener('click', () => {
        if (pointerClosedPopover) {
            pointerClosedPopover = false;
            return;
        }
        if (panel.matches(':popover-open')) close();
        else open();
    });
    trigger.addEventListener('keydown', event => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        open(event.key === 'ArrowUp');
    });
    panel.addEventListener('toggle', () => {
        trigger.setAttribute('aria-expanded', String(panel.matches(':popover-open')));
    });
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close(true);
            return;
        }
        if (event.key === 'Tab') {
            close(true);
            return;
        }
        const buttons = items();
        const index = buttons.indexOf(document.activeElement);
        const last = buttons.length - 1;
        const next = { ArrowDown: index === last ? 0 : index + 1, ArrowUp: index <= 0 ? last : index - 1, Home: 0, End: last }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        buttons[next]?.focus();
    });
    const move = event => {
        if (panel.matches(':popover-open') && (event.type === 'resize' || !panel.contains(event.target))) position();
    };
    window.addEventListener('resize', move, { signal });
    document.addEventListener('scroll', move, { signal, capture: true, passive: true });
    signal.addEventListener('abort', () => close(), { once: true });
    return { close };
}

function mountSelects(root, signal) {
    const enhance = select => {
        if (select.classList.contains('select-source') || select.multiple || select.size > 1) return;
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'dropdown-trigger';
        trigger.setAttribute('aria-haspopup', 'menu');
        const panel = document.createElement('div');
        panel.setAttribute('role', 'menu');
        const wrapper = document.createElement('span');
        wrapper.className = 'select-field';
        select.before(wrapper);
        wrapper.append(select, trigger, panel);
        select.classList.add('select-source');
        select.tabIndex = -1;
        const dropdown = mountDropdown(trigger, panel, signal);

        function synchronize() {
            const options = [...select.options];
            const selected = options[select.selectedIndex];
            trigger.disabled = select.disabled || !options.some(option => !option.disabled);
            trigger.textContent = selected?.label || '请选择';
            const label = select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim();
            if (label) {
                trigger.setAttribute('aria-label', label + ' · ' + trigger.textContent);
                panel.setAttribute('aria-label', label);
            }
            panel.replaceChildren(...options.filter(option => !option.hidden).map(option => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'dropdown-choice';
                button.setAttribute('role', 'menuitemradio');
                button.setAttribute('aria-checked', String(option.selected));
                button.disabled = option.disabled || Boolean(option.closest('optgroup')?.disabled);
                button.textContent = option.label;
                button.onclick = () => {
                    const changed = select.selectedIndex !== option.index;
                    select.selectedIndex = option.index;
                    dropdown.close(true);
                    if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
                };
                return button;
            }));
        }

        select.addEventListener('focus', () => trigger.focus(), { signal });
        select.addEventListener('change', synchronize, { signal });
        select.addEventListener('input', synchronize, { signal });
        const optionsObserver = new MutationObserver(synchronize);
        optionsObserver.observe(select, { subtree: true, childList: true, attributes: true, characterData: true });
        signal.addEventListener('abort', () => optionsObserver.disconnect(), { once: true });
        synchronize();
    };
    root.querySelectorAll('select').forEach(enhance);
}

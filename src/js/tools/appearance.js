const AppAppearance = (() => {
    const defaults = { color: '#d5bee7', opacity: 88 };
    let state = defaults;
    let pending = Promise.resolve();
    let revision = 0;
    let saving = 0;

    function apply(value) {
        const style = document.documentElement.style;
        style.setProperty('--surface-accent', value.color);
        style.setProperty('--surface-opacity', value.opacity / 100);
    }

    const ready = window.electronAPI.invoke('get-appearance').then(value => {
        if (!revision) {
            state = value;
            apply(value);
        }
    }).catch(error => console.error('加载外观设置失败:', error));

    window.electronAPI.onAppearanceUpdated(value => {
        state = value;
        if (!saving) apply(value);
    });

    function mount(root, signal) {
        const swatches = [...root.querySelectorAll('[data-appearance-color]')];
        const custom = root.querySelector('#appearance-color');
        const opacity = root.querySelector('#appearance-opacity');
        const output = root.querySelector('#appearance-opacity-value');

        function reflect(value) {
            if (signal.aborted) return;
            swatches.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.appearanceColor === value.color)));
            custom.value = value.color;
            opacity.value = value.opacity;
            output.textContent = value.opacity + '%';
        }
        function save(value) {
            const request = ++revision;
            saving++;
            apply(value);
            reflect(value);
            pending = pending.then(() => window.electronAPI.invoke('set-appearance', value))
                .then(result => { state = result; })
                .catch(error => {
                    if (request === revision && !signal.aborted) animationMessage(false, '保存外观设置失败：' + error.message);
                }).finally(() => {
                    saving--;
                    if (request === revision) {
                        apply(state);
                        reflect(state);
                    }
                });
        }

        const read = () => ({ color: custom.value, opacity: Number(opacity.value) });
        swatches.forEach(button => button.onclick = () => save({ ...read(), color: button.dataset.appearanceColor }));
        custom.addEventListener('input', () => {
            swatches.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.appearanceColor === custom.value)));
            apply(read());
        });
        opacity.addEventListener('input', () => {
            output.textContent = opacity.value + '%';
            apply(read());
        });
        for (const input of [custom, opacity]) input.addEventListener('change', () => save(read()));
        root.querySelector('#appearance-reset').onclick = () => save(defaults);
        reflect(state);
        const initialRevision = revision;
        ready.then(() => { if (initialRevision === revision) reflect(state); });
    }

    return { mount };
})();

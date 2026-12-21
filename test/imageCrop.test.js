const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('manual game artwork cropping uses the target aspect and stays inside the image', () => {
    const context = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/js/library.js'), 'utf8'), context);
    const crop = context.window.NekoGameImageCrop;
    let box = crop.fit(1200, 900, 'icon');
    assert.deepEqual({ ...box }, { x: 150, y: 0, w: 900, h: 900 });
    box = crop.fit(1200, 900, 'poster_vertical');
    assert.equal(box.w / box.h, 2 / 3);
    assert.equal(box.h, 900);
    box = crop.fit(900, 1600, 'poster_horizontal');
    assert.equal(box.w, 900);
    assert.equal(box.w / box.h, 16 / 9);
    assert.ok(box.y > 0);

    box = crop.move({ x: 100, y: 50, w: 300, h: 300 }, 50, -100, 800, 600);
    assert.deepEqual({ ...box }, { x: 150, y: 0, w: 300, h: 300 });
    box = crop.move(box, 1000, 1000, 800, 600);
    assert.deepEqual({ ...box }, { x: 500, y: 300, w: 300, h: 300 });

    box = crop.resize({ x: 100, y: 100, w: 400, h: 400 }, 'se', 100, 0, 800, 800, 'icon');
    assert.deepEqual({ ...box }, { x: 100, y: 100, w: 500, h: 500 });
    box = crop.resize(box, 'se', 1000, 0, 800, 800, 'icon');
    assert.deepEqual({ ...box }, { x: 100, y: 100, w: 700, h: 700 });
    box = crop.resize({ x: 200, y: 200, w: 400, h: 400 }, 'nw', -200, 0, 800, 800, 'icon');
    assert.deepEqual({ ...box }, { x: 0, y: 0, w: 600, h: 600 });
    box = crop.resize({ x: 100, y: 100, w: 300, h: 450 }, 'se', 60, 0, 1200, 900, 'poster_vertical');
    assert.equal(box.w / box.h, 2 / 3);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 1200 && box.y + box.h <= 900);
    box = crop.resize(box, 'nw', 5000, 5000, 1200, 900, 'poster_vertical', 20);
    assert.ok(box.w >= 20);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= 1200 && box.y + box.h <= 900);
});

test('saved artwork crop metadata is validated and applied as a non-destructive view box', () => {
    const context = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/js/tools/artworkCrop.js'), 'utf8'), context);
    const crop = context.window.NekoArtworkCrop;
    const raw = JSON.stringify({ icon: { x: .1, y: .2, w: .5, h: .5 } });
    assert.deepEqual({ ...crop.get(raw, 'icon') }, { x: .1, y: .2, w: .5, h: .5 });
    assert.equal(crop.get(raw, 'poster_horizontal'), null);
    assert.equal(crop.viewBox({ x: .1, y: .2, w: .5, h: .5 }), 'inset(20.0000% 40.0000% 30.0000% 10.0000%)');
    assert.deepEqual({ ...crop.normalize({ x: -.5, y: 0, w: 1, h: 2 }) }, { x: 0, y: 0, w: 1, h: 1 });
    assert.equal(crop.normalize({ x: 0, y: 0, w: 0, h: 1 }), null);
    assert.deepEqual({ ...crop.parse('{bad') }, {});
    const element = { style: {} };
    crop.apply(element, raw, 'icon');
    assert.equal(element.style.objectViewBox, 'inset(20.0000% 40.0000% 30.0000% 10.0000%)');
    crop.apply(element, raw, 'poster_vertical');
    assert.equal(element.style.objectViewBox, '');
    crop.background(element, { x: .1, y: .2, w: .5, h: .5 });
    assert.equal(element.style.backgroundSize, '200% auto');
    assert.equal(element.style.backgroundPosition, '20.0000% 40.0000%');
});

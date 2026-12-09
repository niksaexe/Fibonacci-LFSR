'use strict';
// Optional development dependency: jsdom 26.1.0. This is DOM integration,
// not a rendered-browser or accessibility audit. See docs/validation.md.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { JSDOM, VirtualConsole } = require(process.env.LFSR_JSDOM || 'jsdom');
const root = path.resolve(__dirname, '..');
function lab(reduced = false) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), { url: pathToFileURL(path.join(root, 'index.html')).href, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const w = dom.window, d = w.document;
  let now = 0, sequence = 0;
  const pending = new Map(), callbacks = [];
  w.setTimeout = (callback, delay = 0) => { const id = ++sequence; pending.set(id, { callback, at: now + delay }); callbacks.push(callback); return id; };
  w.clearTimeout = id => pending.delete(id);
  w.matchMedia = () => ({ matches: reduced, addEventListener() {} });
  const downloads = [];
  w.Blob = class { constructor(parts) { this.parts = parts; } };
  w.URL.createObjectURL = blob => { downloads.push(blob.parts.join('')); return 'blob:local-test'; };
  w.URL.revokeObjectURL = () => {};
  d.addEventListener('click', event => { if (event.target.download) event.preventDefault(); });
  for (const script of d.querySelectorAll('script[src]')) {
    assert.ok(script.defer);
    assert.ok(!/^(https?:)?\/\//.test(script.getAttribute('src')));
    w.eval(fs.readFileSync(path.join(root, script.getAttribute('src')), 'utf8'));
  }
  const $ = id => d.getElementById(id);
  function tick(ms) {
    const end = now + ms;
    let iterations = 0;
    while (true) {
      const next = [...pending].filter(([, item]) => item.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      assert.ok(++iterations < 5000, 'Scheduler не трябва да зацикля');
      pending.delete(next[0]); now = next[1].at; next[1].callback();
    }
    now = end;
  }
  const click = id => $(id).click();
  const input = (id, value, type = 'input') => { $(id).value = value; $(id).dispatchEvent(new w.Event(type, { bubbles: true })); };
  const preset = id => input('preset', id, 'change');
  const count = () => Number($('step-count').textContent);
  return { dom, w, d, $, tick, click, input, preset, count, pending, callbacks, downloads, errors };
}
test('Начален HTML, осем клетки, празна история, прогноза и първи преход', () => {
  const l = lab();
  assert.equal(l.count(), 0); assert.equal(l.$('current-state').textContent, '00000001');
  assert.equal(l.d.querySelectorAll('.bit-cell').length, 8);
  assert.equal(l.d.querySelectorAll('#tap-lines circle').length, 4);
  assert.match(l.$('xor-expression').textContent, /b6 ⊕ b5 ⊕ b4 ⊕ b0/);
  assert.equal(l.$('cycle-length').textContent, '—');
  l.click('step'); l.tick(180);
  assert.equal(l.count(), 1); assert.equal(l.$('current-state').textContent, '10000000');
  assert.equal(l.$('output-bits').textContent, '1');
  assert.deepEqual([...l.$('history-body').rows[0].cells].map(cell => cell.textContent), ['1', '00000001', '1', '1', '10000000']);
  assert.deepEqual(l.errors, []); l.dom.window.close();
});
test('Draft, отказ, невалиден seed и прилагане без загуба на валидни данни', () => {
  const l = lab(); l.click('step'); l.tick(180);
  l.input('seed', '0000000x');
  for (const id of ['step', 'play', 'explain', 'analyze']) assert.equal(l.$(id).disabled, true);
  l.click('apply'); assert.match(l.$('seed-error').textContent, /точно 8/);
  assert.equal(l.count(), 1); assert.equal(l.$('current-state').textContent, '10000000');
  assert.equal(l.d.activeElement.id, 'seed'); assert.equal(l.$('seed').getAttribute('aria-invalid'), 'true');
  l.click('discard'); assert.equal(l.$('seed').value, '00000001'); assert.equal(l.$('step').disabled, false);
  l.input('seed', ' 00000000 '); l.click('apply');
  assert.equal(l.count(), 0); assert.equal(l.$('current-state').textContent, '00000000');
  assert.equal(l.$('seed-error').textContent, ''); l.dom.window.close();
});
test('Полином и seed се анализират отделно; анализът не променя симулацията', () => {
  const l = lab(); l.preset('zero'); l.click('analyze');
  assert.equal(l.$('cycle-length').textContent, '1');
  assert.match(l.$('polynomial-verdict').textContent, /да/); assert.equal(l.count(), 0);
  l.preset('maximum'); l.click('step'); l.tick(180); l.click('analyze');
  assert.equal(l.count(), 1); assert.equal(l.$('current-state').textContent, '10000000');
  assert.equal(l.$('cycle-length').textContent, '255');
  l.click('reset'); assert.equal(l.$('cycle-length').textContent, '255');
  l.preset('short'); assert.equal(l.$('cycle-length').textContent, '—'); l.dom.window.close();
});
test('Един scheduler, Пауза завършва най-много започналата стъпка', () => {
  const l = lab(); l.click('play'); l.click('play'); l.click('play');
  assert.equal(l.pending.size, 1); l.tick(0); assert.equal(l.pending.size, 1);
  assert.equal(l.$('configuration').disabled, true);
  l.click('pause'); l.tick(5000);
  assert.equal(l.count(), 1); assert.equal(l.pending.size, 0);
  assert.equal(l.$('configuration').disabled, false);
  l.click('play'); l.tick(0); l.input('speed', '4'); l.tick(180);
  assert.equal(l.pending.size, 1); l.tick(70); assert.equal(l.pending.size, 1);
  l.click('pause'); l.tick(1000); assert.equal(l.pending.size, 0); l.dom.window.close();
});
test('Reset по време на анимация обезсилва дори ръчно извикан стар callback', () => {
  const l = lab(); l.click('step'); const stale = l.callbacks.at(-1);
  l.click('reset'); stale(); l.tick(5000);
  assert.equal(l.count(), 0); assert.equal(l.$('current-state').textContent, '00000001');
  assert.equal(l.$('history-body').rows.length, 0); assert.equal(l.pending.size, 0);
  l.preset('short'); stale(); assert.equal(l.count(), 0); l.dom.window.close();
});
test('Live цикли: 8, 1 и преход към нула; последният преход е запазен', () => {
  for (const [preset, count, bits, notice] of [['short', 8, '10000000', 'μ = 0, λ = 8'], ['zero', 1, '0', 'μ = 0, λ = 1'], ['transient', 2, '10', 'μ = 1, λ = 1']]) {
    const l = lab(); l.preset(preset); l.input('speed', '4'); l.click('play'); l.tick(5000);
    assert.equal(l.count(), count); assert.equal(l.$('output-bits').textContent, bits);
    assert.match(l.$('cycle-notice').textContent, new RegExp(notice));
    assert.equal(l.$('mode').textContent, 'Открит цикъл');
    assert.equal(l.pending.size, 0); assert.equal(l.$('step').disabled, true);
    assert.equal(l.d.querySelectorAll('.repeat-row').length, 1);
    if (preset === 'transient') assert.equal(l.d.querySelectorAll('.transient-row').length, 1);
    l.dom.window.close();
  }
});
test('Обяснение: фази без частичен запис, отмяна и точно един commit', () => {
  const l = lab(); l.click('explain'); assert.equal(l.d.activeElement.id, 'continue');
  l.click('continue'); l.click('continue'); assert.equal(l.count(), 0);
  l.click('cancel-explanation'); assert.equal(l.count(), 0);
  l.click('explain'); l.click('continue'); l.click('continue'); l.click('continue');
  assert.equal(l.count(), 1); assert.equal(l.$('current-state').textContent, '10000000');
  assert.equal(l.$('xor-expression').textContent, 'b6 ⊕ b5 ⊕ b4 ⊕ b0 = 0 ⊕ 0 ⊕ 0 ⊕ 0 = 0');
  assert.equal(l.$('continue').textContent, 'Готово'); l.click('continue'); l.click('continue');
  assert.equal(l.count(), 1); assert.equal(l.$('mode').textContent, 'На пауза');
  l.preset('zero'); l.click('explain'); for (let i = 0; i < 4; i++) l.click('continue');
  assert.equal(l.count(), 1); assert.equal(l.$('mode').textContent, 'Открит цикъл'); l.dom.window.close();
});
test('Реални настройки променят taps, XOR и всички SVG разклонения', () => {
  const l = lab(); l.preset('transient');
  assert.equal(l.d.querySelectorAll('#tap-lines circle').length, 0);
  assert.match(l.$('xor-expression').textContent, /Няма избрани позиции/);
  l.$('a7').checked = true; l.$('a7').dispatchEvent(new l.w.Event('change'));
  assert.equal(l.d.querySelectorAll('#tap-lines circle').length, 0);
  l.click('apply'); assert.equal(l.d.querySelectorAll('#tap-lines circle').length, 1);
  assert.match(l.$('xor-expression').textContent, /^b7 =/);
  assert.equal(l.$('diagram-summary').textContent.includes('b7'), true); l.dom.window.close();
});
test('Максимален live цикъл: 255 реда и бита, reduced motion и CSV', () => {
  const l = lab(true); l.input('speed', '4'); l.click('play'); l.tick(64000);
  assert.equal(l.count(), 255); assert.equal(l.$('history-body').rows.length, 255);
  assert.equal(l.$('output-bits').textContent.length, 255); assert.equal(l.$('current-state').textContent, '00000001');
  assert.equal(l.pending.size, 0); l.click('export');
  assert.match(l.downloads[0], /"0x171","x⁸ \+ x⁶ \+ x⁵ \+ x⁴ \+ 1","00000001","1","00000001","1","1","10000000"/);
  assert.equal(l.downloads[0].split('\r\n').length, 256);
  assert.deepEqual(l.errors, []); l.dom.window.close();
});
test('Скриването на таба спира автоматичното изпълнение без наваксване', () => {
  const l = lab(); l.click('play'); l.tick(180);
  Object.defineProperty(l.d, 'hidden', { value: true }); l.d.dispatchEvent(new l.w.Event('visibilitychange'));
  l.tick(100000); assert.equal(l.count(), 1); assert.equal(l.pending.size, 0); l.dom.window.close();
});

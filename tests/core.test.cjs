'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../js/core.js');
const presets = require('../js/presets.js');

test('Дванадесет точни прехода и output в правилен ред', () => {
  const after = [128, 64, 160, 208, 104, 52, 26, 141, 198, 227, 241, 120];
  const feedback = [1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 0];
  let state = 1, output = '';
  after.forEach((expected, i) => {
    const transition = core.step(state, 0x171);
    assert.equal(transition.before, state);
    assert.equal(transition.after, expected);
    assert.equal(transition.feedbackBit, feedback[i]);
    assert.deepEqual(transition.taps, [6, 5, 4, 0]);
    output += transition.outputBit;
    state = transition.after;
  });
  assert.equal(output, '100000001011');
});
test('Готови примери; нулев seed и оценка на полинома са отделни', () => {
  const expected = [[0, 255, true], [0, 8, false], [0, 1, true], [1, 1, false]];
  presets.forEach((p, i) => {
    const a = core.analyzeCycle(p.initialState, p.polynomialMask);
    assert.deepEqual([a.transientLength, a.cycleLength, core.evaluatePolynomial(p.polynomialMask).isMaximum], expected[i]);
  });
  assert.equal(core.analyzeCycle(255, 0x101).cycleLength, 1);
  assert.deepEqual(core.analyzeCycle(1, 0x101).path, [1, 128, 64, 32, 16, 8, 4, 2]);
  assert.equal(core.analyzeCycle(128, 0x100).transientLength, 8);
});
test('Всички 255 ненулеви seed-а имат mu=0, lambda=255 за 0x171', () => {
  for (let seed = 1; seed <= 255; seed++) {
    const a = core.analyzeCycle(seed, 0x171);
    assert.equal(a.transientLength, 0);
    assert.equal(a.cycleLength, 255);
    assert.equal(a.repeatedState, seed);
    assert.equal(a.path.includes(0), false);
    assert.equal(new Set(a.path).size, 255);
  }
});
test('Изчерпване на всички 256 полинома намира точно 16 максимални', () => {
  const maximum = [];
  for (let mask = 0x100; mask <= 0x1ff; mask++) if (core.evaluatePolynomial(mask).isMaximum) maximum.push(mask);
  assert.equal(maximum.length, 16);
  assert.ok(maximum.includes(0x171));
});
test('Строга валидация и форматиране', () => {
  for (const seed of ['', '1', '000000001', '0000000x', '0000 001', NaN, null, 1]) assert.equal(core.validateSeed(seed).valid, false);
  assert.deepEqual(core.validateSeed(' 00000000 '), { valid: true, value: 0, error: '' });
  for (const mask of [NaN, Infinity, -1, 255, 512, 256.5, '257', null]) {
    assert.equal(core.validatePolynomial(mask), false);
    assert.throws(() => core.step(1, mask), RangeError);
    assert.throws(() => core.analyzeCycle(1, mask), RangeError);
  }
  for (const state of [NaN, Infinity, -1, 256, 1.5, '1', null]) {
    assert.throws(() => core.step(state, 0x171), RangeError);
    assert.throws(() => core.formatState(state), RangeError);
    assert.throws(() => core.analyzeCycle(state, 0x171), RangeError);
  }
  assert.equal(core.formatState(1), '00000001');
  assert.equal(core.formatPolynomial(0x171), 'x⁸ + x⁶ + x⁵ + x⁴ + 1');
  assert.equal(core.formatPolynomial(0x100), 'x⁸');
});
test('65 536 прехода срещу независима реализация с масив от битове', () => {
  for (let mask = 0x100; mask <= 0x1ff; mask++) {
    for (let state = 0; state <= 255; state++) {
      const bits = state.toString(2).padStart(8, '0').split('').map(Number);
      const coefficients = (mask - 256).toString(2).padStart(8, '0').split('').map(Number);
      const feedback = bits.reduce((sum, bit, index) => (sum + bit * coefficients[index]) % 2, 0);
      const expected = Number.parseInt([feedback, ...bits.slice(0, 7)].join(''), 2);
      const actual = core.step(state, mask);
      assert.equal(actual.after, expected);
      assert.equal(actual.feedbackBit, feedback);
      assert.equal(actual.outputBit, bits[7]);
      assert.ok(actual.after >= 0 && actual.after <= 255);
      assert.ok([0, 1].includes(actual.outputBit) && [0, 1].includes(actual.feedbackBit));
    }
  }
});
test('Всички 65 536 анализа завършват до 256 прехода с валиден цикъл', () => {
  for (let mask = 0x100; mask <= 0x1ff; mask++) for (let seed = 0; seed <= 255; seed++) {
    const a = core.analyzeCycle(seed, mask);
    assert.ok(a.uniqueStates <= 256 && a.cycleLength >= 1);
    assert.equal(a.transientLength + a.cycleLength, a.uniqueStates);
    assert.equal(a.path[a.transientLength], a.repeatedState);
    assert.equal(core.step(a.path.at(-1), mask).after, a.repeatedState);
  }
});

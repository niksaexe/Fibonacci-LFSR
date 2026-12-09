(function (root) {
  'use strict';
  function validateSeed(text) {
    if (typeof text !== 'string' || !/^[01]{8}$/.test(text.trim())) {
      return { valid: false, error: 'Въведете точно 8 бита — само 0 и 1.' };
    }
    return { valid: true, value: Number.parseInt(text.trim(), 2), error: '' };
  }
  function validatePolynomial(mask) {
    return Number.isInteger(mask) && mask >= 0x100 && mask <= 0x1ff;
  }
  function assertPolynomial(mask) {
    if (!validatePolynomial(mask)) throw new RangeError('Полиномът трябва да е цяло число от 0x100 до 0x1FF.');
  }
  function assertState(state) {
    if (!Number.isInteger(state) || state < 0 || state > 255) throw new RangeError('Състоянието трябва да е цяло число от 0 до 255.');
  }
  function formatState(state) {
    assertState(state);
    return state.toString(2).padStart(8, '0');
  }
  function getTapIndices(mask) {
    assertPolynomial(mask);
    const taps = [];
    for (let i = 7; i >= 0; i--) if ((mask >> i) & 1) taps.push(i);
    return taps;
  }
  function formatPolynomial(mask) {
    const superscripts = ['', '', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸'];
    return [8, ...getTapIndices(mask)].map(i => i === 0 ? '1' : i === 1 ? 'x' : 'x' + superscripts[i]).join(' + ');
  }
  function step(state, polynomialMask) {
    assertState(state);
    const taps = getTapIndices(polynomialMask);
    const tapValues = taps.map(i => (state >> i) & 1);
    let feedbackBit = 0;
    for (const bit of tapValues) feedbackBit ^= bit;
    return { before: state, after: (state >> 1) | (feedbackBit << 7), feedbackBit, outputBit: state & 1, taps, tapValues };
  }
  function analyzeCycle(initialState, polynomialMask) {
    assertState(initialState);
    assertPolynomial(polynomialMask);
    const seen = new Map();
    const path = [];
    let state = initialState;
    while (!seen.has(state)) {
      seen.set(state, path.length);
      path.push(state);
      state = step(state, polynomialMask).after;
    }
    const transientLength = seen.get(state);
    return { initialState, polynomialMask, transientLength, cycleLength: path.length - transientLength, uniqueStates: path.length, repeatedState: state, path };
  }
  function evaluatePolynomial(polynomialMask) {
    const reference = analyzeCycle(1, polynomialMask);
    return { polynomialMask, isMaximum: reference.transientLength === 0 && reference.cycleLength === 255, reference };
  }
  const api = Object.freeze({ validateSeed, validatePolynomial, formatState, formatPolynomial, getTapIndices, step, analyzeCycle, evaluatePolynomial });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LfsrCore = api;
})(typeof window !== 'undefined' ? window : globalThis);

(function (root) {
  'use strict';
  const presets = Object.freeze([
    Object.freeze({ id: 'maximum', name: 'Максимален период', polynomialMask: 0x171, initialState: 1 }),
    Object.freeze({ id: 'short', name: 'Кратък цикъл', polynomialMask: 0x101, initialState: 1 }),
    Object.freeze({ id: 'zero', name: 'Нулево състояние', polynomialMask: 0x171, initialState: 0 }),
    Object.freeze({ id: 'transient', name: 'Преход към нула', polynomialMask: 0x100, initialState: 1 })
  ]);
  if (typeof module !== 'undefined' && module.exports) module.exports = presets;
  else root.LfsrPresets = presets;
})(typeof window !== 'undefined' ? window : globalThis);

(function () {
  'use strict';
  const C = window.LfsrCore;
  const $ = id => document.getElementById(id);
  const svgNS = 'http://www.w3.org/2000/svg';
  const model = { config: { polynomialMask: 0x171, initialState: 1 }, state: 1, history: [], visited: new Map([[1, 0]]), mode: 'ready', busy: false, revision: 0, timer: null, animation: null, guide: null, analysis: null, liveCycle: null };
  const modes = { ready: 'Готов', running: 'Изпълнява се', paused: 'На пауза', explaining: 'Обяснение', cycleFound: 'Открит цикъл' };
  const phases = [
    ['Избираме позициите', t => t.taps.length ? 'Използваме старите стойности на ' + t.taps.map((i, j) => 'b' + i + ' = ' + t.tapValues[j]).join(', ') + '.' : 'Няма избрани позиции. XOR на празното множество е 0.'],
    ['Изчисляваме XOR', t => expression(t) + '. Това е един общ feedback бит, който ще влезе в b7.'],
    ['Отделяме изходния бит', t => 'Изходът е старият b0 = ' + t.outputBit + '. Запазваме го преди изместването; той може да е различен от feedback.'],
    ['Изместваме и записваме', t => C.formatState(t.before) + ' → ' + C.formatState(t.after) + '. Извършен е точно един преход и е записан един изходен бит.']
  ];
  function announce(message) { $('announcement').textContent = message; }
  function svgElement(name, attributes) {
    const element = document.createElementNS(svgNS, name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
  }
  function expression(t) {
    return t.taps.length ? t.taps.map(i => 'b' + i).join(' ⊕ ') + ' = ' + t.tapValues.join(' ⊕ ') + ' = ' + t.feedbackBit : 'Няма избрани позиции: feedback = 0';
  }
  function draftMask() {
    return 0x100 | [...document.querySelectorAll('.coefficient input')].reduce((mask, input) => mask | (input.checked ? 1 << Number(input.value) : 0), 0);
  }
  function isDirty() {
    return draftMask() !== model.config.polynomialMask || $('seed').value.trim() !== C.formatState(model.config.initialState);
  }
  function updateDraft() {
    $('draft-polynomial').textContent = C.formatPolynomial(draftMask());
    const dirty = isDirty();
    $('draft-status').textContent = dirty ? 'Има неприложени промени.' : 'Настройките са приложени.';
    $('draft-status').classList.toggle('dirty', dirty);
    renderControls();
  }
  function fillDraft() {
    document.querySelectorAll('.coefficient input').forEach(input => { input.checked = Boolean((model.config.polynomialMask >> Number(input.value)) & 1); });
    $('seed').value = C.formatState(model.config.initialState);
    $('seed-error').textContent = '';
    $('seed').removeAttribute('aria-invalid');
    $('preset').value = window.LfsrPresets.find(p => p.polynomialMask === model.config.polynomialMask && p.initialState === model.config.initialState)?.id || 'custom';
    updateDraft();
  }
  function stopCallbacks() {
    model.revision++;
    clearTimeout(model.timer);
    clearTimeout(model.animation);
    model.timer = null;
    model.animation = null;
    model.busy = false;
    $('diagram').classList.remove('animating');
    document.querySelectorAll('.ghost').forEach(element => element.remove());
  }
  function resetExecution(clearAnalysis = false) {
    stopCallbacks();
    model.mode = 'ready';
    model.state = model.config.initialState;
    model.history = [];
    model.visited = new Map([[model.state, 0]]);
    model.liveCycle = null;
    model.guide = null;
    if (clearAnalysis) model.analysis = null;
    render();
  }
  function applyConfiguration(polynomialMask, initialState) {
    model.config = { polynomialMask, initialState };
    resetExecution(true);
    fillDraft();
    render();
  }
  function renderControls() {
    const locked = model.mode === 'running' || model.mode === 'explaining' || model.busy;
    const blocked = isDirty() || model.liveCycle || locked;
    $('configuration').disabled = Boolean(locked);
    $('play').disabled = Boolean(blocked);
    $('step').disabled = Boolean(blocked);
    $('explain').disabled = Boolean(blocked);
    $('analyze').disabled = Boolean(isDirty() || locked);
    $('pause').disabled = model.mode !== 'running';
    $('apply').disabled = !isDirty();
    $('discard').disabled = !isDirty();
    $('speed').disabled = model.mode === 'explaining';
    $('export').disabled = model.history.length === 0;
    $('mode').textContent = modes[model.mode];
    $('guided').hidden = !model.guide;
  }
  function renderDiagram(transition) {
    const register = $('register');
    register.replaceChildren();
    for (let i = 7; i >= 0; i--) {
      const cell = document.createElement('div');
      cell.className = 'bit-cell' + (transition.taps.includes(i) ? ' tap' : '');
      cell.dataset.bit = i;
      const label = document.createElement('span'); label.className = 'bit-label'; label.textContent = 'b' + i;
      const value = document.createElement('span'); value.className = 'bit-value'; value.textContent = (model.state >> i) & 1;
      cell.append(label, value); register.append(cell);
    }
    $('tap-lines').replaceChildren();
    if (transition.taps.length) {
      const centers = transition.taps.map(i => 128 + (7 - i) * 72);
      $('tap-lines').append(svgElement('path', { d: 'M66 70 H' + Math.max(...centers) }));
      centers.forEach(x => {
        $('tap-lines').append(svgElement('path', { d: 'M' + x + ' 120 V70' }), svgElement('circle', { cx: x, cy: 70, r: 3, fill: 'currentColor' }));
      });
    }
    $('diagram-feedback').textContent = transition.feedbackBit;
    $('diagram-output').textContent = transition.outputBit;
    $('diagram-summary').textContent = 'Текущо състояние ' + C.formatState(model.state) + '. ' + expression(transition) + '. Изходът на следващата стъпка е старият b0: ' + transition.outputBit + '. Изместване надясно, feedback влиза в b7.';
    $('diagram').className = 'diagram' + (model.guide ? ' phase-' + (model.guide.phase + 1) : '');
  }
  function renderAnalysis() {
    const a = model.analysis;
    $('analysis-config').textContent = a ? 'Seed ' + C.formatState(a.seed.initialState) + ' · 0x' + a.seed.polynomialMask.toString(16).toUpperCase() : 'Не е проверен';
    $('cycle-length').textContent = a ? a.seed.cycleLength : '—';
    $('transient-length').textContent = a ? a.seed.transientLength : '—';
    $('unique-states').textContent = a ? a.seed.uniqueStates : '—';
    $('repeated-state').textContent = a ? C.formatState(a.seed.repeatedState) : '—';
    $('polynomial-verdict').textContent = !a ? 'Не е проверен' : a.polynomial.isMaximum ? 'Максимален период: да' : 'Максимален период: не';
    $('polynomial-note').textContent = !a ? 'Максимум: 255 при ненулево начално състояние. Референтен seed: 00000001.' : a.polynomial.isMaximum ? '255 за всеки ненулев seed. Нулевият seed остава с период 1.' : 'Референтен seed 00000001: μ = ' + a.polynomial.reference.transientLength + ', λ = ' + a.polynomial.reference.cycleLength + '. Не достига 255.';
  }
  function renderHistory() {
    $('history-body').replaceChildren();
    model.history.forEach((t, index) => {
      const row = document.createElement('tr');
      if (model.liveCycle && index < model.liveCycle.transientLength) row.classList.add('transient-row');
      if (model.liveCycle && index === model.liveCycle.transientLength) row.classList.add('cycle-entry');
      if (model.liveCycle && index === model.history.length - 1) row.classList.add('repeat-row');
      [index + 1, C.formatState(t.before), t.feedbackBit, t.outputBit, C.formatState(t.after)].forEach(value => { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); });
      $('history-body').append(row);
    });
    $('history-count').textContent = model.history.length;
    $('history-empty').hidden = model.history.length > 0;
    $('initial-state').textContent = 'S₀ = ' + C.formatState(model.config.initialState);
    $('history-cycle').textContent = model.liveCycle ? 'Преходен участък: ' + (model.liveCycle.transientLength === 0 ? 'няма.' : 'редове 1…' + model.liveCycle.transientLength + '.') + ' Цикълът започва в S' + model.liveCycle.transientLength + ' = ' + C.formatState(model.state) + ' (маркирано в „Преди“). Последният ред се връща към него.' : '';
  }
  function render() {
    const next = model.guide && model.guide.phase < 3 ? model.guide.transition : C.step(model.state, model.config.polynomialMask);
    $('applied-polynomial').textContent = C.formatPolynomial(model.config.polynomialMask);
    $('applied-mask').textContent = '0x' + model.config.polynomialMask.toString(16).toUpperCase() + ' · seed ' + C.formatState(model.config.initialState);
    $('current-state').textContent = C.formatState(model.state);
    $('step-count').textContent = model.history.length;
    $('calculation-label').textContent = model.liveCycle ? 'В ТЕКУЩОТО СЪСТОЯНИЕ · ИЗПЪЛНЕНИЕТО Е СПРЯНО' : 'СЛЕДВАЩА СТЪПКА';
    $('xor-expression').textContent = expression(next);
    $('transition-preview').textContent = 'Обратна връзка → b7: ' + next.feedbackBit + ' · Изход от стария b0: ' + next.outputBit;
    const output = model.history.map(t => t.outputBit).join('');
    $('output-bits').textContent = output || 'Изходните битове ще се появят тук, от първия към последния.';
    $('output-bits').classList.toggle('empty', !output);
    $('output-count').textContent = output.length + ' ' + (output.length === 1 ? 'бит' : 'бита');
    const last = model.history.at(-1);
    $('last-transition').textContent = last ? 'Последна извършена стъпка ' + model.history.length + ': ' + C.formatState(last.before) + ' → ' + C.formatState(last.after) + ' · feedback ' + last.feedbackBit + ' · изход ' + last.outputBit : 'Няма извършена стъпка. S₀ = ' + C.formatState(model.config.initialState) + '.';
    $('cycle-notice').hidden = !model.liveCycle;
    $('cycle-notice').textContent = model.liveCycle ? 'Открит цикъл в live изпълнението: μ = ' + model.liveCycle.transientLength + ', λ = ' + model.liveCycle.cycleLength + '. Върнете в началото за ново изпълнение.' : '';
    renderDiagram(next); renderAnalysis(); renderHistory(); renderControls();
  }
  function commitTransition(transition) {
    model.state = transition.after;
    model.history.push(transition);
    if (model.visited.has(model.state)) {
      const transientLength = model.visited.get(model.state);
      model.liveCycle = { transientLength, cycleLength: model.history.length - transientLength };
      model.mode = 'cycleFound';
      clearTimeout(model.timer); model.timer = null;
      announce('Открит цикъл. Период ' + model.liveCycle.cycleLength + ', преходен участък ' + transientLength + '.');
    } else model.visited.set(model.state, model.history.length);
    render();
  }
  function schedule(delay) {
    clearTimeout(model.timer);
    const revision = model.revision;
    model.timer = setTimeout(() => {
      model.timer = null;
      if (revision !== model.revision || model.mode !== 'running') return;
      performStep();
    }, delay);
  }
  function performStep() {
    if (model.busy || model.liveCycle || isDirty() || model.mode === 'explaining') return;
    const transition = C.step(model.state, model.config.polynomialMask);
    const revision = model.revision;
    model.busy = true;
    if (model.mode !== 'running') model.mode = 'paused';
    renderControls();
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180;
    if (duration) {
      const cells = [...$('register').children];
      $('diagram').style.setProperty('--shift-distance', (cells[1].getBoundingClientRect().left - cells[0].getBoundingClientRect().left) + 'px');
      cells.forEach(cell => { const ghost = document.createElement('span'); ghost.className = 'ghost'; ghost.textContent = cell.querySelector('.bit-value').textContent; cell.append(ghost); });
      const entering = document.createElement('span'); entering.className = 'ghost feedback-ghost'; entering.textContent = transition.feedbackBit; cells[0].append(entering);
      void $('diagram').offsetWidth;
      $('diagram').classList.add('animating');
    }
    model.animation = setTimeout(() => {
      model.animation = null;
      if (revision !== model.revision) return;
      model.busy = false;
      commitTransition(transition);
      if (model.mode === 'running') schedule(Math.max(0, 1000 / Number($('speed').value) - duration));
    }, duration);
  }
  function beginExplanation() {
    if (isDirty() || model.busy || model.mode === 'running' || model.liveCycle) return;
    stopCallbacks();
    model.mode = 'explaining';
    model.guide = { phase: 0, transition: C.step(model.state, model.config.polynomialMask) };
    render(); renderGuide();
    $('continue').focus();
  }
  function renderGuide() {
    const guide = model.guide;
    $('guided-counter').textContent = 'ФАЗА ' + (guide.phase + 1) + ' / 4';
    $('guided-title').textContent = phases[guide.phase][0];
    $('guided-text').textContent = phases[guide.phase][1](guide.transition);
    $('continue').textContent = guide.phase === 3 ? 'Готово' : 'Продължи';
    $('cancel-explanation').hidden = guide.phase === 3;
    // The phase text describes the committed transition; the main diagram
    // and the next-step calculation already describe the new current state.
  }
  function finishExplanation() {
    model.guide = null;
    model.mode = model.liveCycle ? 'cycleFound' : 'paused';
    render(); $(model.liveCycle ? 'reset' : 'explain').focus();
  }
  function exportCsv() {
    const rows = [['polynomial_mask', 'polynomial', 'seed', 'step', 'before', 'feedback', 'output', 'after']];
    model.history.forEach((t, i) => rows.push(['0x' + model.config.polynomialMask.toString(16).toUpperCase(), C.formatPolynomial(model.config.polynomialMask), C.formatState(model.config.initialState), i + 1, C.formatState(t.before), t.feedbackBit, t.outputBit, C.formatState(t.after)]));
    const csv = '\uFEFF' + rows.map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'lfsr-history.csv'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  for (let i = 7; i >= 0; i--) {
    const label = document.createElement('label'); label.className = 'coefficient';
    const input = document.createElement('input'); input.type = 'checkbox'; input.value = i; input.id = 'a' + i; input.setAttribute('aria-label', 'Коефициент a' + i + ': ' + (i === 0 ? '1' : 'x^' + i) + ' избира b' + i);
    const text = document.createElement('span'); text.textContent = i === 0 ? '1' : i === 1 ? 'x' : 'x' + '⁰¹²³⁴⁵⁶⁷'[i];
    label.title = (i === 0 ? '1' : 'x^' + i) + ' → b' + i;
    label.append(input, text); $('coefficient-controls').append(label);
    input.addEventListener('change', updateDraft);
  }
  for (let i = 0; i < 7; i++) $('shift-lines').append(svgElement('path', { d: 'M' + (160 + i * 72) + ' 158 H' + (166 + i * 72), 'marker-end': 'url(#arrow)' }));
  $('seed').addEventListener('input', () => { $('seed-error').textContent = ''; $('seed').removeAttribute('aria-invalid'); updateDraft(); });
  $('apply').addEventListener('click', () => {
    const validation = C.validateSeed($('seed').value);
    if (!validation.valid) { $('seed-error').textContent = validation.error; $('seed').setAttribute('aria-invalid', 'true'); announce(validation.error); $('seed').focus(); return; }
    applyConfiguration(draftMask(), validation.value);
    announce('Приложена нова конфигурация. Изпълнението е в началото.');
  });
  $('discard').addEventListener('click', fillDraft);
  $('preset').addEventListener('change', () => { const p = window.LfsrPresets.find(preset => preset.id === $('preset').value); if (p) applyConfiguration(p.polynomialMask, p.initialState); });
  $('step').addEventListener('click', performStep);
  $('play').addEventListener('click', () => { if (model.mode === 'running' || model.busy || model.guide || model.liveCycle || isDirty()) return; model.mode = 'running'; renderControls(); schedule(0); });
  $('pause').addEventListener('click', () => { clearTimeout(model.timer); model.timer = null; if (model.mode === 'running') model.mode = 'paused'; renderControls(); });
  $('reset').addEventListener('click', () => { resetExecution(); announce('Изпълнението е върнато в началото.'); });
  $('speed').addEventListener('input', () => { const speed = Number($('speed').value); $('speed-value').textContent = speed + ' ' + (speed === 1 ? 'стъпка/s' : 'стъпки/s'); if (model.mode === 'running' && !model.busy) schedule(1000 / speed); });
  $('analyze').addEventListener('click', () => {
    if (isDirty() || model.busy || model.mode === 'running' || model.mode === 'explaining') return;
    model.analysis = { seed: C.analyzeCycle(model.config.initialState, model.config.polynomialMask), polynomial: C.evaluatePolynomial(model.config.polynomialMask) };
    renderAnalysis(); announce('Анализът приключи. Период на избрания seed: ' + model.analysis.seed.cycleLength + '. Полином с максимален период: ' + (model.analysis.polynomial.isMaximum ? 'да.' : 'не.'));
  });
  $('explain').addEventListener('click', beginExplanation);
  $('continue').addEventListener('click', () => {
    if (!model.guide) return;
    if (model.guide.phase === 3) { finishExplanation(); return; }
    model.guide.phase++;
    if (model.guide.phase === 3) {
      const transition = model.guide.transition;
      commitTransition(transition);
      model.mode = 'explaining';
      // Keep phase 4 visible until the user acknowledges it.
      renderDiagram(C.step(model.state, model.config.polynomialMask)); renderControls();
    } else render();
    renderGuide();
  });
  $('cancel-explanation').addEventListener('click', finishExplanation);
  $('export').addEventListener('click', exportCsv);
  $('print').addEventListener('click', () => window.print());
  document.addEventListener('visibilitychange', () => { if (document.hidden && model.mode === 'running') $('pause').click(); });
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { if (!model.busy) render(); });
  fillDraft(); render();
})();

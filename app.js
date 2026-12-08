(function () {
  'use strict';

  const L = window.LuckyLogic;
  const STORAGE_KEY = 'lucky-draw-state';
  const DEFAULT_TITLE = '럭키드로우';

  const $ = (id) => document.getElementById(id);
  const el = {
    title: $('event-title'),
    counts: $('counts'),
    soundToggle: $('sound-toggle'),
    fullscreenButton: $('fullscreen-button'),
    resetButton: $('reset-button'),
    notice: $('notice'),
    setupScreen: $('setup-screen'),
    drawScreen: $('draw-screen'),
    finishScreen: $('finish-screen'),
    participantCount: $('participant-count'),
    namesInput: $('names-input'),
    namesText: $('names-text'),
    addNamesButton: $('add-names-button'),
    rangeForm: $('range-form'),
    rangeStart: $('range-start'),
    rangeEnd: $('range-end'),
    participantMessage: $('participant-message'),
    participantList: $('participant-list'),
    clearParticipantsButton: $('clear-participants-button'),
    prizeCount: $('prize-count'),
    prizeForm: $('prize-form'),
    prizeName: $('prize-name'),
    prizeQuantity: $('prize-quantity'),
    prizeMessage: $('prize-message'),
    prizeList: $('prize-list'),
    quantityWarning: $('quantity-warning'),
    startButton: $('start-button'),
    startHint: $('start-hint'),
    pointerLabel: $('pointer-label'),
    wheelStage: $('wheel-stage'),
    wheelCanvas: $('wheel-canvas'),
    currentPerson: $('current-person'),
    spinButton: $('spin-button'),
    undoButton: $('undo-button'),
    downloadButton: $('download-button'),
    logList: $('log-list'),
    finishSummary: $('finish-summary'),
    finishDownloadButton: $('finish-download-button'),
    finishUndoButton: $('finish-undo-button'),
    finishResetButton: $('finish-reset-button'),
    finishLog: $('finish-log'),
    leftoverList: $('leftover-list'),
    resultDialog: $('result-dialog'),
    resultPerson: $('result-person'),
    resultPrize: $('result-prize'),
    resultCloseButton: $('result-close-button'),
    confirmDialog: $('confirm-dialog'),
    confirmMessage: $('confirm-message'),
    confirmOkButton: $('confirm-ok-button'),
    liveStatus: $('live-status')
  };

  const ui = {
    locked: false,
    spinning: false,
    editingPrizeId: null,
    storageWarned: false,
    noticeTimer: 0,
    audio: null,
    lastTick: 0,
    wheelSegments: []
  };

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? L.restoreState(JSON.parse(saved)) : null;
    } catch {
      return null;
    }
  }

  let state = loadState() || L.createState();

  const wheel = window.LuckyWheel.createWheel(el.wheelCanvas, { onPointerSegment: handlePointerSegment });

  function createElement(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createButton(label, action, extra = {}) {
    const button = createElement('button', extra.className || '', label);
    button.type = 'button';
    button.dataset.action = action;
    if (extra.id !== undefined) button.dataset.id = String(extra.id);
    if (extra.name !== undefined) button.dataset.name = extra.name;
    if (extra.ariaLabel) button.setAttribute('aria-label', extra.ariaLabel);
    return button;
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function setMessage(node, text, kind = '') {
    node.textContent = text;
    node.dataset.kind = kind;
  }

  function showNotice(text) {
    el.notice.textContent = text;
    el.notice.hidden = false;
    clearTimeout(ui.noticeTimer);
    ui.noticeTimer = setTimeout(() => {
      el.notice.hidden = true;
    }, 8000);
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      if (!ui.storageWarned) {
        ui.storageWarned = true;
        showNotice('저장하지 못했습니다. 새로고침하면 진행 내용이 사라질 수 있습니다.');
      }
    }
  }

  function clearSaved() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // 저장소를 쓸 수 없으면 지울 것도 없다.
    }
  }

  function commit() {
    save();
    render();
  }

  function buildWheelSegments() {
    return state.segments.map((key) => {
      if (key === L.BLANK) return { key, blank: true, label: '꽝' };
      const prize = state.prizes.find((item) => item.id === key);
      return { key, blank: false, label: prize.name, quantity: prize.remaining };
    });
  }

  function syncWheel(animate) {
    ui.wheelSegments = buildWheelSegments();
    el.pointerLabel.hidden = ui.wheelSegments.length <= L.MAX_LABELED_SEGMENTS;
    return wheel.setSegments(ui.wheelSegments, { animate: animate && !prefersReducedMotion() });
  }

  function handlePointerSegment(index) {
    const segment = ui.wheelSegments[index];
    if (segment) el.pointerLabel.textContent = segment.label;
    if (ui.spinning) playTick();
  }

  function prepareAudio() {
    if (!state.settings.sound) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    ui.audio = ui.audio || new AudioContextClass();
    if (ui.audio.state === 'suspended') ui.audio.resume();
  }

  function playTone(frequency, seconds, volume, delay = 0) {
    if (!state.settings.sound || !ui.audio) return;
    const start = ui.audio.currentTime + delay;
    const oscillator = ui.audio.createOscillator();
    const gain = ui.audio.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    oscillator.connect(gain).connect(ui.audio.destination);
    oscillator.start(start);
    oscillator.stop(start + seconds);
  }

  function playTick() {
    const now = performance.now();
    if (now - ui.lastTick < 40) return;
    ui.lastTick = now;
    playTone(900, 0.04, 0.08);
  }

  function playResultSound(blank) {
    if (blank) {
      playTone(180, 0.5, 0.2);
    } else {
      playTone(660, 0.25, 0.2);
      playTone(880, 0.45, 0.2, 0.18);
    }
  }

  function renderParticipants() {
    el.participantCount.textContent = `${state.participants.length}명`;
    const items = state.participants.map((name) => {
      const item = createElement('li');
      item.append(
        createElement('span', '', name),
        createButton('×', 'remove-participant', { name, ariaLabel: `${name} 삭제` })
      );
      return item;
    });
    el.participantList.replaceChildren(...items);
    el.clearParticipantsButton.hidden = state.participants.length === 0;
  }

  function createPrizeRow(prize) {
    if (prize.id === ui.editingPrizeId) {
      const row = createElement('li', 'edit-row');
      const nameInput = createElement('input', 'edit-name');
      nameInput.type = 'text';
      nameInput.maxLength = 40;
      nameInput.value = prize.name;
      nameInput.setAttribute('aria-label', '경품 이름');
      const quantityInput = createElement('input', 'edit-quantity');
      quantityInput.type = 'number';
      quantityInput.min = '1';
      quantityInput.step = '1';
      quantityInput.value = String(prize.quantity);
      quantityInput.setAttribute('aria-label', '수량');
      const actions = createElement('div', 'prize-actions');
      actions.append(
        createButton('저장', 'save-prize', { id: prize.id }),
        createButton('취소', 'cancel-edit', { id: prize.id })
      );
      row.append(nameInput, quantityInput, actions);
      return row;
    }
    const row = createElement('li');
    const actions = createElement('div', 'prize-actions');
    actions.append(
      createButton('수정', 'edit-prize', { id: prize.id, className: 'quiet', ariaLabel: `${prize.name} 수정` }),
      createButton('삭제', 'remove-prize', { id: prize.id, className: 'quiet', ariaLabel: `${prize.name} 삭제` })
    );
    row.append(
      createElement('span', 'prize-name', prize.name),
      createElement('span', 'prize-quantity', `${prize.quantity}개`),
      actions
    );
    return row;
  }

  function renderPrizes() {
    el.prizeCount.textContent = `${state.prizes.length}종`;
    el.prizeList.replaceChildren(...state.prizes.map(createPrizeRow));
  }

  function renderSetup() {
    renderParticipants();
    renderPrizes();
    for (const input of document.querySelectorAll('input[name="order"]')) {
      input.checked = input.value === state.settings.order;
    }
    for (const input of document.querySelectorAll('input[name="blankMode"]')) {
      input.checked = input.value === state.settings.blankMode;
    }
    const reason = L.startBlockReason(state);
    el.startButton.disabled = reason !== null;
    el.startHint.textContent = reason || '';
    el.quantityWarning.textContent = L.quantityWarning(state) || '';
  }

  function renderLog() {
    const items = [];
    for (let i = state.log.length - 1; i >= 0; i--) {
      const entry = state.log[i];
      const item = createElement('li', entry.blank ? 'is-blank' : '');
      item.append(
        createElement('span', 'log-no', String(entry.no)),
        createElement('span', 'log-person', entry.participant),
        createElement('span', 'log-prize', entry.prize),
        createElement('span', 'log-time', L.formatTime(entry.time).slice(11, 16))
      );
      items.push(item);
    }
    el.logList.replaceChildren(...items);
  }

  function renderDraw() {
    el.counts.textContent = `남은 경품 ${L.remainingPrizeCount(state)}개 · 대기 ${state.waiting.length}명`;
    el.currentPerson.textContent = state.current || '';
    renderLog();
  }

  function renderFinish() {
    const blanks = state.log.filter((entry) => entry.blank).length;
    const reason = L.remainingPrizeCount(state) === 0 ? '모든 경품이 나갔습니다.' : '대기 명단이 비었습니다.';
    el.finishSummary.textContent = `${reason} 당첨 ${state.log.length - blanks}건, 꽝 ${blanks}건.`;

    const rows = state.log.map((entry) => {
      const row = createElement('tr', entry.blank ? 'is-blank' : '');
      row.append(
        createElement('td', '', String(entry.no)),
        createElement('td', '', entry.participant),
        createElement('td', '', entry.prize),
        createElement('td', '', L.formatTime(entry.time))
      );
      return row;
    });
    el.finishLog.replaceChildren(...rows);

    const leftovers = state.prizes.filter((prize) => prize.remaining > 0).map((prize) => {
      const item = createElement('li');
      item.append(createElement('span', '', prize.name), createElement('span', '', `${prize.remaining}개`));
      return item;
    });
    if (leftovers.length === 0) leftovers.push(createElement('li', 'empty', '남은 경품이 없습니다.'));
    el.leftoverList.replaceChildren(...leftovers);
  }

  function refreshControls() {
    const inDraw = state.phase === 'draw';
    el.spinButton.disabled = ui.locked || !L.canSpin(state);
    el.undoButton.disabled = ui.locked || !state.undo;
    el.finishUndoButton.disabled = ui.locked || !state.undo;
    el.downloadButton.disabled = ui.locked || state.log.length === 0;
    el.finishDownloadButton.disabled = ui.locked || state.log.length === 0;
    el.resetButton.disabled = ui.locked;
    el.finishResetButton.disabled = ui.locked;
    el.title.disabled = ui.locked;
    el.soundToggle.disabled = ui.locked;
    el.resetButton.hidden = !inDraw;
  }

  function render() {
    const screen = state.phase === 'setup' ? 'setup' : L.isFinished(state) ? 'finish' : 'draw';
    el.setupScreen.hidden = screen !== 'setup';
    el.drawScreen.hidden = screen !== 'draw';
    el.finishScreen.hidden = screen !== 'finish';
    el.counts.hidden = screen !== 'draw';
    el.soundToggle.checked = state.settings.sound;

    if (screen === 'setup') renderSetup();
    else if (screen === 'draw') renderDraw();
    else renderFinish();
    refreshControls();
  }

  function addParticipantNames(names) {
    const result = L.addParticipants(state.participants, names);
    if (!result.ok) {
      setMessage(el.participantMessage, result.error, 'error');
      return false;
    }
    state.participants = result.participants;
    commit();
    setMessage(el.participantMessage, `${names.length}명을 등록했습니다.`);
    return true;
  }

  function savePrizeEdit(button) {
    const id = Number(button.dataset.id);
    const row = button.closest('li');
    const result = L.validatePrize(
      state.prizes,
      row.querySelector('.edit-name').value,
      row.querySelector('.edit-quantity').value,
      id
    );
    if (!result.ok) {
      setMessage(el.prizeMessage, result.error, 'error');
      return;
    }
    const prize = state.prizes.find((item) => item.id === id);
    prize.name = result.name;
    prize.quantity = result.quantity;
    prize.remaining = result.quantity;
    ui.editingPrizeId = null;
    setMessage(el.prizeMessage, '');
    commit();
  }

  function confirmAction(message, okLabel) {
    el.confirmMessage.textContent = message;
    el.confirmOkButton.textContent = okLabel;
    el.confirmDialog.returnValue = '';
    return new Promise((resolve) => {
      el.confirmDialog.addEventListener('close', () => resolve(el.confirmDialog.returnValue === 'ok'), { once: true });
      el.confirmDialog.showModal();
    });
  }

  function startDraw() {
    if (!L.startDraw(state)) {
      render();
      return;
    }
    commit();
    syncWheel(false);
    el.spinButton.focus();
  }

  async function spinWheel() {
    if (ui.locked || !L.canSpin(state)) return;
    ui.locked = true;
    ui.spinning = true;
    refreshControls();
    prepareAudio();

    const plan = L.planSpin(state.segments.length, wheel.getTheta(), { reducedMotion: prefersReducedMotion() });
    await wheel.spin(plan.targetTheta, plan.duration);
    ui.spinning = false;

    const entry = L.applySpinResult(state, plan.index);
    save();
    showResult(entry);
  }

  function showResult(entry) {
    el.resultPerson.textContent = `${entry.participant} —`;
    el.resultPrize.textContent = entry.prize;
    el.resultPrize.classList.toggle('is-blank', entry.blank);
    el.resultPrize.classList.toggle('is-long', entry.prize.length > 12);
    el.resultCloseButton.textContent = L.isFinished(state) ? '마치기' : '다음 사람';
    el.liveStatus.textContent = L.describeResult(entry);
    playResultSound(entry.blank);
    el.resultDialog.showModal();
  }

  async function handleResultClosed() {
    const entry = state.log[state.log.length - 1];
    render();
    if (!entry.blank && !L.isFinished(state)) await syncWheel(true);
    ui.locked = false;
    refreshControls();
    if (!el.drawScreen.hidden) el.spinButton.focus();
  }

  async function undoLastResult() {
    if (ui.locked || !state.undo) return;
    const last = state.log[state.log.length - 1];
    const confirmed = await confirmAction(`마지막 결과를 취소합니다.\n${L.describeResult(last)}`, '되돌리기');
    if (!confirmed) return;
    ui.locked = true;
    L.undoLast(state);
    save();
    render();
    await syncWheel(true);
    ui.locked = false;
    refreshControls();
  }

  async function resetAll() {
    if (ui.locked) return;
    const confirmed = await confirmAction('참가자, 경품, 당첨 기록, 설정을 모두 지우고 처음으로 돌아갑니다.', '처음으로');
    if (!confirmed) return;
    state = L.createState();
    ui.editingPrizeId = null;
    clearSaved();
    el.title.value = state.title;
    document.title = state.title;
    setMessage(el.participantMessage, '');
    setMessage(el.prizeMessage, '');
    render();
  }

  function downloadLog() {
    const blob = new Blob([L.buildCsv(state.log)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const baseName = state.title.replace(/[\\/:*?"<>|]+/g, '').trim() || DEFAULT_TITLE;
    const link = createElement('a');
    link.href = url;
    link.download = `${baseName}-당첨기록.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  }

  el.title.addEventListener('input', () => {
    state.title = el.title.value;
    document.title = state.title || DEFAULT_TITLE;
    save();
  });

  el.soundToggle.addEventListener('change', () => {
    state.settings.sound = el.soundToggle.checked;
    save();
    prepareAudio();
  });

  for (const input of document.querySelectorAll('input[name="participant-mode"]')) {
    input.addEventListener('change', () => {
      const useRange = input.value === 'range' && input.checked;
      el.namesInput.hidden = useRange;
      el.rangeForm.hidden = !useRange;
    });
  }

  el.addNamesButton.addEventListener('click', () => {
    if (addParticipantNames(L.parseNames(el.namesText.value))) el.namesText.value = '';
  });

  el.rangeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const range = L.buildNumberRange(el.rangeStart.value, el.rangeEnd.value);
    if (!range.ok) {
      setMessage(el.participantMessage, range.error, 'error');
      return;
    }
    addParticipantNames(range.names);
  });

  el.participantList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action="remove-participant"]');
    if (!button) return;
    state.participants = state.participants.filter((name) => name !== button.dataset.name);
    setMessage(el.participantMessage, '');
    commit();
  });

  el.clearParticipantsButton.addEventListener('click', async () => {
    if (!(await confirmAction('등록한 참가자를 모두 지웁니다.', '모두 지우기'))) return;
    state.participants = [];
    setMessage(el.participantMessage, '');
    commit();
  });

  el.prizeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = L.validatePrize(state.prizes, el.prizeName.value, el.prizeQuantity.value);
    if (!result.ok) {
      setMessage(el.prizeMessage, result.error, 'error');
      return;
    }
    L.addPrize(state, result.name, result.quantity);
    el.prizeName.value = '';
    el.prizeQuantity.value = '1';
    setMessage(el.prizeMessage, '');
    commit();
    el.prizeName.focus();
  });

  el.prizeList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const id = Number(button.dataset.id);
    switch (button.dataset.action) {
      case 'edit-prize':
        ui.editingPrizeId = id;
        setMessage(el.prizeMessage, '');
        renderPrizes();
        el.prizeList.querySelector('.edit-name').focus();
        break;
      case 'cancel-edit':
        ui.editingPrizeId = null;
        setMessage(el.prizeMessage, '');
        renderPrizes();
        break;
      case 'save-prize':
        savePrizeEdit(button);
        break;
      case 'remove-prize':
        state.prizes = state.prizes.filter((prize) => prize.id !== id);
        setMessage(el.prizeMessage, '');
        commit();
        break;
    }
  });

  el.prizeList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('.edit-row input')) return;
    event.preventDefault();
    savePrizeEdit(event.target.closest('li').querySelector('[data-action="save-prize"]'));
  });

  for (const input of document.querySelectorAll('input[name="order"], input[name="blankMode"]')) {
    input.addEventListener('change', () => {
      state.settings[input.name] = input.value;
      save();
    });
  }

  el.startButton.addEventListener('click', startDraw);
  el.spinButton.addEventListener('click', spinWheel);
  el.undoButton.addEventListener('click', undoLastResult);
  el.finishUndoButton.addEventListener('click', undoLastResult);
  el.downloadButton.addEventListener('click', downloadLog);
  el.finishDownloadButton.addEventListener('click', downloadLog);
  el.resetButton.addEventListener('click', resetAll);
  el.finishResetButton.addEventListener('click', resetAll);
  el.resultCloseButton.addEventListener('click', () => el.resultDialog.close());
  el.resultDialog.addEventListener('close', handleResultClosed);

  document.addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || event.repeat) return;
    if (el.drawScreen.hidden || document.querySelector('dialog[open]')) return;
    const target = event.target;
    if (target !== document.body && target !== el.spinButton) return;
    event.preventDefault();
    spinWheel();
  });

  if (document.documentElement.requestFullscreen) {
    el.fullscreenButton.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
      el.fullscreenButton.textContent = document.fullscreenElement ? '전체 화면 닫기' : '전체 화면';
    });
  } else {
    el.fullscreenButton.hidden = true;
  }

  new ResizeObserver(() => {
    wheel.resize(Math.min(el.wheelStage.clientWidth, el.wheelStage.clientHeight));
  }).observe(el.wheelStage);

  el.title.value = state.title;
  document.title = state.title || DEFAULT_TITLE;
  render();
  if (state.phase === 'draw') syncWheel(false);
})();

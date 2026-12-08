(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LuckyLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const cryptoApi = typeof globalThis.crypto !== 'undefined'
    ? globalThis.crypto
    : require('node:crypto').webcrypto;

  const BLANK = 'blank';
  const TWO_PI = Math.PI * 2;
  // canvas의 0rad은 3시 방향이고 시계 방향이 양수다. 바늘은 12시 방향에 고정된다.
  const POINTER_ANGLE = Math.PI * 1.5;
  const MAX_LABELED_SEGMENTS = 30;
  const MAX_RANGE_SIZE = 5000;
  const MAX_QUANTITY = 9999;
  const MAX_NAME_LENGTH = 40;
  const FRACTION_MIN = 0.1;
  const FRACTION_MAX = 0.9;

  function randomInt(limit) {
    const cutoff = Math.floor(0x100000000 / limit) * limit;
    const buffer = new Uint32Array(1);
    do {
      cryptoApi.getRandomValues(buffer);
    } while (buffer[0] >= cutoff);
    return buffer[0] % limit;
  }

  function randomFloat() {
    const buffer = new Uint32Array(1);
    cryptoApi.getRandomValues(buffer);
    return buffer[0] / 0x100000000;
  }

  function shuffle(list) {
    const result = list.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function normalizeAngle(angle) {
    return ((angle % TWO_PI) + TWO_PI) % TWO_PI;
  }

  function createState() {
    return {
      title: '럭키드로우',
      phase: 'setup',
      participants: [],
      prizes: [],
      nextPrizeId: 1,
      settings: { order: 'random', blankMode: 'out', sound: false },
      waiting: [],
      current: null,
      segments: [],
      log: [],
      undo: null
    };
  }

  function parseWholeNumber(text) {
    const trimmed = String(text).trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    return Number.isSafeInteger(value) ? value : null;
  }

  function parseNames(text) {
    return text
      .split(/[\r\n,，]+/)
      .map((name) => name.trim())
      .filter((name) => name !== '');
  }

  function findDuplicates(names, existing) {
    const seen = new Set(existing);
    const duplicates = new Set();
    for (const name of names) {
      if (seen.has(name)) duplicates.add(name);
      else seen.add(name);
    }
    return Array.from(duplicates);
  }

  function summarizeNames(names) {
    const shown = names.slice(0, 10).join(', ');
    return names.length > 10 ? `${shown} 외 ${names.length - 10}명` : shown;
  }

  function addParticipants(participants, names) {
    if (names.length === 0) {
      return { ok: false, error: '추가할 참가자가 없습니다.' };
    }
    const duplicates = findDuplicates(names, participants);
    if (duplicates.length > 0) {
      return {
        ok: false,
        duplicates,
        error: `중복된 이름이 있어 등록하지 않았습니다: ${summarizeNames(duplicates)}. 동명이인은 "김민수(영업)"처럼 구분해서 다시 입력하세요.`
      };
    }
    return { ok: true, participants: participants.concat(names) };
  }

  function buildNumberRange(startText, endText) {
    const start = parseWholeNumber(startText);
    const end = parseWholeNumber(endText);
    if (start === null || end === null) {
      return { ok: false, error: '시작 번호와 끝 번호를 0 이상의 정수로 입력하세요.' };
    }
    if (start > end) {
      return { ok: false, error: '시작 번호가 끝 번호보다 큽니다. 범위를 다시 입력하세요.' };
    }
    const count = end - start + 1;
    if (count > MAX_RANGE_SIZE) {
      return { ok: false, error: `번호 범위는 한 번에 ${MAX_RANGE_SIZE}명까지 입력할 수 있습니다.` };
    }
    const names = Array.from({ length: count }, (_, i) => String(start + i));
    return { ok: true, names };
  }

  function parseQuantity(text) {
    const value = parseWholeNumber(text);
    return value !== null && value >= 1 && value <= MAX_QUANTITY ? value : null;
  }

  function validatePrize(prizes, nameText, quantityText, ignoreId = null) {
    const name = nameText.trim();
    if (name === '') {
      return { ok: false, error: '경품 이름을 입력하세요.' };
    }
    if (name.length > MAX_NAME_LENGTH) {
      return { ok: false, error: `경품 이름은 ${MAX_NAME_LENGTH}자까지 입력할 수 있습니다.` };
    }
    if (name === '꽝') {
      return { ok: false, error: '꽝은 원판에 자동으로 들어갑니다. 경품으로 등록할 수 없습니다.' };
    }
    const quantity = parseQuantity(quantityText);
    if (quantity === null) {
      return { ok: false, error: `수량은 1 이상 ${MAX_QUANTITY} 이하의 정수만 입력할 수 있습니다.` };
    }
    if (prizes.some((prize) => prize.id !== ignoreId && prize.name === name)) {
      return { ok: false, error: `이미 등록된 경품입니다: ${name}. 같은 상품은 수량을 늘려서 등록하세요.` };
    }
    return { ok: true, name, quantity };
  }

  function addPrize(state, name, quantity) {
    state.prizes.push({ id: state.nextPrizeId++, name, quantity, remaining: quantity });
  }

  function remainingPrizeCount(state) {
    return state.prizes.reduce((sum, prize) => sum + prize.remaining, 0);
  }

  function totalPrizeQuantity(state) {
    return state.prizes.reduce((sum, prize) => sum + prize.quantity, 0);
  }

  function startBlockReason(state) {
    if (state.participants.length === 0 && state.prizes.length === 0) {
      return '참가자와 경품을 등록하세요.';
    }
    if (state.participants.length === 0) return '참가자를 1명 이상 등록하세요.';
    if (state.prizes.length === 0) return '경품을 1개 이상 등록하세요.';
    return null;
  }

  function quantityWarning(state) {
    const total = totalPrizeQuantity(state);
    if (state.participants.length > 0 && total > state.participants.length) {
      return `경품 ${total}개가 참가자 ${state.participants.length}명보다 많습니다. 남는 경품이 생깁니다.`;
    }
    return null;
  }

  function buildSegments(state) {
    const keys = state.prizes.filter((prize) => prize.remaining > 0).map((prize) => prize.id);
    return shuffle(keys.concat(BLANK));
  }

  function pickNext(state) {
    if (state.waiting.length === 0) {
      state.current = null;
    } else if (state.settings.order === 'sequential') {
      state.current = state.waiting[0];
    } else {
      state.current = state.waiting[randomInt(state.waiting.length)];
    }
  }

  function startDraw(state) {
    if (startBlockReason(state) !== null) return false;
    state.phase = 'draw';
    for (const prize of state.prizes) prize.remaining = prize.quantity;
    state.waiting = state.participants.slice();
    state.log = [];
    state.undo = null;
    state.segments = buildSegments(state);
    pickNext(state);
    return true;
  }

  function isFinished(state) {
    return state.phase === 'draw' && (remainingPrizeCount(state) === 0 || state.waiting.length === 0);
  }

  function canSpin(state) {
    return state.phase === 'draw' && !isFinished(state) && state.current !== null;
  }

  function segmentAtPointer(theta, segmentCount) {
    const local = normalizeAngle(POINTER_ANGLE - theta);
    const index = Math.floor(local / (TWO_PI / segmentCount));
    return Math.min(index, segmentCount - 1);
  }

  // 결과 칸을 먼저 정하고, 바늘이 그 칸 안쪽에 닿도록 최종 각도를 거꾸로 계산한다.
  // 칸 경계에 걸리지 않게 칸 가운데 80% 안에서만 위치를 고른다.
  function planSpin(segmentCount, currentTheta, options = {}) {
    const index = randomInt(segmentCount);
    const fraction = FRACTION_MIN + (FRACTION_MAX - FRACTION_MIN) * randomFloat();
    const duration = options.reducedMotion ? 1000 : 4000 + randomFloat() * 2000;
    const turns = options.reducedMotion ? 2 : 5 + randomInt(4);
    const localAngle = (index + fraction) * (TWO_PI / segmentCount);
    const restingTheta = normalizeAngle(POINTER_ANGLE - localAngle);
    const travel = normalizeAngle(restingTheta - currentTheta) + turns * TWO_PI;
    return { index, duration, targetTheta: currentTheta + travel };
  }

  function takeSnapshot(state) {
    const remaining = {};
    for (const prize of state.prizes) remaining[prize.id] = prize.remaining;
    return {
      waiting: state.waiting.slice(),
      remaining,
      segments: state.segments.slice(),
      current: state.current,
      logLength: state.log.length
    };
  }

  function applySpinResult(state, segmentIndex, now = new Date()) {
    const key = state.segments[segmentIndex];
    const participant = state.current;
    const snapshot = takeSnapshot(state);
    const entry = {
      no: state.log.length + 1,
      participant,
      prize: '꽝',
      blank: key === BLANK,
      time: now.toISOString()
    };

    state.waiting = state.waiting.filter((name) => name !== participant);

    if (key === BLANK) {
      if (state.settings.blankMode === 'requeue') state.waiting.push(participant);
    } else {
      const prize = state.prizes.find((item) => item.id === key);
      prize.remaining -= 1;
      entry.prize = prize.name;
      state.segments = buildSegments(state);
    }

    state.log.push(entry);
    state.undo = snapshot;
    pickNext(state);
    return entry;
  }

  function undoLast(state) {
    const snapshot = state.undo;
    if (!snapshot) return false;
    for (const prize of state.prizes) prize.remaining = snapshot.remaining[prize.id];
    state.waiting = snapshot.waiting.slice();
    state.segments = snapshot.segments.slice();
    state.current = snapshot.current;
    state.log.length = snapshot.logLength;
    state.undo = null;
    return true;
  }

  function describeResult(entry) {
    return `${entry.participant} — ${entry.prize}`;
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function formatTime(iso) {
    const date = new Date(iso);
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    return `${day} ${clock}`;
  }

  function escapeCsvCell(value) {
    let text = String(value);
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function buildCsv(log) {
    const rows = [['순번', '참가자', '경품', '시각']];
    for (const entry of log) {
      rows.push([entry.no, entry.participant, entry.prize, formatTime(entry.time)]);
    }
    return '﻿' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n') + '\r\n';
  }

  function isStringArray(value) {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
  }

  function isWholeNumber(value) {
    return Number.isInteger(value) && value >= 0;
  }

  function isValidPrize(prize) {
    return prize !== null && typeof prize === 'object'
      && isWholeNumber(prize.id)
      && typeof prize.name === 'string'
      && isWholeNumber(prize.quantity) && prize.quantity >= 1
      && isWholeNumber(prize.remaining) && prize.remaining <= prize.quantity;
  }

  function isValidLogEntry(entry) {
    return entry !== null && typeof entry === 'object'
      && isWholeNumber(entry.no)
      && typeof entry.participant === 'string'
      && typeof entry.prize === 'string'
      && typeof entry.blank === 'boolean'
      && typeof entry.time === 'string';
  }

  function isValidSnapshot(snapshot, state) {
    return snapshot !== null && typeof snapshot === 'object'
      && isStringArray(snapshot.waiting)
      && Array.isArray(snapshot.segments)
      && (snapshot.current === null || typeof snapshot.current === 'string')
      && isWholeNumber(snapshot.logLength) && snapshot.logLength <= state.log.length
      && snapshot.remaining !== null && typeof snapshot.remaining === 'object'
      && state.prizes.every((prize) => isWholeNumber(snapshot.remaining[prize.id]));
  }

  function segmentsMatchPrizes(state) {
    const active = state.prizes.filter((prize) => prize.remaining > 0).map((prize) => prize.id);
    const keys = state.segments.filter((key) => key !== BLANK);
    return state.segments.length === active.length + 1
      && state.segments.filter((key) => key === BLANK).length === 1
      && keys.length === active.length
      && active.every((id) => keys.includes(id));
  }

  // localStorage에서 읽은 값을 그대로 믿지 않고 구조를 확인한 뒤 상태로 되살린다.
  function restoreState(raw) {
    if (raw === null || typeof raw !== 'object') return null;
    const settings = raw.settings;
    if (typeof raw.title !== 'string') return null;
    if (raw.phase !== 'setup' && raw.phase !== 'draw') return null;
    if (!isStringArray(raw.participants)) return null;
    if (new Set(raw.participants).size !== raw.participants.length) return null;
    if (!Array.isArray(raw.prizes) || !raw.prizes.every(isValidPrize)) return null;
    if (new Set(raw.prizes.map((prize) => prize.id)).size !== raw.prizes.length) return null;
    if (new Set(raw.prizes.map((prize) => prize.name)).size !== raw.prizes.length) return null;
    if (settings === null || typeof settings !== 'object') return null;
    if (settings.order !== 'random' && settings.order !== 'sequential') return null;
    if (settings.blankMode !== 'out' && settings.blankMode !== 'requeue') return null;
    if (typeof settings.sound !== 'boolean') return null;

    const state = createState();
    state.title = raw.title;
    state.phase = raw.phase;
    state.participants = raw.participants.slice();
    state.prizes = raw.prizes.map((prize) => ({ ...prize }));
    state.nextPrizeId = state.prizes.reduce((max, prize) => Math.max(max, prize.id + 1), 1);
    state.settings = { order: settings.order, blankMode: settings.blankMode, sound: settings.sound };

    if (state.phase === 'setup') return state;

    if (!isStringArray(raw.waiting) || !raw.waiting.every((name) => state.participants.includes(name))) return null;
    if (!Array.isArray(raw.log) || !raw.log.every(isValidLogEntry)) return null;
    state.waiting = raw.waiting.slice();
    state.log = raw.log.map((entry) => ({ ...entry }));
    state.segments = Array.isArray(raw.segments) ? raw.segments.slice() : [];
    state.undo = isValidSnapshot(raw.undo, state) ? raw.undo : null;
    if (!segmentsMatchPrizes(state)) state.segments = buildSegments(state);
    state.current = state.waiting.includes(raw.current) ? raw.current : null;
    if (state.current === null) pickNext(state);
    return state;
  }

  return {
    BLANK,
    TWO_PI,
    POINTER_ANGLE,
    MAX_LABELED_SEGMENTS,
    createState,
    parseNames,
    addParticipants,
    buildNumberRange,
    validatePrize,
    addPrize,
    remainingPrizeCount,
    startBlockReason,
    quantityWarning,
    startDraw,
    isFinished,
    canSpin,
    segmentAtPointer,
    planSpin,
    applySpinResult,
    undoLast,
    describeResult,
    formatTime,
    buildCsv,
    restoreState,
    normalizeAngle
  };
});

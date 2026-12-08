'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

function createDrawState({ names, prizes, settings = {} }) {
  const state = L.createState();
  state.participants = names.slice();
  for (const [name, quantity] of prizes) L.addPrize(state, name, quantity);
  Object.assign(state.settings, settings);
  assert.equal(L.startDraw(state), true);
  return state;
}

function indexOfPrize(state, prizeName) {
  const prize = state.prizes.find((item) => item.name === prizeName);
  return state.segments.indexOf(prize.id);
}

function pickBlank(state) {
  return state.segments.indexOf(L.BLANK);
}

test('이름 입력: 공백 제거, 빈 줄 무시, 쉼표 구분 인식', () => {
  assert.deepEqual(L.parseNames('  홍길동 \n\n김철수, 이영희,\r\n박민수  '), ['홍길동', '김철수', '이영희', '박민수']);
});

test('이름 입력: 중복이 있으면 등록하지 않고 중복 이름을 알려준다', () => {
  const inInput = L.addParticipants([], ['가', '나', '가']);
  assert.equal(inInput.ok, false);
  assert.deepEqual(inInput.duplicates, ['가']);

  const withExisting = L.addParticipants(['가', '나'], ['나', '다']);
  assert.equal(withExisting.ok, false);
  assert.deepEqual(withExisting.duplicates, ['나']);
  assert.match(withExisting.error, /나/);

  const fine = L.addParticipants(['가'], ['나', '다']);
  assert.deepEqual(fine.participants, ['가', '나', '다']);
});

test('번호 입력: 범위 생성과 잘못된 범위 거부', () => {
  const range = L.buildNumberRange('1', '120');
  assert.equal(range.names.length, 120);
  assert.equal(range.names[0], '1');
  assert.equal(range.names[119], '120');

  assert.equal(L.buildNumberRange('10', '5').ok, false);
  assert.equal(L.buildNumberRange('', '5').ok, false);
  assert.equal(L.buildNumberRange('1.5', '5').ok, false);
  assert.equal(L.buildNumberRange('1', '999999').ok, false);
});

test('경품 검증: 수량은 1 이상 정수, 이름 중복과 꽝 이름 거부', () => {
  const prizes = [{ id: 1, name: '에어팟', quantity: 1, remaining: 1 }];
  assert.equal(L.validatePrize(prizes, '커피', '2').ok, true);
  for (const bad of ['0', '-1', '1.5', '', 'abc']) {
    assert.equal(L.validatePrize(prizes, '커피', bad).ok, false, `수량 ${bad}`);
  }
  assert.equal(L.validatePrize(prizes, '에어팟', '1').ok, false);
  assert.equal(L.validatePrize(prizes, '에어팟', '3', 1).ok, true);
  assert.equal(L.validatePrize(prizes, '꽝', '1').ok, false);
  assert.equal(L.validatePrize(prizes, '   ', '1').ok, false);
});

test('시작 조건과 수량 경고', () => {
  const state = L.createState();
  assert.ok(L.startBlockReason(state));
  state.participants = ['가', '나'];
  assert.ok(L.startBlockReason(state));
  L.addPrize(state, 'A', 3);
  assert.equal(L.startBlockReason(state), null);
  assert.match(L.quantityWarning(state), /3개/);
  state.prizes[0].quantity = 2;
  assert.equal(L.quantityWarning(state), null);
});

test('인수 1: 이름 5명, 경품 A(1)·B(2)이면 원판은 A, B, 꽝 3칸', () => {
  const state = createDrawState({ names: ['가', '나', '다', '라', '마'], prizes: [['A', 1], ['B', 2]] });
  assert.equal(state.segments.length, 3);
  assert.equal(state.segments.filter((key) => key === L.BLANK).length, 1);
});

test('인수 2·3·4: 경품 당첨 시 수량 감소, 칸 제거, 당첨자는 다시 나오지 않음', () => {
  const state = createDrawState({ names: ['가', '나', '다', '라', '마'], prizes: [['A', 1], ['B', 2]] });
  const bId = state.prizes[1].id;

  const first = state.current;
  L.applySpinResult(state, indexOfPrize(state, 'B'));
  assert.equal(state.prizes[1].remaining, 1);
  assert.equal(state.segments.length, 3);
  assert.ok(state.segments.includes(bId));
  assert.equal(state.waiting.includes(first), false);
  assert.notEqual(state.current, first);

  const second = state.current;
  L.applySpinResult(state, indexOfPrize(state, 'B'));
  assert.equal(state.prizes[1].remaining, 0);
  assert.equal(state.segments.length, 2);
  assert.equal(state.segments.includes(bId), false);
  assert.equal(state.waiting.includes(second), false);
  assert.equal(state.log.length, 2);
  assert.deepEqual(state.log.map((entry) => entry.prize), ['B', 'B']);
});

test('인수 5: 꽝 처리 — 기회 소진은 명단에서 빠지고 다시 대기는 맨 뒤로 간다', () => {
  const out = createDrawState({ names: ['가', '나', '다'], prizes: [['A', 1]], settings: { blankMode: 'out' } });
  const outPerson = out.current;
  const outSegments = out.segments.slice();
  L.applySpinResult(out, pickBlank(out));
  assert.equal(out.waiting.includes(outPerson), false);
  assert.equal(out.waiting.length, 2);
  assert.deepEqual(out.segments, outSegments);
  assert.equal(out.prizes[0].remaining, 1);

  const requeue = createDrawState({ names: ['가', '나', '다'], prizes: [['A', 1]], settings: { blankMode: 'requeue', order: 'sequential' } });
  assert.equal(requeue.current, '가');
  L.applySpinResult(requeue, pickBlank(requeue));
  assert.deepEqual(requeue.waiting, ['나', '다', '가']);
  assert.equal(requeue.current, '나');
});

test('순서 방식: 등록 순서대로 뽑기', () => {
  const state = createDrawState({ names: ['가', '나', '다'], prizes: [['A', 3]], settings: { order: 'sequential' } });
  const order = [];
  while (L.canSpin(state)) {
    order.push(state.current);
    L.applySpinResult(state, indexOfPrize(state, 'A'));
  }
  assert.deepEqual(order, ['가', '나', '다']);
});

test('종료 조건: 경품 소진 또는 대기 명단 소진', () => {
  const byPrizes = createDrawState({ names: ['가', '나', '다'], prizes: [['A', 1]] });
  assert.equal(L.isFinished(byPrizes), false);
  L.applySpinResult(byPrizes, indexOfPrize(byPrizes, 'A'));
  assert.equal(L.isFinished(byPrizes), true);
  assert.equal(L.canSpin(byPrizes), false);

  const byWaiting = createDrawState({ names: ['가'], prizes: [['A', 2]] });
  L.applySpinResult(byWaiting, pickBlank(byWaiting));
  assert.equal(L.isFinished(byWaiting), true);
  assert.equal(byWaiting.current, null);
});

test('인수 6: 끝까지 진행하면 1인 1회이고 CSV는 BOM으로 시작한다', () => {
  const names = Array.from({ length: 120 }, (_, i) => String(i + 1));
  const state = createDrawState({ names, prizes: [['A', 10], ['B', 30], ['C', 5]] });
  while (L.canSpin(state)) {
    L.applySpinResult(state, L.planSpin(state.segments.length, 0).index);
  }
  assert.equal(L.isFinished(state), true);
  const winners = state.log.map((entry) => entry.participant);
  assert.equal(new Set(winners).size, winners.length);
  assert.equal(L.remainingPrizeCount(state), 0);

  const csv = L.buildCsv(state.log);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /^﻿순번,참가자,경품,시각\r\n/);
  assert.equal(csv.trim().split('\r\n').length, state.log.length + 1);
});

test('CSV: 쉼표, 따옴표, 수식 시작 문자를 안전하게 처리한다', () => {
  const log = [{ no: 1, participant: '=SUM(A1)', prize: '커피, "라지"', blank: false, time: '2026-12-08T03:04:05.000Z' }];
  const csv = L.buildCsv(log);
  assert.match(csv, /'=SUM\(A1\),"커피, ""라지"""/);
});

test('인수 7: 바늘이 멈춘 칸과 결과가 1,000회 모두 일치한다', () => {
  let theta = 0;
  for (let trial = 0; trial < 1000; trial++) {
    const state = createDrawState({
      names: ['가', '나', '다', '라', '마', '바'],
      prizes: [['A', 1], ['B', 2], ['C', 1]]
    });
    const plan = L.planSpin(state.segments.length, theta);
    const pointed = L.segmentAtPointer(plan.targetTheta, state.segments.length);
    assert.equal(pointed, plan.index);

    const pointedKey = state.segments[pointed];
    const entry = L.applySpinResult(state, plan.index);
    const expected = pointedKey === L.BLANK ? '꽝' : state.prizes.find((prize) => prize.id === pointedKey).name;
    assert.equal(entry.prize, expected);

    theta = L.normalizeAngle(plan.targetTheta);
    assert.ok(plan.duration >= 4000 && plan.duration <= 6000);
  }
});

test('바늘 위치는 칸 가운데 80% 안쪽이다', () => {
  for (let trial = 0; trial < 2000; trial++) {
    const count = 2 + (trial % 30);
    const plan = L.planSpin(count, Math.random() * 100);
    const local = L.normalizeAngle(L.POINTER_ANGLE - plan.targetTheta);
    const fraction = local / (L.TWO_PI / count) - plan.index;
    assert.ok(fraction >= 0.1 - 1e-9 && fraction <= 0.9 + 1e-9, `fraction ${fraction}`);
  }
});

test('움직임 줄이기: 회전 시간 1초', () => {
  const plan = L.planSpin(5, 0, { reducedMotion: true });
  assert.equal(plan.duration, 1000);
});

// 유의수준 0.01에서 균등한 난수도 100번에 1번은 기각되므로 최대 3번까지 다시 시도한다.
// 치우친 난수는 3번 모두 기각된다.
test('인수 8: 10,000회 추첨의 칸별 횟수가 균등 분포를 따른다 (카이제곱, 유의수준 0.01)', () => {
  const criticalValues = { 3: 9.21, 5: 13.277, 8: 18.475 };

  for (const [countText, critical] of Object.entries(criticalValues)) {
    const count = Number(countText);
    let passed = false;
    for (let attempt = 0; attempt < 3 && !passed; attempt++) {
      const tally = new Array(count).fill(0);
      for (let i = 0; i < 10000; i++) {
        tally[L.planSpin(count, 0).index]++;
      }
      const expected = 10000 / count;
      const statistic = tally.reduce((sum, observed) => sum + (observed - expected) ** 2 / expected, 0);
      passed = statistic < critical;
    }
    assert.ok(passed, `${count}칸 분포가 균등하지 않음`);
  }
});

test('인수 9: 되돌리기 후 대기 명단, 수량, 기록, 원판이 직전 상태와 같다', () => {
  const state = createDrawState({ names: ['가', '나', '다', '라', '마'], prizes: [['A', 1], ['B', 2]] });
  L.applySpinResult(state, indexOfPrize(state, 'B'));
  const before = structuredClone(state);
  before.undo = null;

  L.applySpinResult(state, indexOfPrize(state, 'A'));
  assert.equal(L.undoLast(state), true);
  assert.deepEqual(state, before);
  assert.equal(L.undoLast(state), false);
});

test('되돌리기: 꽝(다시 대기)과 종료 상태에서도 복원된다', () => {
  const state = createDrawState({ names: ['가', '나'], prizes: [['A', 1]], settings: { blankMode: 'requeue', order: 'sequential' } });
  const before = structuredClone(state);
  L.applySpinResult(state, pickBlank(state));
  L.undoLast(state);
  assert.deepEqual(state, before);

  L.applySpinResult(state, indexOfPrize(state, 'A'));
  assert.equal(L.isFinished(state), true);
  L.undoLast(state);
  assert.equal(L.isFinished(state), false);
  assert.equal(state.prizes[0].remaining, 1);
});

test('저장 상태 복원: 정상 상태는 그대로, 손상된 값은 거부한다', () => {
  const state = createDrawState({ names: ['가', '나', '다'], prizes: [['A', 1], ['B', 1]] });
  L.applySpinResult(state, indexOfPrize(state, 'A'));

  const restored = L.restoreState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored, state);

  assert.equal(L.restoreState(null), null);
  assert.equal(L.restoreState({}), null);
  assert.equal(L.restoreState({ ...JSON.parse(JSON.stringify(state)), phase: 'unknown' }), null);
  const brokenPrize = JSON.parse(JSON.stringify(state));
  brokenPrize.prizes[0].remaining = 99;
  assert.equal(L.restoreState(brokenPrize), null);
});

test('저장 상태 복원: 원판 칸이 경품과 맞지 않으면 다시 구성한다', () => {
  const state = createDrawState({ names: ['가', '나', '다'], prizes: [['A', 1], ['B', 1]] });
  const raw = JSON.parse(JSON.stringify(state));
  raw.segments = [999];
  const restored = L.restoreState(raw);
  assert.equal(restored.segments.length, 3);
  assert.equal(restored.segments.includes(L.BLANK), true);
});

test('500명, 30종 규모에서도 즉시 진행된다', () => {
  const names = Array.from({ length: 500 }, (_, i) => `참가자${i + 1}`);
  const prizes = Array.from({ length: 30 }, (_, i) => [`경품${i + 1}`, 3]);
  const state = createDrawState({ names, prizes });
  const started = performance.now();
  while (L.canSpin(state)) {
    L.applySpinResult(state, L.planSpin(state.segments.length, 0).index);
  }
  assert.ok(performance.now() - started < 2000);
  assert.equal(state.segments.length <= 31, true);
});

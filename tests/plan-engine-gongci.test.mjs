// ShadowPlan 攻词模式纯函数单测：node --test tests/plan-engine-gongci.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../js/plan-engine.js');
const SP = globalThis.ShadowPlan;

const DAY = SP.DAY_MS;
const ts = (y, mo, d, h = 12) => new Date(y, mo - 1, d, h, 0, 0).getTime();
const word = 'accommodation';

function ev(type, w, at, extra) {
  const e = Object.assign({
    type, w, ts: at, day: SP.dayKey(at, 4),
  }, extra || {});
  e.id = SP.eventId(e);
  return e;
}

function replay(events) {
  return SP.replay(events, { boundaryHour: 4 });
}

test('测一测：不认识进待学队列，认识记一次接触并跳过', () => {
  const t0 = ts(2026, 12, 15, 10);
  const st = replay([
    ev('screen_unknown', 'reputation', t0),
    ev('screen_known', 'orientation', t0 + 1000),
  ]);

  const gU = SP.gongciState(st, 'reputation');
  assert.equal(gU.screened, true);
  assert.equal(gU.known, false);
  assert.equal(gU.lastResult, '');
  assert.equal(SP.wordState(st, 'reputation').reps, 0, '不认识本身不算接触');

  const gK = SP.gongciState(st, 'orientation');
  assert.equal(gK.screened, true);
  assert.equal(gK.known, true);
  assert.equal(SP.wordState(st, 'orientation').reps, 1, '「认识」记一次接触');
  assert.equal(SP.wordState(st, 'orientation').lastContactDay, '2026-12-15');

  const screen = SP.gongciScreen(st, { words: ['reputation', 'orientation', 'accommodation'] });
  assert.deepEqual(screen, ['accommodation'], '测过的词不再进测一测');
  assert.deepEqual(SP.gongciLearn(st), ['reputation']);
});

test('测一测：通读接触满 12 次的词不进新词流', () => {
  const t0 = ts(2026, 12, 15, 9);
  const contacts = [];
  for (let i = 0; i < 12; i++) {
    contacts.push({ type: 'contact', w: word, s: i, ts: t0 + i * 1000, day: SP.dayKey(t0, 4) });
  }
  const st = replay(contacts);
  assert.equal(SP.wordState(st, word).reps, 12);
  assert.deepEqual(SP.gongciScreen(st, { words: [word, 'reputation'] }), ['reputation']);
});

test('间隔推进：1→2→4→7→15→30 天，满阶梯转 14 天保温', () => {
  let step = 0;
  let at = ts(2026, 12, 15, 10);
  const expected = [1, 2, 4, 7, 15, 30];
  for (const days of expected) {
    const r = SP.gongciAdvance(step, true, at);
    step = r.step;
    assert.equal(r.due, at + days * DAY);
    assert.equal(step, expected.indexOf(days) + 1);
    at = r.due + 1000;
  }
  const grad = SP.gongciAdvance(step, true, at);
  assert.equal(grad.step, SP.GC_INTERVALS.length, '满阶梯后不再上涨');
  assert.equal(grad.due, at + SP.GRADUATED_INTERVALS[0] * DAY, '转入现有保温 14 天节奏');
  const again = SP.gongciAdvance(grad.step, true, grad.due + 1000);
  assert.equal(again.due, grad.due + 1000 + 14 * DAY);
});

test('挖空作答：答对推进阶梯并记接触，答错重置 1 天且不记接触', () => {
  const day1 = ts(2026, 12, 15, 10);
  const events = [ev('screen_unknown', word, day1)];
  let at = day1;
  // 第一次答对：1 天后
  at = at + 60 * 1000;
  events.push(ev('cloze_correct', word, at));
  let st = replay(events);
  let g = SP.gongciState(st, word);
  assert.equal(g.step, 1);
  assert.equal(g.due, at + 1 * DAY);
  assert.equal(SP.wordState(st, word).reps, 1, '答对记一次接触');

  // 第二天答对：2 天后
  at = g.due + 1000;
  events.push(ev('cloze_correct', word, at));
  st = replay(events);
  g = SP.gongciState(st, word);
  assert.equal(g.step, 2);
  assert.equal(g.due, at + 2 * DAY);
  assert.equal(SP.wordState(st, word).reps, 2);

  // 到期日答错：重置 step 0，1 天后再来，不记接触
  at = g.due + 1000;
  const repsBefore = SP.wordState(st, word).reps;
  events.push(ev('cloze_wrong', word, at));
  st = replay(events);
  g = SP.gongciState(st, word);
  assert.equal(g.step, 0);
  assert.equal(g.lastResult, 'wrong');
  assert.equal(g.due, at + 1 * DAY);
  assert.equal(SP.wordState(st, word).reps, repsBefore, '答错不记接触');
  assert.deepEqual(SP.gongciDue(st, { now: at, boundaryHour: 4 }), [], '重置到 1 天后，当天不再到期');
  assert.deepEqual(SP.gongciDue(st, { now: at + 1 * DAY, boundaryHour: 4 }), [word]);
});

test('到期复习按日粒度判定：昨晚排的到期，今早打开即可复习', () => {
  const day1 = ts(2026, 12, 15, 22);
  const st = replay([
    ev('screen_unknown', word, day1),
    ev('cloze_correct', word, day1 + 60 * 1000),
  ]);
  assert.deepEqual(SP.gongciDue(st, { now: ts(2026, 12, 16, 8), boundaryHour: 4 }), [word],
    '同一自然日早于作答时刻也应到期');
  assert.deepEqual(SP.gongciDue(st, { now: ts(2026, 12, 15, 23), boundaryHour: 4 }), []);
});

test('今日口径：复习 n/N 与填对/填错、新词目标可调', () => {
  const day1 = ts(2026, 12, 15, 10);
  const day2 = ts(2026, 12, 16, 10);
  const st1 = replay([
    ev('gongci_target', null, day1, { to: 20 }),
    ev('screen_unknown', word, day1),
    ev('cloze_correct', word, day1 + 1000),
  ]);
  assert.equal(st1.gongciTarget, 20);
  const t1 = SP.gongciToday(st1, { now: day1, words: [word] });
  assert.equal(t1.target, 20);
  assert.equal(t1.unknown, 1);
  assert.equal(t1.correct, 1);
  assert.equal(t1.reviewTotal, 0, '当天学习轮不算复习');

  const events2 = [
    ev('gongci_target', null, day1, { to: 20 }),
    ev('screen_unknown', word, day1),
    ev('cloze_correct', word, day1 + 1000),
  ];
  const st2a = replay(events2);
  const t2a = SP.gongciToday(st2a, { now: day2, words: [word] });
  assert.equal(t2a.reviewDue, 1);
  assert.equal(t2a.reviewTotal, 1);

  events2.push(ev('cloze_correct', word, day2 + 1000));
  const st2b = replay(events2);
  const t2b = SP.gongciToday(st2b, { now: day2 + 2000, words: [word] });
  assert.equal(t2b.reviewDue, 0);
  assert.equal(t2b.reviewDone, 1);
  assert.equal(t2b.reviewTotal, 1);
  assert.equal(t2b.correct, 1);

  const bad = replay([ev('gongci_target', null, day1, { to: 999 })]);
  assert.equal(bad.gongciTarget, SP.GC_TARGET_MAX, '目标夹在 5–30');
});

test('重放完整阶梯：1→2→4→7→15→30 天后按 14 天保温循环，接触账同步累加', () => {
  const day1 = ts(2026, 12, 15, 10);
  const events = [ev('screen_unknown', word, day1)];
  let at = day1 + 1000;
  const expected = [1, 2, 4, 7, 15, 30];
  for (const days of expected) {
    events.push(ev('cloze_correct', word, at));
    const st = replay(events);
    const g = SP.gongciState(st, word);
    assert.equal(g.due, at + days * DAY);
    at = g.due + 1000;
  }
  events.push(ev('cloze_correct', word, at));
  const st = replay(events);
  const g = SP.gongciState(st, word);
  assert.equal(g.step, SP.GC_INTERVALS.length);
  assert.equal(g.due, at + SP.GRADUATED_INTERVALS[0] * DAY, '满阶梯后转保温 14 天');
  assert.equal(SP.wordState(st, word).reps, 7, '每次答对都进接触账，7 次不同天 = 7 次接触');
  assert.deepEqual(SP.gongciLearn(st), [], '已排期的词不再出现在待学队列');
});

test('同日多次答对只记一次接触', () => {
  const t0 = ts(2026, 12, 15, 10);
  const st = replay([
    ev('screen_unknown', word, t0),
    ev('cloze_correct', word, t0 + 1000),
    ev('cloze_correct', word, t0 + 2000),
  ]);
  assert.equal(SP.wordState(st, word).reps, 1);
  assert.equal(SP.gongciState(st, word).step, 2, '阶梯仍按作答次数推进');
});

test('挖空题面：匹配词形变体；找不到降级为中文释义', () => {
  const q = SP.gongciCloze(word, {
    ex: 'The hotel provided cheap accommodations for travelers.',
    m: 'n. 住处；膳宿',
  });
  assert.equal(q.mode, 'cloze');
  assert.equal(q.text, 'The hotel provided cheap ______ for travelers.');

  const q2 = SP.gongciCloze('study', { ex: 'She studies hard every night.', m: 'v. 学习' });
  assert.equal(q2.mode, 'cloze');
  assert.equal(q2.text, 'She ______ hard every night.');

  const q3 = SP.gongciCloze('reputation', { ex: 'Nothing relevant here.', m: 'n. 名声' });
  assert.equal(q3.mode, 'meaning');
  assert.equal(q3.text, 'n. 名声');
});

test('拼写判定：去空格/不分大小写；差一点只提示不放行', () => {
  assert.deepEqual(SP.gongciCheck('accommodation', '  Accommodation '), { ok: true, empty: false, close: false });
  const close = SP.gongciCheck('accommodation', 'acommodation');
  assert.equal(close.ok, false);
  assert.equal(close.close, true, '少一个 m → 差一点');
  const wrong = SP.gongciCheck('accommodation', 'acomodation');
  assert.equal(wrong.ok, false);
  assert.equal(wrong.close, false);
  assert.equal(SP.gongciCheck('accommodation', '   ').empty, true);
});
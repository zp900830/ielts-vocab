// ShadowPlan 攻词验证层纯函数单测：node --test tests/plan-engine-gongci.test.mjs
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
  const e = Object.assign({ type, w, ts: at, day: SP.dayKey(at, 4) }, extra || {});
  if (w == null) delete e.w;
  e.id = SP.eventId(e);
  return e;
}
function contact(w, s, at) {
  return ev('contact', w, at, { s });
}
function replay(events) {
  return SP.replay(events, { boundaryHour: 4 });
}

test('今日全量词表：按 contact 事件句号集合去重，同一词多句只测一次', () => {
  const t0 = ts(2026, 12, 16, 9);
  const st = replay([
    contact('accommodation', 0, t0),
    contact('reputation', 0, t0 + 100),
    contact('accommodation', 1, t0 + 200),
    contact('orientation', 1, t0 + 300),
    contact('reputation', 1, t0 + 400),
  ]);
  const wordsOf = (s) => s === 1 ? ['accommodation', 'orientation', 'reputation'] : ['accommodation', 'reputation'];
  const t = SP.gongciToday(st, { now: t0 + 500, boundaryHour: 4, wordsOf, allWords: ['accommodation', 'reputation', 'orientation', 'gazette'] });
  assert.equal(t.sentencesDone, 2);
  assert.deepEqual(t.todayWords, ['accommodation', 'reputation', 'orientation']);
  assert.equal(t.totalWords, 3);
  assert.equal(t.screenPending.length, 3);
  assert.equal(t.wordSentCount.reputation, 2);
  // 另一天没有 contact → 今日词表为空，不串账
  const tNext = SP.gongciToday(st, { now: ts(2026, 12, 17, 9), boundaryHour: 4, wordsOf, allWords: ['accommodation'] });
  assert.equal(tNext.sentencesDone, 0);
  assert.equal(tNext.totalWords, 0);
});

test('测一测：认识/不认识入账，跳过已有状态与保温词，真认识率分母只算实测', () => {
  const t0 = ts(2026, 12, 16, 10);
  const ws = ['accommodation', 'reputation', 'orientation', 'gazette', 'steam', 'engine'];
  // orientation 已接触满 12 次（保温）→ 跳过；gazette 已验证认识 → 跳过
  const events = [];
  for (let i = 0; i < 12; i++) events.push(contact('orientation', i, t0 - i * 1000));
  events.push(ev('screen_known', 'gazette', ts(2026, 12, 15, 10)));
  // 今天读完 6 句，覆盖全部 6 个今日词（其中 2 个命中跳过规则）
  ['accommodation', 'reputation', 'steam', 'engine', 'gazette', 'orientation'].forEach((w, i) => events.push(contact(w, i, t0 + i)));
  events.push(ev('screen_known', 'reputation', t0 + 10, { kind: 'one' }));
  events.push(ev('screen_unknown', 'accommodation', t0 + 20, { kind: 'one' }));
  const st = replay(events);
  const wordsOf = (s) => [['accommodation'], ['reputation'], ['steam'], ['engine'], ['gazette'], ['orientation']][s] || [];
  const t = SP.gongciToday(st, { now: t0 + 100, boundaryHour: 4, wordsOf, allWords: ws });
  assert.deepEqual(t.screenKnown, ['reputation']);
  assert.deepEqual(t.screenUnknown, ['accommodation']);
  assert.deepEqual(t.screenPending, ['steam', 'engine']);
  assert.deepEqual(t.skippedKnown, ['gazette']);
  assert.deepEqual(t.skippedBaowen, ['orientation']);
  assert.equal(t.totalWords, 6);
  assert.equal(t.screenTestedCount, 2);
  assert.equal(t.skippedCount, 2);
  assert.equal(t.trueRate, 0.5, '真认识率 = 认识数 / 实测数（1/2），分母不含跳过');
  assert.deepEqual(t.learnQueue, ['accommodation']);
  assert.equal(t.weakCount, 1);
  // 认识的词额外记一次攻词接触（通读 contact 1 次 + 认识 1 次）；不认识本身不记攻词接触
  assert.equal(SP.wordState(st, 'reputation').reps, 2);
  assert.equal(SP.wordState(st, 'accommodation').reps, 1, '只来自今日通读 contact，不认识不额外加账');
});

test('批量与逐个结果等价；撤销上一步恢复词槽、接触账与待测队列', () => {
  const t0 = ts(2026, 12, 16, 10);
  const a = replay([
    ev('screen_known', 'reputation', t0, { kind: 'one' }),
    ev('screen_unknown', 'accommodation', t0 + 1, { kind: 'one' }),
  ]);
  const b = replay([
    ev('screen_known', 'reputation', t0, { kind: 'batch' }),
    ev('screen_unknown', 'accommodation', t0 + 1, { kind: 'batch' }),
  ]);
  assert.equal(SP.wordState(a, 'reputation').reps, SP.wordState(b, 'reputation').reps);
  assert.equal(SP.gongciState(a, 'accommodation').known, SP.gongciState(b, 'accommodation').known);
  assert.deepEqual(SP.gongciLearn(a), SP.gongciLearn(b));

  const events = [ev('screen_known', 'reputation', t0, { kind: 'one' })];
  const st1 = replay(events);
  const t1 = SP.gongciToday(st1, { now: t0 + 10, boundaryHour: 4, words: ['reputation', 'accommodation'] });
  assert.deepEqual(t1.screenPending, ['accommodation'], '认识的词已测完移出待测');
  events.push(ev('screen_undo', 'reputation', t0 + 20, { kind: 'undo' }));
  const st2 = replay(events);
  const t2 = SP.gongciToday(st2, { now: t0 + 30, boundaryHour: 4, words: ['reputation', 'accommodation'] });
  assert.deepEqual(t2.screenPending, ['reputation', 'accommodation'], '撤销后词回到待测');
  assert.equal(SP.wordState(st2, 'reputation').reps, 0, '撤销同时回滚接触账');
  assert.equal(st2.gongci.reputation, undefined, '首次筛选快照也能完整回滚');
});

test('认识词 10% 确定性抽查：同日同词结果一致，跨样本约 10%', () => {
  const day = '2026-12-16';
  let hits = 0;
  for (let i = 0; i < 200; i++) {
    const w = 'word' + i;
    const a = SP.gongciSpotSelected(w, day);
    const b = SP.gongciSpotSelected(w, day);
    assert.equal(a, b);
    if (a) hits++;
  }
  assert.ok(hits >= 8 && hits <= 32, `约 10% 抽查，实际 ${hits}/200`);
});

test('学一学排序：今天首次接触优先，其次今日出现句数多；负荷闸 40 个封顶', () => {
  const t0 = ts(2026, 12, 16, 10);
  const events = [];
  const ws = [];
  for (let i = 0; i < 45; i++) {
    const w = 'w' + i;
    ws.push(w);
    events.push(ev('screen_unknown', w, t0 + i));
  }
  const st = replay(events);
  const t = SP.gongciToday(st, { now: t0 + 100, boundaryHour: 4, words: [], allWords: ws });
  assert.equal(t.learnQueue.length, 40, '每日学/挖上限 40');
  assert.equal(t.learnDeferred, 5);
  const learn = SP.gongciLearn(st, { stats: { firstToday: { w44: 1, w43: 2 }, sentCount: { w43: 5, w42: 2 } } });
  assert.equal(learn[0], 'w43', '今天接触、出现次数多的优先');
  assert.equal(learn[1], 'w44', '今天接触优先于未接触');
  assert.equal(learn[2], 'w42', '未接触里出现句数多优先');
});

test('间隔推进：1→2→4→7→15→30 天，满阶梯转 14 天保温，答错重置 1 天', () => {
  let step = 0;
  let at = ts(2026, 12, 16, 10);
  const expected = [1, 2, 4, 7, 15, 30];
  for (const days of expected) {
    const r = SP.gongciAdvance(step, true, at);
    step = r.step;
    assert.equal(r.due, at + days * DAY);
    at = r.due + 1000;
  }
  const grad = SP.gongciAdvance(step, true, at);
  assert.equal(grad.step, SP.GC_INTERVALS.length);
  assert.equal(grad.due, at + SP.GRADUATED_INTERVALS[0] * DAY, '满阶梯转现有保温 14 天');
  const reset = SP.gongciAdvance(step, false, at);
  assert.equal(reset.step, 0);
  assert.equal(reset.due, at + DAY);

  const day1 = ts(2026, 12, 16, 10);
  const events = [ev('screen_unknown', word, day1), ev('cloze_correct', word, day1 + 1000)];
  let st = replay(events);
  let g = SP.gongciState(st, word);
  assert.equal(g.step, 1);
  assert.equal(g.due, day1 + 1000 + DAY);
  assert.equal(SP.wordState(st, word).reps, 1, '答对记接触');
  const wrongAt = g.due + 1000;
  events.push(ev('cloze_wrong', word, wrongAt));
  st = replay(events);
  g = SP.gongciState(st, word);
  assert.equal(g.step, 0);
  assert.equal(g.lastResult, 'wrong');
  assert.equal(g.due, wrongAt + DAY);
  assert.equal(SP.wordState(st, word).reps, 1, '答错不记接触');
  assert.equal(st.gcDaily[SP.dayKey(wrongAt, 4)].gcWrong[word], 1);
});

test('同日多次答对只记一次接触；重放完整阶梯 7 次不同天累加 7 次', () => {
  const t0 = ts(2026, 12, 16, 10);
  const stSame = replay([
    ev('screen_unknown', word, t0),
    ev('cloze_correct', word, t0 + 1000),
    ev('cloze_correct', word, t0 + 2000),
  ]);
  assert.equal(SP.wordState(stSame, word).reps, 1);
  assert.equal(SP.gongciState(stSame, word).step, 2);

  const events = [ev('screen_unknown', word, t0)];
  let at = t0 + 1000;
  for (const days of [1, 2, 4, 7, 15, 30]) {
    events.push(ev('cloze_correct', word, at));
    const g = SP.gongciState(replay(events), word);
    assert.equal(g.due, at + days * DAY);
    at = g.due + 1000;
  }
  events.push(ev('cloze_correct', word, at));
  const st = replay(events);
  assert.equal(SP.gongciState(st, word).step, SP.GC_INTERVALS.length);
  assert.equal(SP.wordState(st, word).reps, 7);
  assert.deepEqual(SP.gongciLearn(st), []);
});

test('到期复习：日粒度判定、每日 30 个封顶、超量顺延并明示', () => {
  const day1 = ts(2026, 12, 16, 22);
  const st1 = replay([
    ev('screen_unknown', word, day1),
    ev('cloze_correct', word, day1 + 60 * 1000),
  ]);
  assert.deepEqual(SP.gongciDue(st1, { now: ts(2026, 12, 17, 8), boundaryHour: 4 }), [word]);
  assert.deepEqual(SP.gongciDue(st1, { now: ts(2026, 12, 16, 23), boundaryHour: 4 }), []);

  const events = [];
  const ws = [];
  for (let i = 0; i < 35; i++) {
    const w = 'due' + i;
    ws.push(w);
    events.push(ev('screen_unknown', w, day1));
    events.push(ev('cloze_correct', w, day1 + 1000 + i));
  }
  const st2 = replay(events);
  const day2 = ts(2026, 12, 17, 10);
  const t2 = SP.gongciToday(st2, { now: day2, boundaryHour: 4, words: [], allWords: ws });
  assert.equal(t2.reviewAllDue, 35);
  assert.equal(t2.reviewQueue.length, 30);
  assert.equal(t2.reviewDeferred, 5);
  assert.equal(t2.reviewTotal, 30);
  // 完成 30 个复习后，剩余 5 个仍在待复习但顺延为 0（封顶）
  const evDone = events.slice();
  t2.reviewQueue.forEach((w, i) => evDone.push(ev('cloze_correct', w, day2 + i * 1000, { kind: 'review' })));
  const t2done = SP.gongciToday(replay(evDone), { now: day2 + 100000, boundaryHour: 4, words: [], allWords: ws });
  assert.equal(t2done.reviewDone, 30);
  assert.equal(t2done.reviewDue, 0);
  assert.equal(t2done.reviewDeferred, 5);
});

test('到期复习与今日全量测词重叠：只做一次挖空，复习与今日都可计数', () => {
  const day1 = ts(2026, 12, 16, 10);
  const day2 = ts(2026, 12, 17, 10);
  const events = [
    ev('screen_unknown', word, day1),
    ev('cloze_correct', word, day1 + 1000),
    contact(word, 0, day2 + 500),
  ];
  const wordsOf = () => [word];
  const stBefore = replay(events);
  const tBefore = SP.gongciToday(stBefore, { now: day2 + 1000, boundaryHour: 4, wordsOf, allWords: [word] });
  assert.equal(tBefore.reviewDue, 1);
  assert.deepEqual(tBefore.screenPending, [], '到期词由复习轮接手，不重复进测一测');
  events.push(ev('cloze_correct', word, day2 + 2000, { kind: 'review' }));
  const tAfter = SP.gongciToday(replay(events), { now: day2 + 3000, boundaryHour: 4, wordsOf, allWords: [word] });
  assert.equal(tAfter.reviewDue, 0);
  assert.equal(tAfter.reviewDone, 1);
  assert.equal(tAfter.reviewTotal, 1);
  assert.equal(tAfter.screenTestedCount, 1, '今日全量口径同时记为已测');
  assert.deepEqual(tAfter.screenKnown, [word], '复习答对在今天全量里算认识');
  assert.equal(tAfter.totalWords, 1);
  assert.equal(tAfter.screenPending.length, 0);
});

test('暂停 N 天：到期整体顺延、暂停期无到期、提前恢复按实际天数顺延', () => {
  const day1 = ts(2026, 12, 16, 10);
  const day2 = ts(2026, 12, 17, 10);
  const base = [
    ev('screen_unknown', word, day1),
    ev('cloze_correct', word, day1 + 1000),
  ];
  const paused = replay(base.concat([ev('gongci_pause', null, day2, { days: 5 })]));
  const p = SP.gongciPauseState(paused, { now: day2 + 1000, boundaryHour: 4 });
  assert.equal(p.active, true);
  assert.equal(p.leftDays, 5);
  assert.deepEqual(SP.gongciDue(paused, { now: day2 + 1000, boundaryHour: 4 }), [], '暂停期间不产生复习债');
  const tPaused = SP.gongciToday(paused, { now: day2 + 1000, boundaryHour: 4, words: [], allWords: [word] });
  assert.equal(tPaused.paused, true);
  assert.equal(tPaused.reviewDue, 0);
  assert.deepEqual(SP.gongciDue(paused, { now: ts(2026, 12, 21, 10), boundaryHour: 4 }), [], '第 5 天仍在暂停中');
  assert.deepEqual(SP.gongciDue(paused, { now: ts(2026, 12, 22, 10), boundaryHour: 4 }), [word], '暂停结束后到期日顺延 5 天');

  const early = replay(base.concat([
    ev('gongci_pause', null, day2, { days: 5 }),
    ev('gongci_resume', null, ts(2026, 12, 18, 10)),
  ]));
  assert.equal(SP.gongciPauseState(early, { now: ts(2026, 12, 18, 12), boundaryHour: 4 }).active, false);
  assert.deepEqual(SP.gongciDue(early, { now: ts(2026, 12, 19, 10), boundaryHour: 4 }), [word], '提前恢复只顺延实际 2 天');
});

test('连错 3 次降频：标 leech、改为 2 天后再来；申诉恢复原间隔并记为已验证', () => {
  const t0 = ts(2026, 12, 16, 10);
  const events = [ev('screen_unknown', word, t0)];
  let at = t0 + 1000;
  events.push(ev('cloze_wrong', word, at));
  at = at + DAY;
  events.push(ev('cloze_wrong', word, at));
  at = at + DAY;
  events.push(ev('cloze_wrong', word, at));
  let st = replay(events);
  let g = SP.gongciState(st, word);
  assert.equal(g.wrongStreak, 3);
  assert.equal(g.leech, true);
  assert.equal(g.due, at + 2 * DAY, '连错 3 次降频为 2 天后');
  assert.equal(SP.gongciIsWeak(st, word), true);

  const fine = replay([
    ev('screen_unknown', 'reputation', t0),
    ev('cloze_wrong', 'reputation', t0 + 1000),
  ]);
  const before = SP.gongciState(fine, 'reputation').appealPrev;
  assert.ok(before, '答错时保存申诉前快照');
  const after = replay([
    ev('screen_unknown', 'reputation', t0),
    ev('cloze_wrong', 'reputation', t0 + 1000),
    ev('cloze_appeal', 'reputation', t0 + 2000),
  ]);
  const ga = SP.gongciState(after, 'reputation');
  assert.equal(ga.known, true);
  assert.equal(ga.weak, false);
  assert.equal(ga.lastResult, before.lastResult, '申诉不推进间隔，恢复答错前状态');
  assert.equal(SP.gongciIsWeak(after, 'reputation'), false);
  assert.equal(SP.wordState(after, 'reputation').reps, 1, '申诉记为认识，进接触账一次');
});

test('周留存复测：抽 7 天前攻过的词、最多 20 个；只度量不改间隔与接触账', () => {
  const day1 = ts(2026, 12, 9, 10);
  const events = [];
  const ws = [];
  for (let i = 0; i < 25; i++) {
    const w = 'week' + i;
    ws.push(w);
    events.push(ev('screen_unknown', w, day1 + i));
    events.push(ev('cloze_wrong', w, day1 + 1000 + i));
  }
  const st = replay(events);
  const now = day1 + 8 * DAY;
  const list = SP.gongciWeekly(st, { now, boundaryHour: 4 });
  assert.equal(list.length, 20, '每周最多 20 个');
  const w = list[0];
  const gBefore = SP.gongciState(st, w);
  const repsBefore = SP.wordState(st, w).reps;
  const evAfter = events.concat([ev('cloze_correct', w, now + 1000, { kind: 'weekly' })]);
  const st2 = replay(evAfter);
  const gAfter = SP.gongciState(st2, w);
  assert.equal(gAfter.step, gBefore.step);
  assert.equal(gAfter.due, gBefore.due);
  assert.equal(SP.wordState(st2, w).reps, repsBefore);
  assert.equal(Object.keys(st2.gcWeekly[SP.weekKey(SP.dayKey(now, 4))]).length, 1);
  assert.equal(SP.gongciWeekly(st2, { now: now + 2000, boundaryHour: 4 }).length, 19, '本周已测词不再重复抽');
});

test('统计三档互斥且和 = total；真认识率、薄弱词数由 replay 派生', () => {
  const t0 = ts(2026, 12, 16, 10);
  const ws = ['a', 'b', 'c', 'd', 'e'];
  const st = replay([
    ev('screen_known', 'a', t0),
    ev('screen_unknown', 'b', t0 + 1),
    ev('screen_unknown', 'c', t0 + 2),
    ev('cloze_wrong', 'c', t0 + 3),
    contact('d', 0, t0 - 1000),
    contact('e', 1, t0 - 1000),
  ]);
  const tiers = SP.gongciTiers(st, ws);
  assert.equal(tiers.total, 5);
  assert.equal(tiers.verified, 1, 'a 已验证认识');
  assert.equal(tiers.weak, 2, 'b 不认识 + c 答错 = 薄弱');
  assert.equal(tiers.passed, 2, 'd/e 已过完未验证');
  assert.equal(tiers.passed + tiers.verified + tiers.weak, tiers.total);
  assert.equal(tiers.passedTouched, 2);
  assert.equal(tiers.untouched, 0);
});

test('原句挖空：用实际词形挖空，接受原形/实际形式/英美变体/连字符空格等价', () => {
  const raw = 'The [[accommodation:accommodations]] near campus are cheap.';
  const q = SP.gongciClozeSentence('accommodation', raw, '校园附近的住宿很便宜。');
  assert.equal(q.mode, 'cloze');
  assert.equal(q.matched, 'accommodations');
  assert.equal(q.form, 'accommodations');
  assert.ok(q.forms.includes('accommodations'));
  assert.ok(q.text.includes('______'));
  assert.ok(!/accommodations/i.test(q.text), '原句目标词实际形式被挖掉');
  assert.equal(q.source, 'The accommodations near campus are cheap.');
  assert.equal(q.zh, '校园附近的住宿很便宜。');
  assert.equal(SP.gongciCheckWord('accommodation', q.forms, '  Accommodations ').ok, true);
  assert.equal(SP.gongciCheckWord('accommodation', q.forms, 'accommodation').ok, true);

  assert.equal(SP.gongciCheckWord('color', ['color'], 'colour').ok, true, '英美变体');
  assert.equal(SP.gongciCheckWord('color', ['color'], 'COLOR').ok, true);
  assert.equal(SP.gongciCheckWord('wellknown', ['well-known'], 'well known').ok, true, '连字符与空格等价');
  const close = SP.gongciCheckWord('accommodation', ['accommodations'], 'acommodation');
  assert.equal(close.ok, false);
  assert.equal(close.close, true, '差一点只提示不放行');
  assert.equal(SP.gongciCheckWord('accommodation', ['accommodations'], '   ').empty, true);

  // 找不到目标词原形时降级为中文释义
  const q2 = SP.gongciCloze('reputation', { ex: 'Nothing relevant here.', m: 'n. 名声' });
  assert.equal(q2.mode, 'meaning');
  assert.equal(q2.text, 'n. 名声');
});

test('记忆模式薄弱词加权优先；刷句模式 linear 顺序不变', () => {
  const t0 = ts(2026, 12, 16, 10);
  const st = replay([ev('screen_unknown', 'b', t0)]);
  const wordsOf = (i) => i === 0 ? ['a'] : ['b'];
  const mem = SP.assemble(st, {
    now: t0 + 1000, totalSents: 2, wordsOf, todayMinutes: 0.5, boundaryHour: 4,
  });
  assert.equal(mem.queue.length, 1, '预算只够 1 句');
  assert.equal(mem.queue[0].i, 1, '含薄弱词的句子优先');
  const lin = SP.assemble(st, {
    now: t0 + 1000, totalSents: 2, wordsOf, todayMinutes: 0.5, boundaryHour: 4, linear: true,
  });
  assert.deepEqual(lin.queue.map((q) => q.i), [0, 1], '刷句模式连续不跳句，不改顺序');
});

/* ---------------- 攻词修正 v2：认义优先 / 词价值分档 / 跳过与不学 ---------------- */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VOCAB_REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/vocab.json'), 'utf8'));
const TIERS_REAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/word-tiers.json'), 'utf8'));
const ALL_REAL = Object.keys(VOCAB_REAL);
const tierReal = (w) => TIERS_REAL[w] || 'rec';

test('词价值分档文件：3245 词恰好各出现一次，三档互斥、可审阅', () => {
  const tierKeys = Object.keys(TIERS_REAL);
  assert.equal(ALL_REAL.length, 3245);
  assert.equal(tierKeys.length, 3245, '不能多词或少词');
  for (const w of ALL_REAL) assert.ok(Object.prototype.hasOwnProperty.call(TIERS_REAL, w), `缺少分档：${w}`);
  const cnt = { prod: 0, rec: 0, low: 0 };
  for (const w of tierKeys) {
    const t = TIERS_REAL[w];
    assert.ok(t === 'prod' || t === 'rec' || t === 'low', `${w} 分档非法：${t}`);
    cnt[t]++;
  }
  assert.equal(cnt.prod + cnt.rec + cnt.low, 3245);
  // 与规则文档口径一致（prod=1228 / rec=1983 / low=34）
  assert.deepEqual(cnt, { prod: 1228, rec: 1983, low: 34 });
  // 用户点名的马车/三轮车类在低价值档，且不在产出档
  for (const w of ['carriage', 'wagon', 'pedicab']) assert.equal(TIERS_REAL[w], 'low');
  // 每档可审阅：规则要求拿不准默认认读；认读档必须占多数
  assert.ok(cnt.rec > cnt.prod && cnt.low < cnt.rec);
});

test('认义题：用今日原句义项、同词性同档、近义/另一义项/低价值不做干扰项；不足降级自评', () => {
  const pool = {
    target: { m: 'n. 拥堵；拥挤', note: '' },
    syn: { m: 'n. 堵塞', note: '同义词：target' },
    syn2: { m: 'n. 阻塞', note: '同义词：target' },
    overlap: { m: 'n. 拥挤' },
    vpos: { m: 'v. 拥堵' },
    d1: { m: 'n. 苹果' }, d2: { m: 'n. 桌子' }, d3: { m: 'n. 石头' }, d4: { m: 'n. 河流' },
    low1: { m: 'n. 木桶' },
  };
  const td = (w) => (w === 'low1' ? 'low' : 'rec');
  const q = SP.gongciMeaningQuestion('target', pool.target, pool, { zh: '早高峰交通拥堵非常严重。', day: '2026-12-16', tierOf: td });
  assert.equal(q.mode, 'meaning');
  assert.equal(q.options.length, 4);
  assert.equal(q.pos, 'n.');
  assert.equal(q.options[q.answerIndex].sense, '拥堵', '正确项是今日原句里“拥堵”的义项，不是“拥挤”');
  const wrongTexts = q.options.filter((o) => !o.correct).map((o) => o.sense);
  assert.ok(!wrongTexts.includes('堵塞'), '同义词不能做干扰项');
  assert.ok(!wrongTexts.includes('阻塞'), '同义词不能做干扰项');
  assert.ok(!wrongTexts.includes('拥挤'), '该词另一成立义项不能做干扰项');
  assert.ok(!wrongTexts.includes('木桶'), '低价值词不做干扰项');
  assert.ok(!q.options.some((o) => /^v\./.test(o.text)), '同词性才做干扰项');
  // 同一天同词确定性一致
  const q2 = SP.gongciMeaningQuestion('target', pool.target, pool, { zh: '早高峰交通拥堵非常严重。', day: '2026-12-16', tierOf: td });
  assert.deepEqual(q.options.map((o) => o.text), q2.options.map((o) => o.text));
  assert.equal(q.answerIndex, q2.answerIndex);
  // 只有 2 个无歧义干扰项 → 降级自评，不硬凑
  const thin = { target: pool.target, syn: pool.syn, overlap: pool.overlap, d1: pool.d1, d2: pool.d2 };
  const q3 = SP.gongciMeaningQuestion('target', pool.target, thin, { zh: '早高峰交通拥堵非常严重。', day: '2026-12-16', tierOf: td });
  assert.equal(q3.mode, 'self');
  assert.equal(q3.reason, 'insufficient-unambiguous-options');
  // 无词性 / 无释义也不硬出选择题
  assert.equal(SP.gongciMeaningQuestion('x', { m: '' }, pool, {}).mode, 'self');
  assert.equal(SP.gongciMeaningQuestion('x', { m: '拥堵' }, pool, {}).mode, 'self');
});

test('拼写跳过不记不认识、不改状态间隔，也不进真认识率分母；历史拼写误判追加纠偏不猜结果', () => {
  const t0 = ts(2026, 12, 16, 10);
  const base = [
    contact('accommodation', 0, t0),
    contact('reputation', 0, t0 + 1),
    contact('gazette', 0, t0 + 2),
    ev('screen_unknown', 'accommodation', t0 + 3, { kind: 'one', mode: 'meaning' }),
    ev('screen_unknown', 'reputation', t0 + 4, { kind: 'one', mode: 'meaning' }),
    ev('screen_known', 'gazette', t0 + 5, { kind: 'one' }),
  ];
  const before = replay(base);
  // 学一学拼写没对上：只追加 gongci_skip(kind=cloze, spelling=1)
  const after = replay(base.concat([ev('gongci_skip', 'accommodation', t0 + 6, { kind: 'cloze', spelling: 1, mode: 'typing' })]));
  assert.deepEqual(after.gongci.accommodation, before.gongci.accommodation, '拼错不写任何 gongci 状态（不记认识/不认识/薄弱）');
  const wordsOf = () => ['accommodation', 'reputation', 'gazette'];
  const t = SP.gongciToday(after, { now: t0 + 10, boundaryHour: 4, wordsOf, allWords: ['accommodation', 'reputation', 'gazette'], tierOf: tierReal });
  assert.deepEqual(t.screenUnknown, ['accommodation', 'reputation']);
  assert.deepEqual(t.screenKnown, ['gazette']);
  assert.equal(t.trueRate, 1 / 3, '分母只算实测认义 3 词，拼写跳过不另算不认识');
  assert.equal(t.skippedIncomplete.includes('accommodation'), true);
  assert.equal(t.learnQueue.includes('accommodation'), false, '验证环节跳过：今日移除');

  // 历史纠偏：旧版无 mode 的 spot_fail / 非 weekly cloze_wrong 且为最后状态 → 追加 rectify；真实不认识与新版事件不动
  const legacyEvents = [
    ev('screen_unknown', 'accommodation', t0 - 5000, { kind: 'spot_fail' }),
    ev('cloze_wrong', 'reputation', t0 - 4000, { kind: 'learn' }),
    ev('screen_unknown', 'gazette', t0 - 3000, { kind: 'one' }),
    ev('screen_unknown', 'accommodation', t0 - 2000, { kind: 'spot_fail', mode: 'meaning' }),
  ];
  const fixes = SP.gongciLegacyRectifications(legacyEvents, { boundaryHour: 4 });
  assert.deepEqual(fixes.map((f) => f.w), ['reputation'], 'accommodation 最后一条已是新版带 mode，不再纠偏');
  assert.equal(fixes[0].type, 'gongci_rectify');
  assert.equal(fixes[0].kind, 'legacy-spelling');
  assert.equal(fixes[0].to, 'unverified');
  assert.ok(fixes[0].src, '带原事件 id 可追溯');
  const audit = SP.gongciLegacyAudit(legacyEvents.concat(fixes));
  assert.equal(audit.clozeWrong, 1);
  assert.deepEqual(audit.corrected, ['reputation']);
  const fixedState = replay(legacyEvents.concat(fixes));
  assert.equal(fixedState.gongci.reputation, undefined, '不猜认识/不认识：重置为未验证待认义复测');
  assert.equal(fixedState.gongci.accommodation.weak, true, '新版带 mode 的抽查失败保持薄弱');
  // 历史事件本身一条没删
  assert.equal(legacyEvents.length, 4);
});

test('跳过语义：学一学一次移队尾、再次顺延明天；复习跳过明天再现；不卡进度', () => {
  const t0 = ts(2026, 12, 16, 10);
  const base = [
    contact('accommodation', 0, t0), contact('reputation', 0, t0 + 1),
    ev('screen_unknown', 'accommodation', t0 + 2, { kind: 'one', mode: 'meaning' }),
    ev('screen_unknown', 'reputation', t0 + 3, { kind: 'one', mode: 'meaning' }),
  ];
  const wordsOf = () => ['accommodation', 'reputation'];
  const st0 = replay(base);
  const t0info = SP.gongciToday(st0, { now: t0 + 10, boundaryHour: 4, wordsOf, allWords: ['accommodation', 'reputation'], tierOf: tierReal });
  assert.deepEqual(t0info.learnQueue, ['accommodation', 'reputation']);
  // 第一次跳过 accommodation → 仍可在今日队列，但排到未跳过的 reputation 后面
  const st1 = replay(base.concat([ev('gongci_skip', 'accommodation', t0 + 20, { kind: 'learn' })]));
  const t1 = SP.gongciToday(st1, { now: t0 + 21, boundaryHour: 4, wordsOf, allWords: ['accommodation', 'reputation'], tierOf: tierReal });
  assert.deepEqual(t1.learnQueue, ['reputation', 'accommodation'], '跳过一次移今日队尾');
  assert.deepEqual(t1.learnSkipOnce, ['accommodation']);
  assert.equal(t1.learnDeferredSkipWords.length, 0, '一次跳过不顺延明天');
  // 第二次跳过 accommodation → 今日队列移除、顺延明天、完成页报未完成
  const st2 = replay(base.concat([
    ev('gongci_skip', 'accommodation', t0 + 20, { kind: 'learn' }),
    ev('gongci_skip', 'accommodation', t0 + 30, { kind: 'learn' }),
  ]));
  const t2 = SP.gongciToday(st2, { now: t0 + 31, boundaryHour: 4, wordsOf, allWords: ['accommodation', 'reputation'], tierOf: tierReal });
  assert.deepEqual(t2.learnQueue, ['reputation'], '今日不再出现，不卡进度');
  assert.deepEqual(t2.learnDeferredSkipWords, ['accommodation']);
  assert.ok(t2.skippedIncomplete.includes('accommodation'));
  const tm2 = SP.gongciToday(st2, { now: t0 + DAY, boundaryHour: 4, wordsOf: () => [], allWords: ['accommodation', 'reputation'], tierOf: tierReal });
  assert.ok(tm2.learnQueue.includes('accommodation'), '顺延到明天重新进学一学');

  // 复习跳过：今日移除、到期日不变，明天继续出现
  const y = t0 - DAY;
  const revBase = [
    ev('screen_unknown', 'accommodation', y, { kind: 'one' }),
    ev('cloze_correct', 'accommodation', y + 100, { kind: 'learn', mode: 'meaning' }),
    contact('accommodation', 1, t0),
  ];
  const stR = replay(revBase);
  const rqBefore = SP.gongciToday(stR, { now: t0 + 10, boundaryHour: 4, wordsOf: () => ['accommodation'], allWords: ['accommodation'], tierOf: tierReal });
  assert.deepEqual(rqBefore.reviewQueue, ['accommodation']);
  const dueBefore = stR.gongci.accommodation.due;
  const stRS = replay(revBase.concat([ev('gongci_skip', 'accommodation', t0 + 20, { kind: 'review' })]));
  assert.equal(stRS.gongci.accommodation.due, dueBefore, '跳到不改到期日/间隔');
  assert.equal(stRS.gongci.accommodation.step, stR.gongci.accommodation.step);
  assert.equal(stRS.gongci.accommodation.lastResult, stR.gongci.accommodation.lastResult);
  const rqSkip = SP.gongciToday(stRS, { now: t0 + 21, boundaryHour: 4, wordsOf: () => ['accommodation'], allWords: ['accommodation'], tierOf: tierReal });
  assert.deepEqual(rqSkip.reviewQueue, [], '今日复习队列移除');
  assert.deepEqual(rqSkip.reviewSkipped, ['accommodation']);
  const rqNext = SP.gongciToday(stRS, { now: t0 + DAY + 10, boundaryHour: 4, wordsOf: () => [], allWords: ['accommodation'], tierOf: tierReal });
  assert.deepEqual(rqNext.reviewQueue, ['accommodation'], '明天仍会出现');
});

test('不学（gongci_exclude）全链路生效：测/学/复习/薄弱/记忆加权/保温排句/统计；可撤销；刷句不复活', () => {
  const t0 = ts(2026, 12, 16, 10);
  const ws = ['accommodation', 'reputation'];
  const base = [
    contact('accommodation', 0, t0),
    contact('reputation', 0, t0 + 1),
    ev('screen_unknown', 'accommodation', t0 + 2, { kind: 'one', mode: 'meaning' }),
  ];
  const stEx = replay(base.concat([
    ev('gongci_exclude', 'accommodation', t0 + 5, { kind: 'learn' }),
    ev('gongci_exclude', 'reputation', t0 + 6, { kind: 'screen' }),
  ]));
  assert.equal(SP.gongciIsWeak(stEx, 'accommodation', { tierOf: tierReal }), false, '已排除不算薄弱');
  assert.equal(SP.gongciIsWeak(stEx, 'reputation', { tierOf: tierReal }), false);
  const tEx = SP.gongciToday(stEx, { now: t0 + 10, boundaryHour: 4, wordsOf: () => ws, allWords: ws, tierOf: tierReal });
  assert.deepEqual(tEx.screenPending, []);
  assert.deepEqual(tEx.learnQueue, []);
  assert.deepEqual(tEx.reviewQueue, []);
  assert.equal(tEx.dueTomorrow, 0);
  assert.equal(tEx.trueRate, null, '只剩已排除词时没有真认识率分母');
  assert.equal(tEx.excludedCount, 2);
  assert.ok(tEx.excludedAll.includes('accommodation') && tEx.excludedAll.includes('reputation'));
  // 到期复习/周二回访过滤
  assert.deepEqual(SP.gongciDue(stEx, { now: t0 + 10, boundaryHour: 4, allWords: ws, tierOf: tierReal }), []);
  const nextWeek = t0 + 7 * DAY;
  assert.ok(!SP.gongciWeekly(stEx, { now: nextWeek, boundaryHour: 4, allWords: ws, tierOf: tierReal }).includes('accommodation'));
  // 刷句再次接触（哪怕接触 12 次成保温）也不驱动新排句；记忆模式不因它加权选句
  const extraContacts = [];
  for (let i = 0; i < 12; i++) extraContacts.push(contact('accommodation', 1, t0 + 100 + i));
  const stBrush = replay(base.concat([
    ev('gongci_exclude', 'accommodation', t0 + 5, { kind: 'learn' }),
    ev('gongci_exclude', 'reputation', t0 + 6, { kind: 'screen' }),
  ]).concat(extraContacts));
  const tBrush = SP.gongciToday(stBrush, { now: t0 + 200, boundaryHour: 4, wordsOf: (s) => s === 1 ? ['accommodation'] : ws, allWords: ws, tierOf: tierReal });
  assert.deepEqual(tBrush.screenPending, [], '刷句接触不复活攻词队列');
  assert.deepEqual(tBrush.learnQueue, []);
  assert.deepEqual(tBrush.reviewQueue, []);
  const assembled = SP.assemble(stBrush, {
    now: t0 + 200, totalSents: 2, todayMinutes: 1, boundaryHour: 4,
    wordsOf: (i) => i === 0 ? ['reputation'] : ['accommodation'],
  });
  assert.deepEqual(assembled.queue.map((q) => q.i), [], '已排除词不单独为它排句（含保温回访）');
  // 批量测一测里已排除词不进真认识率分母
  const stBatch = replay(base.concat([
    ev('screen_known', 'reputation', t0 + 7, { kind: 'batch' }),
    ev('gongci_exclude', 'accommodation', t0 + 8, { kind: 'batch' }),
  ]));
  const tb = SP.gongciToday(stBatch, { now: t0 + 10, boundaryHour: 4, wordsOf: () => ws, allWords: ws, tierOf: tierReal });
  assert.equal(tb.trueRate, 1, '分母只含实测的 reputation');
  assert.deepEqual(tb.screenUnknown, []);
  // 撤销：恢复原状态，回到正常排队
  const stInc = replay(base.concat([
    ev('screen_unknown', 'accommodation', t0 + 2, { kind: 'one', mode: 'meaning' }),
    ev('gongci_exclude', 'accommodation', t0 + 5, { kind: 'learn' }),
    ev('gongci_include', 'accommodation', t0 + 30, { kind: 'undo' }),
  ]));
  assert.equal(!!stInc.gongci.accommodation.excluded, false);
  assert.equal(stInc.gongci.accommodation.weak, true, '撤销后恢复原薄弱状态');
  const tInc = SP.gongciToday(stInc, { now: t0 + 31, boundaryHour: 4, wordsOf: () => ws, allWords: ws, tierOf: tierReal });
  assert.ok(tInc.learnQueue.includes('accommodation'), '撤销后恢复正常排队');
  // 不学事件幂等：重复同一事件 id 只 replay 一次
  const exEv = ev('gongci_exclude', 'accommodation', t0 + 5, { kind: 'learn' });
  const stDup = SP.replay(base.concat([exEv, exEv]), { boundaryHour: 4 });
  assert.equal(stDup.gongci.accommodation.excluded, true);
});

test('低价值词默认不进学一学/复习，不占 30 复习封顶与 >40 分批名额；手动加入可覆盖', () => {
  const t0 = ts(2026, 12, 16, 10);
  // 构造 35 个到期词 + 1 个低价值到期词：低价值不能占 30 封顶名额
  const many = [];
  for (let i = 0; i < 35; i++) many.push('w' + i);
  const allWords = many.concat(['carriage', 'wagon']);
  const evs = [];
  for (const w of many) {
    evs.push(ev('screen_unknown', w, t0 - DAY, { kind: 'one' }));
    evs.push(ev('cloze_correct', w, t0 - DAY + 1, { kind: 'learn', mode: 'meaning' }));
  }
  for (const w of ['carriage', 'wagon']) {
    evs.push(ev('screen_unknown', w, t0 - DAY, { kind: 'one' }));
    evs.push(ev('cloze_correct', w, t0 - DAY + 1, { kind: 'learn', mode: 'meaning' }));
  }
  const tierOf = (w) => (w === 'carriage' || w === 'wagon' ? 'low' : 'rec');
  const st = replay(evs);
  const t = SP.gongciToday(st, { now: t0 + 10, boundaryHour: 4, wordsOf: () => [], allWords, tierOf });
  assert.equal(t.reviewQueue.length, 30, '每日复习封顶 30 不变，且全是有价值的词');
  assert.ok(!t.reviewQueue.includes('carriage') && !t.reviewQueue.includes('wagon'));
  assert.ok(!t.learnQueue.includes('carriage'));
  assert.deepEqual(t.dueTomorrow, 0, '存量低价值词自动从明日到期复习移除');
  assert.ok(t.lowValueAutoRemoved.includes('carriage') && t.lowValueAutoRemoved.includes('wagon'));
  const lowWord = SP.gongciWeekly(st, { now: t0 + 7 * DAY, boundaryHour: 4, allWords, tierOf });
  assert.ok(!lowWord.includes('carriage'));
  // 40 批闸：36 个不认识 + 低价值词，低价值不占分批名额
  const evs2 = [];
  for (let i = 0; i < 36; i++) evs2.push(ev('screen_unknown', 'w' + i, t0 + i, { kind: 'one', mode: 'meaning' }));
  evs2.push(ev('screen_unknown', 'carriage', t0 + 100, { kind: 'one', mode: 'meaning' }));
  const st2 = replay(evs2);
  const all2 = many.slice(0, 36).concat(['carriage']);
  const wordsOf = () => all2;
  const t2 = SP.gongciToday(st2, { now: t0 + 200, boundaryHour: 4, wordsOf, allWords: all2, tierOf });
  assert.equal(t2.learnQueue.length, 36, '低价值不占 40 分批名额（未超上限）');
  assert.ok(!t2.learnQueue.includes('carriage'));
  // 手动 gongci_add 覆盖：低价值进入学一学
  const stAdd = replay(evs2.concat([ev('gongci_add', 'carriage', t0 + 150)]));
  const tAdd = SP.gongciToday(stAdd, { now: t0 + 200, boundaryHour: 4, wordsOf, allWords: all2, tierOf });
  assert.ok(tAdd.learnQueue.includes('carriage'), '手动加入攻词视为明确意图，可覆盖低价值默认');
  assert.equal(stAdd.gongci.carriage.explicit, true);
  // 学一学排序：产出词 → 认读词
  const stOrd = replay([
    ev('screen_unknown', 'r1', t0 + 1, { kind: 'one', mode: 'meaning' }),
    ev('screen_unknown', 'p1', t0 + 2, { kind: 'one', mode: 'meaning' }),
    ev('screen_unknown', 'r2', t0 + 3, { kind: 'one', mode: 'meaning' }),
  ]);
  const tierOrd = (w) => (w.startsWith('p') ? 'prod' : 'rec');
  const allOrd = ['r1', 'p1', 'r2'];
  const tOrd = SP.gongciToday(stOrd, { now: t0 + 10, boundaryHour: 4, wordsOf: () => allOrd, allWords: allOrd, tierOf: tierOrd });
  assert.equal(tOrd.learnQueue[0], 'p1', '产出词排在认读词前');
  assert.deepEqual(tOrd.learnQueue.slice(1).sort(), ['r1', 'r2']);
});

test('真认识率口径与完成页账本恒等式：低价值/已排除/跳过不进分母，存量低价值与已排除明日自动移除', () => {
  const t0 = ts(2026, 12, 16, 10);
  const all = ['a', 'b', 'c', 'd', 'low1', 'ex1'];
  const tierOf = (w) => (w === 'low1' ? 'low' : 'rec');
  const events = [
    // 今天 6 个词都有 contact
    ...all.map((w, i) => contact(w, i, t0 + i)),
    // a 认识、b 不认识、c 跳过、d 已验证认识（昨天/今天？今天实测前已验证会跳过实测）；low1 低价值跳过；ex1 不学
    ev('screen_known', 'a', t0 + 20, { kind: 'one' }),
    ev('screen_unknown', 'b', t0 + 21, { kind: 'one', mode: 'meaning' }),
    ev('gongci_skip', 'c', t0 + 22, { kind: 'screen' }),
    ev('screen_known', 'd', t0 - DAY, { kind: 'one' }),
    ev('gongci_exclude', 'ex1', t0 + 23, { kind: 'screen' }),
  ];
  const wordsOf = (s) => [all[s]].filter(Boolean);
  const st = replay(events);
  const t = SP.gongciToday(st, { now: t0 + 30, boundaryHour: 4, wordsOf, allWords: all, tierOf });
  assert.equal(t.totalWords, 6);
  assert.equal(t.lowValueCount, 1);
  assert.equal(t.excludedCount, 1);
  assert.equal(t.screenTestedCount, 2, '实测 = 认识 a + 不认识 b；不含跳过 c、已验证未到期的 d、低价值、已排除');
  assert.equal(t.screenKnownCount, 1);
  assert.equal(t.screenUnknownCount, 1);
  assert.equal(t.trueRate, 0.5);
  assert.equal(t.totalWords, t.screenTestedCount + t.skippedCount + t.lowValueCount + t.excludedCount,
    '全量 = 实测 + 跳过 + 低价值 + 已排除');
  // 存量：昨天已验证/已学过的低价值词与已排除词，今天之前的状态不能进明日到期
  const y = t0 - DAY;
  const legacy = [
    ev('screen_unknown', 'low1', y, { kind: 'one' }),
    ev('cloze_correct', 'low1', y + 1, { kind: 'learn', mode: 'meaning' }),
    ev('screen_unknown', 'ex1', y, { kind: 'one' }),
    ev('cloze_correct', 'ex1', y + 1, { kind: 'learn', mode: 'meaning' }),
    ev('screen_unknown', 'b', y, { kind: 'one' }),
    ev('cloze_correct', 'b', y + 1, { kind: 'learn', mode: 'meaning' }),
    ev('gongci_exclude', 'ex1', t0 + 5, { kind: 'screen' }),
  ];
  const stLegacy = replay(legacy);
  const tLegacy = SP.gongciToday(stLegacy, { now: t0 + 30, boundaryHour: 4, wordsOf: () => [], allWords: all, tierOf });
  assert.deepEqual(tLegacy.reviewQueue, ['b'], '只保留有价值的 b；已排除 ex1 与低价值 low1 自动移除');
  assert.ok(tLegacy.lowValueAutoRemoved.includes('low1'));
  assert.ok(tLegacy.excludedAll.includes('ex1'));
  assert.equal(tLegacy.dueTomorrow, 0, 'b 今天到期、今天清掉，不再计入明日到期');
  // 两套口径各自求和 = 全量
  const stStatus = replay(events);
  const status = SP.gongciStatus(stStatus, all, { tierOf });
  const vals = SP.gongciValueTiers(all, { tierOf });
  assert.equal(status.excluded + status.weak + status.verified + status.passed + status.untouched, all.length);
  assert.equal(vals.prod + vals.rec + vals.low, all.length);
  assert.equal(status.excluded, 1);
  assert.equal(status.weak, 1, 'b 不认识且未验证 → 薄弱');
  assert.equal(status.verified, 2, 'a、d 已验证认识');
  assert.equal(status.passed, 2, 'low1、c 有通读接触但未验证 → 已过完未验证');
  assert.equal(status.untouched, 0, '六个词都已有通读接触');
});

test('真实词库价值三档与状态五类各自求和 3245 且互斥优先级固定', () => {
  const vals = SP.gongciValueTiers(ALL_REAL, { tierOf: tierReal });
  assert.deepEqual({ prod: vals.prod, rec: vals.rec, low: vals.low, total: vals.total }, { prod: 1228, rec: 1983, low: 34, total: 3245 });
  assert.equal(vals.prod + vals.rec + vals.low, 3245);
  const st = SP.replay([], { boundaryHour: 4 });
  const s0 = SP.gongciStatus(st, ALL_REAL, { tierOf: tierReal });
  assert.deepEqual({ excluded: s0.excluded, weak: s0.weak, verified: s0.verified, passed: s0.passed, untouched: s0.untouched },
    { excluded: 0, weak: 0, verified: 0, passed: 0, untouched: 3245 });
  // 优先级：已排除 > 薄弱 > 已验证认识 > 已过完未验证 > 未接触
  const w1 = ALL_REAL.find((w) => TIERS_REAL[w] === 'rec');
  const w2 = ALL_REAL.find((w) => TIERS_REAL[w] === 'rec' && w !== w1);
  const t0 = ts(2026, 12, 16, 10);
  const st2 = SP.replay([
    ev('screen_unknown', w1, t0, { kind: 'batch' }),
    ev('screen_known', w2, t0 + 1, { kind: 'batch' }),
  ], { boundaryHour: 4 });
  const s2 = SP.gongciStatus(st2, ALL_REAL, { tierOf: tierReal });
  assert.equal(s2.excluded + s2.weak + s2.verified + s2.passed + s2.untouched, 3245);
  assert.equal(s2.weak, 1);
  assert.equal(s2.verified, 1);
  assert.equal(s2.untouched, 3243);
  // 排除优先于薄弱/已验证
  const st3 = SP.replay([
    ev('screen_unknown', w1, t0, { kind: 'batch' }),
    ev('screen_known', w2, t0 + 1, { kind: 'batch' }),
    ev('gongci_exclude', w1, t0 + 2, { kind: 'batch' }),
    ev('gongci_exclude', w2, t0 + 3, { kind: 'batch' }),
  ], { boundaryHour: 4 });
  const s3 = SP.gongciStatus(st3, ALL_REAL, { tierOf: tierReal });
  assert.equal(s3.excluded, 2);
  assert.equal(s3.weak, 0);
  assert.equal(s3.verified, 0);
  assert.equal(s3.excluded + s3.weak + s3.verified + s3.passed + s3.untouched, 3245);
});

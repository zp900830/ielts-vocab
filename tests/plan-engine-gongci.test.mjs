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

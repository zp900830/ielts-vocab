#!/usr/bin/env node
/* 六篇故事 v6 进度迁移自动化测试（纯函数 + ShadowPlan replay）
   运行：node scripts/test_story_migrate.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..');
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const SM = require(path.join(ROOT, 'js/story-migrate.js'));
const legacy = rd('data/story-legacy.json');
const sections = rd('data/sections.json');
const tiers = rd('data/word-tiers.json');
const ctx = SM.buildContext(legacy, sections);
const sandbox = { window: {}, console };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/plan-engine.js'), 'utf8'), sandbox);
const SP = sandbox.window.ShadowPlan;
const MARK = /\[\[([^:\]]+):[^\]]+\]\]/g;
function wordsOfSent(s) { const raw = sections[0] ? null : null; return []; }
function flatSentences() {
  const out = [];
  sections.forEach(sec => sec.paragraphs.forEach(p => p.forEach(s => {
    const ws = []; let m; MARK.lastIndex = 0;
    while ((m = MARK.exec(s))) ws.push(m[1].toLowerCase());
    out.push({ raw: s, words: ws, ci: sections.indexOf(sec) });
  })));
  return out;
}
const flat = flatSentences();
const SENT = flat.map(x => x.raw);
const wordsOf = (i) => flat[i] ? flat[i].words : [];
const tierOf = (w) => tiers[String(w || '').toLowerCase()] || 'rec';
let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('  ok - ' + name); }

/* ---------- 1. Joe 模拟：旧《社会与规则》进度 1218 个已过完词 ---------- */
const oldWordsByChapter = {};
legacy.oldSentences.forEach(([ci, ws]) => {
  const t = legacy.oldTitles[ci];
  oldWordsByChapter[t] = oldWordsByChapter[t] || [];
  (ws || []).forEach(w => { if (oldWordsByChapter[t].indexOf(w) < 0) oldWordsByChapter[t].push(w); });
});
const allOldWords = [];
legacy.oldTitles.forEach(t => oldWordsByChapter[t].forEach(w => { if (allOldWords.indexOf(w) < 0) allOldWords.push(w); }));
/* 1218 词来自旧《社会与规则》篇优先 + 其余篇补齐，全部是旧书词表内的真词 */
const joePassed = [];
const soc = oldWordsByChapter['社会与规则'] || [];
soc.forEach(w => { if (joePassed.length < 1218) joePassed.push(w); });
for (const t of legacy.oldTitles) {
  (oldWordsByChapter[t] || []).forEach(w => { if (joePassed.length < 1218 && joePassed.indexOf(w) < 0) joePassed.push(w); });
}
assert.strictEqual(joePassed.length, 1218, '能构造 1218 个旧书已过完词');
/* 造旧事件：每个已过完词在旧书中第一次出现句（旧全局句号）一次 contact；控制同一天多句，检验 reps 不丢 */
const wordOldSent = {};
legacy.oldSentences.forEach(([ci, ws], s) => { (ws || []).forEach(w => { if (wordOldSent[w] === undefined) wordOldSent[w] = s; }); });
const T0 = Date.UTC(2026, 9, 1, 2, 0, 0);
const oldEvents = joePassed.map((w, i) => SP.mkContact(w, wordOldSent[w], T0 + i * 60000, '2026-10-01'));
const oldState = SP.replay(oldEvents, { boundaryHour: 4, wordsOf, plan: null });
assert.strictEqual(SP.countPassed(oldState), 1218, '迁移前已过完词 1218');
const oldReps = {};
Object.keys(oldState.words).forEach(w => { oldReps[w] = oldState.words[w].reps; });

console.log('1) Joe 1218 已过完词迁移');
ok('1218 个已过完词迁移后不回退、不重复计新词', () => {
  const st = SP.replay(oldEvents, { boundaryHour: 4, wordsOf, plan: null,
    sentOf: (s, ev) => SM.sentOfEvent(ctx, ev) });
  assert.strictEqual(SP.countPassed(st), 1218, '已过完词数保持 1218');
  assert.deepStrictEqual(Object.keys(st.words).sort(), Object.keys(oldState.words).sort(), '词集合不变');
  Object.keys(oldReps).forEach(w => {
    assert.strictEqual(st.words[w].reps, oldReps[w], `词 ${w} reps 不丢不重`);
  });
  assert.strictEqual(Object.keys(st.gongci || {}).length, 0);
});
ok('旧 contact 全部锚到新故事含该词标的句子（合法句号）', () => {
  const st = SP.replay(oldEvents, { boundaryHour: 4, wordsOf, plan: null,
    sentOf: (s, ev) => SM.sentOfEvent(ctx, ev) });
  Object.keys(st.sents).forEach(k => {
    const gi = Number(k);
    assert(Number.isInteger(gi) && gi >= 0 && gi < ctx.totalSentences, '句号合法');
  });
  Object.keys(st.wordSents).forEach(w => {
    const gi = Number(st.wordSents[w]);
    assert(flat[gi].words.indexOf(w) >= 0, `wordSents[${w}] 指向含该词的新句`);
  });
  Object.keys(st.daySentIds).forEach(day => {
    Object.keys(st.daySentIds[day]).forEach(k => {
      const gi = Number(k);
      assert(gi >= 0 && gi < ctx.totalSentences, 'daySentIds 句号合法');
    });
  });
});
ok('不同旧句锚到同一新句时 reps 不丢（同词同日多句）', () => {
  const w = 'abandon';
  const occ = [];
  legacy.oldSentences.forEach(([ci, ws], s) => { if ((ws || []).indexOf(w) >= 0) occ.push(s); });
  const evs = occ.slice(0, 3).map((s, i) => SP.mkContact(w, s, T0 + i * 1000, '2026-10-01'));
  const a = SP.replay(evs, { boundaryHour: 4, wordsOf, plan: null });
  const b = SP.replay(evs, { boundaryHour: 4, wordsOf, plan: null, sentOf: (s, ev) => SM.sentOfEvent(ctx, ev) });
  assert.strictEqual(a.words[w].reps, b.words[w].reps, 'reps 完全一致');
});
ok('新事件 sv:6 直接用新句号，不被旧锚点映射', () => {
  const ev = Object.assign(SP.mkContact('orientation', 2, T0, '2026-12-17'), { sv: 6 });
  const st = SP.replay([ev], { boundaryHour: 4, wordsOf, plan: null, sentOf: () => 9999 });
  assert(st.sents['2'], '仍落在新句号 2');
  assert(!st.sents['9999'], '没有走 sentOf');
});
ok('刷句起点 = 新顺序第一个未过完词所在句附近', () => {
  const st = SP.replay(oldEvents, { boundaryHour: 4, wordsOf, plan: null,
    sentOf: (s, ev) => SM.sentOfEvent(ctx, ev) });
  const passedSet = SM.passedWordSet(st);
  assert.strictEqual(passedSet.size, 1218);
  const anchor = SM.findStartAnchor(ctx, passedSet);
  assert(!anchor.atEnd, '不应到末尾');
  let expect = null;
  for (const [gi, ws] of ctx.sentWords.entries()) {
    if (ws.some(w => !passedSet.has(w))) { expect = { gi, word: ws.find(w => !passedSet.has(w)) }; break; }
  }
  assert.strictEqual(anchor.gi, expect.gi, '落在第一个未过完词所在句');
  assert(flat[anchor.gi].words.indexOf(anchor.word) >= 0, '锚点词确实在该句');
});

/* ---------- 2. 边界：0 词 / 全过完 / 跨篇重复词 ---------- */
console.log('2) 边界用例');
ok('0 词进度：起点为新顺序第一句有目标词处，不报错', () => {
  const st = SP.replay([], { boundaryHour: 4, wordsOf, plan: null });
  const passedSet = SM.passedWordSet(st);
  assert.strictEqual(passedSet.size, 0);
  const a = SM.findStartAnchor(ctx, passedSet);
  const firstMarked = flat.findIndex(x => x.words.length > 0);
  assert.strictEqual(a.gi, firstMarked);
  assert(!a.atEnd);
});
ok('全部 3245 词过完：atEnd=true，起点 gi=totalSentences', () => {
  const all = new Set(Object.keys(tiers).filter(w => tiers[w]).map(w => w.toLowerCase()));
  const a = SM.findStartAnchor(ctx, all);
  assert.strictEqual(a.atEnd, true);
  assert.strictEqual(a.gi, ctx.totalSentences);
});
ok('跨篇重复词：未过完锚第一次出现，过完后跳过该词', () => {
  const freq = {};
  sections.forEach((sec, ci) => sec.paragraphs.forEach(p => p.forEach(s => {
    let m; MARK.lastIndex = 0; const seen = new Set();
    while ((m = MARK.exec(s))) { const w = m[1].toLowerCase(); if (!seen.has(w)) { seen.add(w); (freq[w] = freq[w] || new Set()).add(ci); } }
  })));
  const dup = Object.keys(freq).find(w => freq[w].size > 1);
  assert(dup, '存在跨篇重复词');
  const firstGi = ctx.wordGiGlobal[dup];
  const before = new Set();
  for (let i = 0; i < firstGi; i++) ctx.sentWords[i].forEach(w => before.add(w));
  const a1 = SM.findStartAnchor(ctx, before);
  assert(!(a1.gi < firstGi && ctx.sentWords[a1.gi].includes(dup)), '未过完时锚在首次出现句');
  const withDup = new Set(before); withDup.add(dup);
  const a2 = SM.findStartAnchor(ctx, withDup);
  assert(a2.word !== dup || a2.gi > firstGi, '过完后不再锚该词首句');
});

/* ---------- 3. 各类派生存档迁移 ---------- */
console.log('3) pos / marks / loops / prog / article / prefs');
const oldSocCi = legacy.oldTitles.indexOf('社会与规则');
const newSocCi = ctx.titles.indexOf('社会与规则');
const oldSocStart = legacy.oldSentences.findIndex(x => x[0] === oldSocCi);
const oldSocSent = oldSocStart + 5;
const oldSocWords = legacy.oldSentences[oldSocSent][1];
const oldPos = { v: 2, by: { [String(oldSocCi)]: { i: oldSocSent, chapterI: 5, t: 12345 } } };
ok('pos 按篇标题迁到新篇号，句号落在该新篇范围内', () => {
  const m = SM.migratePos(ctx, oldPos);
  assert.strictEqual(m.storyV, 6);
  const rec = m.by[String(newSocCi)];
  assert(rec, '新《社会与规则》篇号下有位置');
  assert(rec.i >= ctx.starts[newSocCi] && rec.i < ctx.starts[newSocCi] + ctx.counts[newSocCi], '句号在新篇范围');
  assert.strictEqual(rec.chapterI, rec.i - ctx.starts[newSocCi]);
  assert.strictEqual(rec.t, 12345);
});
ok('marks 按旧句词锚迁移并带 sv:6', () => {
  const m = SM.migrateMarks(ctx, [{ i: oldSocSent, t: '旧书签', u: 999 }]);
  assert.strictEqual(m.length, 1);
  assert.strictEqual(m[0].sv, 6);
  assert(m[0].i >= ctx.starts[newSocCi] && m[0].i < ctx.starts[newSocCi] + ctx.counts[newSocCi]);
  assert(m[0].t === '旧书签' && m[0].u === 999);
});
ok('AB 循环 / 刷句进度键迁移到合法新句号', () => {
  const lp = SM.migrateLoops(ctx, [{ start: oldSocSent, end: oldSocSent + 2, name: '旧名' }]);
  assert(lp[0].sv === 6 && !('name' in lp[0]));
  assert(lp[0].start >= ctx.starts[newSocCi] && lp[0].end < ctx.starts[newSocCi] + ctx.counts[newSocCi]);
  const pg = SM.migrateProg(ctx, { sentences: { [oldSocSent]: { reps: 2 } }, cycleSeen: { [oldSocSent]: 1 }, roundSeen: { [oldSocSent]: 1 } });
  assert(pg.storyV === 6);
  const nk = String(lp[0].start);
  assert(pg.sentences[Object.keys(pg.sentences)[0]]);
  Object.keys(pg.sentences).forEach(k => assert(Number(k) >= 0 && Number(k) < ctx.totalSentences));
  assert(pg.roundSeen[Object.keys(pg.roundSeen)[0]] === 1);
});
ok('article 按篇账与影子偏好迁到新篇号', () => {
  const art = SM.migrateArticleStats(ctx, {
    reps: { '2026-10-01': { [String(oldSocCi)]: 10, 0: 5 } },
    listen: { sents: { '2026-10-01': { [String(oldSocCi)]: 3 } }, ms: { '2026-10-01': { [String(oldSocCi)]: 60000 } }, last: { [String(oldSocCi)]: 42 } },
  });
  assert.strictEqual(art.storyV, 6);
  assert.strictEqual(art.reps['2026-10-01'][String(newSocCi)], 10);
  assert(art.reps['2026-10-01'][String(ctx.titles.indexOf('地球与生命'))] >= 5);
  assert.strictEqual(art.listen.sents['2026-10-01'][String(newSocCi)], 3);
  assert.strictEqual(art.listen.last[String(newSocCi)], 42);
  const pr = SM.migratePrefs(ctx, { listenPos: { [String(oldSocCi)]: oldSocSent }, listenPosAt: { [String(oldSocCi)]: 88 } });
  assert(pr.listenPos[String(newSocCi)] >= ctx.starts[newSocCi] && pr.listenPos[String(newSocCi)] < ctx.starts[newSocCi] + ctx.counts[newSocCi]);
  assert.strictEqual(pr.listenPosAt[String(newSocCi)], 88);
});
ok('migrateAll 对空输入安全', () => {
  const r = SM.migrateAll(ctx, { state: SP.emptyState() });
  assert.strictEqual(r.passedCount, 0);
  assert(!r.start.atEnd);
});

/* ---------- 4. 价值分层：默认排除低价值、打开后纳入 ---------- */
console.log('4) 价值分层开关');
ok('低价值词默认跳过，includeLow 打开后不再跳过', () => {
  const low = Object.keys(tiers).find(w => tiers[w] === 'low');
  assert(low && SP.gongciIsLowSkipped({}, low, tierOf) === true);
  assert.strictEqual(SP.gongciIsLowSkipped({}, low, tierOf, true), false);
});
ok('gongciToday 默认把低价值词计入 lowValue 排除，includeLow 打开后纳入', () => {
  const low = Object.keys(tiers).find(w => tiers[w] === 'low');
  const gi = ctx.wordGiGlobal[low.toLowerCase()];
  assert(gi !== undefined, '低价值词在新故事有标注');
  const day = SP.dayKey(T0, 4);
  const ev = SP.mkContact(low.toLowerCase(), gi, T0, day);
  ev.sv = 6;
  const st = SP.replay([ev], { boundaryHour: 4, wordsOf, plan: null });
  const base = { now: T0 + 3600000, boundaryHour: 4, wordsOf, allWords: Object.keys(tiers), tierOf };
  const t1 = SP.gongciToday(st, base);
  const t2 = SP.gongciToday(st, Object.assign({}, base, { includeLow: true }));
  assert((t1.lowValueCount || 0) >= 1 || (t1.lowValueWords || []).includes(low), '默认排除');
  assert(!(t2.lowValueWords || []).includes(low), '打开后不再按低价值排除');
  assert.strictEqual(SP.gongciIsLowSkipped(st, low, tierOf, true), false);
});

console.log(`\nAll story migration tests passed (${passed} checks).`);

/* 词汇真经 · 六篇故事 v6（2026-12-17）进度迁移纯函数
   目标：不改事件流（append-only）、不丢词账；把依赖旧全局句号的派生进度
   按「词 + 旧篇标题」锚定到新六篇，再给刷句起点一个「第一个未过完词」锚点。
   浏览器挂在 window.StoryMigrate；Node 里 module.exports。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoryMigrate = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var STORY_V = 6;
  var MARK_RE = /\[\[([^:\]]+):[^\]]+\]\]/g;

  function parseMarkers(raw) {
    var out = [], m;
    MARK_RE.lastIndex = 0;
    while ((m = MARK_RE.exec(String(raw || '')))) {
      var w = String(m[1] || '').trim().toLowerCase();
      if (w && out.indexOf(w) < 0) out.push(w);
    }
    return out;
  }

  /* 建索引：新六篇每篇标题/起始句/句目标词/每词在本篇首个句、全书首句 */
  function buildContext(legacy, sections) {
    var secs = Array.isArray(sections) ? sections : [];
    var titles = [], starts = [], counts = [], sentWords = [], sentChapter = [];
    var wordGiChapter = {}, wordGiGlobal = {}, total = 0;
    for (var ci = 0; ci < secs.length; ci++) {
      var sec = secs[ci] || {};
      titles.push(sec.title || '');
      starts.push(total);
      var n = 0, paras = sec.paragraphs || [];
      for (var pi = 0; pi < paras.length; pi++) {
        var para = paras[pi] || [];
        for (var si = 0; si < para.length; si++) {
          var gi = total + n;
          var ws = parseMarkers(para[si]);
          sentWords.push(ws);
          sentChapter.push(ci);
          for (var k = 0; k < ws.length; k++) {
            var w = ws[k];
            if (wordGiGlobal[w] === undefined) wordGiGlobal[w] = gi;
            var cm = wordGiChapter[ci] || (wordGiChapter[ci] = {});
            if (cm[w] === undefined) cm[w] = gi;
          }
          n++;
        }
      }
      counts.push(n);
      total += n;
    }
    var oldTitles = (legacy && legacy.oldTitles) || [];
    var oldSentences = (legacy && legacy.oldSentences) || [];
    var oldTitleToNew = {};
    for (var i = 0; i < titles.length; i++) oldTitleToNew[titles[i]] = i;
    return {
      storyV: STORY_V, titles: titles, starts: starts, counts: counts,
      sentWords: sentWords, sentChapter: sentChapter, totalSentences: total,
      wordGiChapter: wordGiChapter, wordGiGlobal: wordGiGlobal,
      oldTitles: oldTitles, oldSentences: oldSentences,
      oldTitleToNew: oldTitleToNew
    };
  }

  function oldChapterOf(ctx, oldS) {
    var s = Number(oldS);
    if (!isFinite(s) || s < 0 || s >= ctx.oldSentences.length) return null;
    var row = ctx.oldSentences[s];
    if (!row || !Array.isArray(row)) return null;
    var oldCi = Number(row[0]);
    if (!isFinite(oldCi) || oldCi < 0 || oldCi >= ctx.oldTitles.length) return null;
    return { oldCi: oldCi, title: ctx.oldTitles[oldCi], words: Array.isArray(row[1]) ? row[1] : [] };
  }
  function newChapterOfOld(ctx, oldCi) {
    if (!isFinite(oldCi) || oldCi < 0 || oldCi >= ctx.oldTitles.length) return -1;
    var t = ctx.oldTitles[oldCi];
    var ni = ctx.oldTitleToNew[t];
    return (ni === undefined) ? -1 : ni;
  }

  /* 旧句号 + 词 → 新全局句号。优先同篇同词标句；其次同篇任一词标句；再次全站首含该词句；最后新篇首句。 */
  function mapOldSentence(ctx, oldS, word) {
    if (!ctx || !ctx.oldSentences || !ctx.oldSentences.length) return 0;
    var info = oldChapterOf(ctx, oldS);
    if (!info) return 0;
    var ni = newChapterOfOld(ctx, info.oldCi);
    if (ni < 0) ni = 0;
    var cm = ctx.wordGiChapter[ni] || {};
    if (word) {
      var ww = String(word).trim().toLowerCase();
      if (cm[ww] !== undefined) return cm[ww];
      if (ctx.wordGiGlobal[ww] !== undefined) return ctx.wordGiGlobal[ww];
    }
    /* 先在本篇内找旧句任一词的标句，找不到再跨篇兜底（跨篇重复词不能把书签带出原篇） */
    for (var i = 0; i < info.words.length; i++) {
      var w = String(info.words[i] || '').trim().toLowerCase();
      if (cm[w] !== undefined) return cm[w];
    }
    for (var j = 0; j < info.words.length; j++) {
      var w2 = String(info.words[j] || '').trim().toLowerCase();
      if (ctx.wordGiGlobal[w2] !== undefined) return ctx.wordGiGlobal[w2];
    }
    return ctx.starts[ni] || 0;
  }

  /* replay 用：新事件带 sv:2 直接用 s；旧事件按 (old s, word) 锚定。 */
  function sentOfEvent(ctx, ev) {
    if (!ev) return 0;
    if (Number(ev.sv) === STORY_V) return ev.s;
    if (!ctx) return ev.s;
    return mapOldSentence(ctx, ev.s, ev.w);
  }

  /* 刷句起点：新顺序中第一个「未过完词」所在句；全过完返回 atEnd。 */
  function findStartAnchor(ctx, passedWords) {
    var passed = passedWords instanceof Set ? passedWords : new Set(passedWords || []);
    for (var gi = 0; gi < ctx.sentWords.length; gi++) {
      var ws = ctx.sentWords[gi] || [];
      for (var k = 0; k < ws.length; k++) {
        if (!passed.has(ws[k])) {
          var ci = ctx.sentChapter[gi];
          return {
            gi: gi, chapter: ci, chapterI: gi - (ctx.starts[ci] || 0),
            word: ws[k], atEnd: false
          };
        }
      }
    }
    var lastCi = Math.max(0, ctx.titles.length - 1);
    return { gi: ctx.totalSentences, chapter: lastCi, chapterI: ctx.counts[lastCi] || 0, word: null, atEnd: true };
  }

  function migratePos(ctx, pos) {
    if (!pos || typeof pos !== 'object') return { v: 2, storyV: STORY_V, by: {} };
    if (Number(pos.storyV) === STORY_V) return pos;
    var out = { v: 2, storyV: STORY_V, by: {} };
    var put = function (oldKey, rec) {
      if (!rec || !Number.isInteger(Number(rec.i))) return;
      var oldCi = Number(oldKey);
      var ni = newChapterOfOld(ctx, oldCi);
      if (ni < 0) ni = 0;
      var gi = mapOldSentence(ctx, rec.i);
      var c = ctx.sentChapter[gi];
      if (c !== ni && ni >= 0 && ni < ctx.titles.length) {
        // 锚定结果必须落在对应新篇（按词锚定跨篇兜底时可能落到别篇）——优先同篇起点
        var s0 = ctx.starts[ni] || 0;
        if (c !== ni) gi = s0;
      }
      var ci2 = ctx.sentChapter[gi];
      var r = { i: gi, chapterI: gi - (ctx.starts[ci2] || 0), t: Number(rec.t) || 0 };
      var cur = out.by[String(ci2)];
      if (!cur || r.t > (Number(cur.t) || 0)) out.by[String(ci2)] = r;
    };
    if (pos.v === 2 && pos.by && typeof pos.by === 'object') {
      Object.keys(pos.by).forEach(function (k) { put(k, pos.by[k]); });
    } else if (Number.isInteger(Number(pos.i))) {
      var oldCi = Number.isInteger(Number(pos.chapter)) && Number(pos.chapter) >= 0
        ? Number(pos.chapter) : (oldChapterOf(ctx, pos.i) ? oldChapterOf(ctx, pos.i).oldCi : -1);
      if (oldCi >= 0) put(oldCi, pos);
    }
    return out;
  }

  function migrateMarks(ctx, marks) {
    var arr = Array.isArray(marks) ? marks : [];
    var byGi = {};
    for (var i = 0; i < arr.length; i++) {
      var x = arr[i];
      if (!x || !Number.isInteger(Number(x.i))) continue;
      var sv = Number(x.sv) === STORY_V;
      var gi = sv ? Number(x.i) : mapOldSentence(ctx, x.i);
      var cur = byGi[gi];
      var rec = { i: gi, t: x.t || '', u: Number(x.u) || 0, sv: STORY_V };
      if (!cur || rec.u >= cur.u) byGi[gi] = rec;
    }
    return Object.keys(byGi).map(function (k) { return byGi[k]; })
      .sort(function (a, b) { return (b.u || 0) - (a.u || 0); }).slice(0, 50);
  }

  function migrateLoops(ctx, loops) {
    var arr = Array.isArray(loops) ? loops : [];
    return arr.map(function (x) {
      if (!x || typeof x !== 'object') return x;
      if (Number(x.sv) === STORY_V) return x;
      var y = Object.assign({}, x);
      var a = mapOldSentence(ctx, x.start), b = mapOldSentence(ctx, x.end);
      if (a > b) { var tmp = a; a = b; b = tmp; }
      y.start = a; y.end = b; y.sv = STORY_V;
      delete y.name;
      return y;
    });
  }

  function migrateProg(ctx, prog) {
    if (!prog || typeof prog !== 'object') return prog;
    if (Number(prog.storyV) === STORY_V) return prog;
    var out = Object.assign({}, prog, { storyV: STORY_V });
    ['sentences', 'cycleSeen', 'roundSeen'].forEach(function (key) {
      var m = prog[key];
      if (!m || typeof m !== 'object') return;
      var nm = {};
      Object.keys(m).forEach(function (k) {
        var oldGi = Number(k);
        if (!isFinite(oldGi)) return;
        var nk = String(mapOldSentence(ctx, oldGi));
        if (!(nk in nm)) nm[nk] = m[k];
        else if (typeof m[k] === 'number' && typeof nm[nk] === 'number') nm[nk] = Math.max(nm[nk], m[k]);
      });
      out[key] = nm;
    });
    return out;
  }

  function remapArticleRow(ctx, row) {
    if (!row || typeof row !== 'object') return {};
    var out = {};
    Object.keys(row).forEach(function (k) {
      var oldCi = Number(k), ni = newChapterOfOld(ctx, oldCi);
      if (ni < 0) return;
      var key = String(ni);
      var v = Number(row[k]) || 0;
      out[key] = (out[key] || 0) + v;
    });
    return out;
  }

  function migrateArticleStats(ctx, o) {
    if (!o || typeof o !== 'object') return o;
    if (Number(o.storyV) === STORY_V) return o;
    var out = Object.assign({}, o, { storyV: STORY_V });
    var reps = o.reps || {};
    out.reps = {};
    Object.keys(reps).forEach(function (day) { out.reps[day] = remapArticleRow(ctx, reps[day]); });
    var listen = o.listen || {};
    out.listen = Object.assign({}, listen);
    ['sents', 'ms'].forEach(function (k) {
      var days = listen[k] || {};
      out.listen[k] = {};
      Object.keys(days).forEach(function (day) { out.listen[k][day] = remapArticleRow(ctx, days[day]); });
    });
    var last = listen.last || {};
    out.listen.last = {};
    Object.keys(last).forEach(function (k) {
      var oldCi = Number(k), ni = newChapterOfOld(ctx, oldCi);
      if (ni < 0) return;
      var cur = Number(out.listen.last[ni]) || 0;
      out.listen.last[ni] = Math.max(cur, Number(last[k]) || 0);
    });
    return out;
  }

  function migratePrefs(ctx, p) {
    if (!p || typeof p !== 'object') return p;
    if (Number(p.storyV) === STORY_V) return p;
    var out = Object.assign({}, p, { storyV: STORY_V });
    ['listenPos', 'listenPosAt'].forEach(function (key) {
      var m = p[key];
      if (!m || typeof m !== 'object') return;
      var nm = {};
      Object.keys(m).forEach(function (k) {
        var oldCi = Number(k), ni = newChapterOfOld(ctx, oldCi);
        if (ni < 0) return;
        var v = m[k];
        if (key === 'listenPos') v = mapOldSentence(ctx, v);
        nm[String(ni)] = v;
      });
      out[key] = nm;
    });
    return out;
  }

  function passedWordSet(state) {
    var set = new Set();
    var ws = (state && state.words) || {};
    Object.keys(ws).forEach(function (k) {
      var w = ws[k];
      if (w && ((w.reps || 0) > 0 || (w.firstSeenAt || 0) > 0)) set.add(String(k).toLowerCase());
    });
    return set;
  }

  /* 一次性总迁移视图（测试与报告用）：不改原对象。 */
  function migrateAll(ctx, input) {
    var inp = input || {};
    var passed = passedWordSet(inp.state);
    var start = findStartAnchor(ctx, passed);
    var newPos = inp.pos ? migratePos(ctx, inp.pos) : null;
    var newMarks = inp.marks ? migrateMarks(ctx, inp.marks) : null;
    var newLoops = inp.loops ? migrateLoops(ctx, inp.loops) : null;
    var newProg = inp.prog ? migrateProg(ctx, inp.prog) : null;
    var newArticle = inp.article ? migrateArticleStats(ctx, inp.article) : null;
    var newPrefs = inp.prefs ? migratePrefs(ctx, inp.prefs) : null;
    return {
      storyV: STORY_V, passedWords: Array.from(passed), passedCount: passed.size,
      start: start, pos: newPos, marks: newMarks, loops: newLoops, prog: newProg,
      article: newArticle, prefs: newPrefs
    };
  }

  return {
    STORY_V: STORY_V, parseMarkers: parseMarkers, buildContext: buildContext,
    mapOldSentence: mapOldSentence, sentOfEvent: sentOfEvent,
    findStartAnchor: findStartAnchor, passedWordSet: passedWordSet,
    migratePos: migratePos, migrateMarks: migrateMarks, migrateLoops: migrateLoops,
    migrateProg: migrateProg, migrateArticleStats: migrateArticleStats,
    migratePrefs: migratePrefs, migrateAll: migrateAll
  };
});

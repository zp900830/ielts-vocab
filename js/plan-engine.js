/* 学习计划引擎：纯逻辑，不碰 DOM、不发请求。宿主是 index.html 的 TASK 模块。
   真值只有一份 —— 事件日志；词状态、每天完成度、连续天数一律从日志重放现算，
   这样界面不会出现「三个数字互相打架」，换设备也不需要合并策略。 */
(function () {
  'use strict';

  const DAY_MS = 864e5;
  // 第 n 次接触后隔几天再见。前几档是 0（当天回锅）；毕业后恒取 GRADUATED_INTERVALS[0]。
  const WORD_INTERVALS = [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 5, 5, 5, 7, 7, 7, 7, 7];
  /* [1]=30 到今天仍然取不到（wordInterval 只要 reps 过门槛就返回 [0]）。保温上线后
     毕业词的 reps 会继续长，也还是取不到 —— 它是死档不是漏档，调研已证改它对结果零影响。
     留着是因为删它要改索引语义，而本期正在改的东西够多了。 */
  const GRADUATED_INTERVALS = [14, 30];
  /* 12 而不是 20：2026-09-21 拍板（决策记录 scheduling-decisions-round3 第 1 条）——
     后半程那几档长间隔是「已经会了还在反复考」，拉长工期最多、加固记忆最少。
     配套的另一半是保温：到 12 次的词会按 GRADUATED_INTERVALS[0] 回池，
     所以"毕业"不再是"永不再见"，门槛降下来才不会变成假阳性。
     出处 docs/superpowers/plans/2026-09-22-保温第一期.md §4 Task 2。
     2026-10-10 删挖空选词（用户裁定：状态系统连 UI 一起删）：这里只剩
     「接触满 12 次 → 进保温长间隔」，不再有任何「答对过 ②」的门槛。 */
  const MASTER_REPS = 12;   // 接触满 12 次 → 进保温（长间隔回池）
  /* 保温配额：**每天最多为「毕业词回炉」新排几句**（不是几个词 —— 预算按句算，
     界面上也是句数，说成词数会和句数对不上）。
     8 这一档不是猜的：判据是「使总工期比不保温时拖长 ≤10% 的最大档」，
     数在 work/保温预算-实测-2026-09-22.md §8（现行成本模型复测：15 分钟档 238→257 天，+8.0%）。
     ⚠️ 上限是**防塌**，不是优化：3245 个词按 14 天回访，稳态约 232 个词/天到期，
     不设上限就是新词当天被挤光 —— 实测「不限配额」那一列连每天 60 分钟都三年到不了终点。
     也别把它当成"每 14 天真的能复习一遍"：cap 句/天 ≈ 十几个词/天，一个毕业词平均
     约 300 天才轮到一次。第一期兑现的是"毕业不再永别"，不是遗忘曲线本身。 */
  const BAOWEN_CAP_SENTS = 8;
  const BAOWEN_MIN_MINUTES = 15;   // 每天不到 15 分钟不保温（实测：5 分钟档一保温就 +13%~+46%）

  /* ---------- 攻词模式（2026-12-15）：独立于通读的「先测后学 + 挖空拼写」 ----------
     与阅读解耦：只吃自己的事件（screen_known / screen_unknown / cloze_correct /
     cloze_wrong / gongci_target），派生状态同样写进 st.gongci 由 replay 现算，
     不另开 localStorage 账本；「认识」与挖空答对共用 words[w] 的接触账（reps/due），
     所以通读接触满 12 次的词不会再进「测一测」新词流。 */
  const GC_INTERVALS = [1, 2, 4, 7, 15, 30];   // 答对后的间隔阶梯（天）
  const GC_TARGET_DEFAULT = 15;                // 旧版「每日新词目标」字段，仅为兼容旧事件/存档保留
  const GC_TARGET_MIN = 5;
  const GC_TARGET_MAX = 30;
  const GC_REVIEW_CAP = 30;                    // 每日到期复习封顶，超量顺延
  const GC_LEARN_CAP = 40;                     // 每日学/挖负荷闸，超出顺延
  const GC_WEEKLY_SIZE = 20;                   // 每周留存复测样本数
  const GC_PAUSE_MAX_DAYS = 60;

  function clampGongciTarget(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return GC_TARGET_DEFAULT;
    return Math.max(GC_TARGET_MIN, Math.min(GC_TARGET_MAX, n));
  }

  function clampPauseDays(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return 5;
    return Math.max(1, Math.min(GC_PAUSE_MAX_DAYS, n));
  }

  function newGongci() {
    return { screened: false, known: false, weak: false, verifiedAt: 0,
             step: 0, due: 0, lastAt: 0, lastResult: '', lastKind: '',
             screenedAt: 0, gradedAt: 0, wrongStreak: 0, leech: false,
             appealedAt: 0, addedAt: 0, excluded: false, excludedAt: 0,
             excludePrev: null, excludeExisted: false, explicit: false };
  }

  function gcInit(g) {
    if (!g) return newGongci();
    const base = newGongci();
    for (const k in base) if (g[k] === undefined) g[k] = base[k];
    return g;
  }

  /* 薄弱词（派生，不落盘）：未到「已验证认识」且当前状态是不认识/答错/连错强化。
     不认识的词归薄弱；挖空答对后暂时退出薄弱（进「已过完未验证」），直到再次答错或认识。 */
  function gcTierOf(tierOf) {
    if (typeof tierOf === 'function') return tierOf;
    if (tierOf && typeof tierOf === 'object') return function (w) { return tierOf[w] || tierOf[String(w).toLowerCase()] || 'rec'; };
    return function () { return 'rec'; };
  }
  function gcIsLowTier(w, tierOf) {
    return gcTierOf(tierOf)(String(w || '').toLowerCase()) === 'low';
  }
  function gongciIsExcluded(st, w) {
    const g = st && st.gongci && st.gongci[w];
    return !!(g && g.excluded);
  }
  /* 低价值词默认不进任何攻词队列；用户手动「加入攻词」后由 explicit 覆盖。 */
  function gongciIsLowSkipped(st, w, tierOf, includeLow) {
    const g = st && st.gongci && st.gongci[w];
    if (g && g.explicit) return false;
    if (includeLow) return false;
    return gcIsLowTier(w, tierOf);
  }
  function gongciIsWeak(st, w, opts) {
    const g = st && st.gongci && st.gongci[w];
    if (!g) return false;
    if (g.excluded) return false;
    const o = opts || {};
    if (gongciIsLowSkipped(st, w, o.tierOf, o.includeLow)) return false;
    if (g.known) return false;
    if (g.leech) return true;
    if (g.lastResult === 'wrong') return true;
    if (g.screened && !g.lastResult) return true;
    return false;
  }

  /* 间隔推进纯函数：答对按 1→2→4→7→15→30 天走；旧 step 到 6（满阶梯）后
     再答对进入现有「保温」节奏（GRADUATED_INTERVALS[0] = 14 天回访），不设终点状态。
     答错一律重置回 step 0、隔 1 天再来。 */
  function gongciAdvance(step, ok, ts) {
    const at = Number(ts) || 0;
    const s = Math.max(0, Math.floor(Number(step) || 0));
    if (!ok) return { step: 0, due: at + GC_INTERVALS[0] * DAY_MS };
    if (s >= GC_INTERVALS.length) {
      return { step: GC_INTERVALS.length, due: at + GRADUATED_INTERVALS[0] * DAY_MS };
    }
    const ns = s + 1;
    return { step: ns, due: at + GC_INTERVALS[ns - 1] * DAY_MS };
  }

  /* 今天这一档到底给不给保温 —— 唯一一份判据，assemble 与界面都从这里取，
     界面不许自己写「15 分钟」这个数。
     minutes 传当天真实预算：档位口径是"今天有多少分钟"，而 plan.todayMinutes 可能是
     上一次存下的旧值（estimateDays 就是拿入参 minutes 天天覆盖它的）。两者不一致时以分钟数为准。 */
  function resolveBaowenCap(plan, minutes) {
    const p = plan || {};
    const m = Number.isFinite(minutes) ? minutes : (Number(p.todayMinutes) || 0);
    if (m < BAOWEN_MIN_MINUTES) return 0;
    const raw = p.baowenCap;
    if (raw === undefined || raw === null || raw === '') return BAOWEN_CAP_SENTS;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(64, Math.floor(n))) : BAOWEN_CAP_SENTS;
  }

  const pad = (n) => String(n).padStart(2, '0');

  // 「今天」的唯一入口。默认凌晨 4 点日界：熬夜到 3 点不该算断更，
  // 也不该一睁眼看到两天的任务。
  function dayKey(ts, boundaryHour) {
    const b = Number.isInteger(boundaryHour) ? boundaryHour : 4;
    const d = new Date(ts - b * 3600e3);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function dayDiff(a, b) {
    return Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / DAY_MS);
  }

  function wordInterval(reps) {
    if (reps >= MASTER_REPS) return GRADUATED_INTERVALS[0];
    return WORD_INTERVALS[Math.max(0, Math.min(reps, WORD_INTERVALS.length - 1))];
  }

  function addDaysKey(day, n) {
    const d = new Date(day + 'T12:00:00');
    d.setDate(d.getDate() + Math.round(Number(n) || 0));
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /* 周一为一周起点，周留存复测按自然周限 20 词。 */
  function weekKey(day) {
    const d = new Date(day + 'T12:00:00');
    const dow = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dow);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function emptyState() {
    return { v: 2, plan: null, words: {}, sents: {}, daily: {},
             gongci: {}, gcDaily: {}, gongciTarget: GC_TARGET_DEFAULT,
             daySentIds: {}, wordSents: {}, gcPauses: [], gcWeekly: {},
             eventsSeen: 0, migratedAt: 0 };
  }

  /* ---------- 事件：只追加，不改写 ----------
     id 必须是内容的纯函数：两台设备各自生成同一条事实会得到同一个 id，
     重放时天然去重，所以不需要合并策略、也不需要 update。 */
  function eventId(ev) {
    /* mode 只对带它的新事件追加后缀：历史事件（没有 mode）的 id 保持逐字不变，
       不会因升级后重算 id 而重复入账/对不上云端 event_id。 */
    const s = [ev.type, ev.w || '', ev.s === undefined ? '' : ev.s, ev.day || '',
               ev.ts, ev.ok === undefined ? '' : (ev.ok ? 1 : 0), ev.kind || '',
               ev.to || '', ev.days || ''].join('|') + (ev.mode ? ('|m:' + ev.mode) : '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h.toString(16) + '-' + s.length.toString(16);
  }

  const mkContact = (w, s, at, day) => ({ type: 'contact', w, s, day, ts: at });

  function newWord() {
    return { reps: 0, due: 0, firstSeenAt: 0, lastContactAt: 0, lastContactDay: '' };
  }

  function touchDaily(st, day) { return st.daily[day] || (st.daily[day] = {}); }

  /* 全量重放。千级事件是毫秒级，换来的是「只有一个真相」：
     界面任何数字都不可能有第二个来源，换设备只要把日志补齐就一致。 */
  function replay(events, opts) {
    const o = opts || {};
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const wordsOf = typeof o.wordsOf === 'function' ? o.wordsOf : function () { return []; };
    /* 旧故事（v6 之前）的 contact 事件没有 sv 标记：按旧全局句号经 sentOf 映射到新故事同篇同词句；
       新事件带 sv:2 直接用 ev.s。事件本身不改写、eventId 不变。 */
    const sentOf = typeof o.sentOf === 'function' ? o.sentOf : function (s) { return s; };
    // 续算：传了 state 就在它上面接着走。不传时行为与旧实现逐字一致（从空重建）。
    // 传了 state 就**不再动它的 plan** —— 续算方自己保证 plan 已经在那份拷贝里。
    const st = o.state || Object.assign(emptyState(), { plan: o.plan || null });
    /* 老存档的 state 缓存里没有攻词槽：续算时补齐，别让旧对象缺字段。 */
    if (!st.gongci || typeof st.gongci !== 'object') st.gongci = {};
    if (!st.gcDaily || typeof st.gcDaily !== 'object') st.gcDaily = {};
    if (!st.daySentIds || typeof st.daySentIds !== 'object') st.daySentIds = {};
    if (!st.wordSents || typeof st.wordSents !== 'object') st.wordSents = {};
    if (!Array.isArray(st.gcPauses)) st.gcPauses = [];
    if (!st.gcWeekly || typeof st.gcWeekly !== 'object') st.gcWeekly = {};
    if (st.gongciTarget == null) st.gongciTarget = GC_TARGET_DEFAULT;
    const ids = new Set();
    const credited = new Set();          // 词 + 句 + 日 只记一次接触
    const daySents = new Map();          // dayKey → Set<句号>
    /* 测一测「上一步撤销」用：记录按 day|word 最近一次筛选前的词槽快照，只在本次重放内使用。 */
    const preScreen = new Map();

    /* 攻词记账与通读共用同一本接触账：同一天同一个词无论「认识」还是「挖空答对」
       只记一次接触（与 contact 的 w|s|day 同一个「一天一次」口径），reps/due 公式
       与 contact 分支逐字一致，只是不写 st.sents / daySents（不占通读句数）。 */
    function gongciCredit(w, ts, day) {
      const slot = st.words[w] || (st.words[w] = newWord());
      const creditKey = w + '|gc|' + day;
      if (credited.has(creditKey)) return;
      credited.add(creditKey);
      slot.reps++;
      slot.lastContactAt = ts;
      slot.lastContactDay = day;
      if (!slot.firstSeenAt) slot.firstSeenAt = ts;
      slot.due = ts + wordInterval(slot.reps) * DAY_MS;
    }

    function snapshotG(g) {
      const out = {};
      const keys = ['screened','known','weak','verifiedAt','step','due','lastAt','lastResult','lastKind',
        'screenedAt','gradedAt','wrongStreak','leech','appealedAt','addedAt','appealPrev',
        'excluded','excludedAt','excludePrev','excludeExisted','explicit'];
      keys.forEach(function (k) {
        if (g && g[k] !== undefined) out[k] = (k === 'appealPrev' && g[k]) ? Object.assign({}, g[k]) : g[k];
      });
      return out;
    }

    function applySnapshotG(w, snap, existed) {
      if (!existed) { delete st.gongci[w]; return; }
      const g = st.gongci[w] || (st.gongci[w] = newGongci());
      Object.keys(g).forEach(function (k) { if (k === 'appealPrev') return; delete g[k]; });
      Object.keys(snap).forEach(function (k) {
        g[k] = (k === 'appealPrev' && snap[k]) ? Object.assign({}, snap[k]) : snap[k];
      });
      gcInit(g);
    }

    for (let n = 0; n < events.length; n++) {
      const ev = events[n] || {};
      const id = ev.id || eventId(ev);
      if (ids.has(id)) continue;
      ids.add(id);
      st.eventsSeen++;
      const day = ev.day || dayKey(ev.ts || 0, boundary);
      const ts = ev.ts || 0;

      if (ev.type === 'contact') {
        if (!ev.w) continue;
        const slot = st.words[ev.w] || (st.words[ev.w] = newWord());
        const sUse = Number(ev.sv) === 6 ? ev.s : sentOf(ev.s, ev);
        const sKey = String(sUse);
        st.sents[sKey] = { lastReadAt: Math.max(st.sents[sKey] ? st.sents[sKey].lastReadAt : 0, ev.ts || 0) };
        if (!daySents.has(day)) daySents.set(day, new Set());
        daySents.get(day).add(sKey);
        /* 今天实际读完的句子集合（按句去重、保留当天首次接触时间戳），攻词当日词表唯一来源。 */
        const dmap = st.daySentIds[day] || (st.daySentIds[day] = {});
        if (!(sKey in dmap) || (ts && ts < dmap[sKey])) dmap[sKey] = ts;
        st.wordSents[ev.w] = sKey;
        /* 接触账去重键：旧事件用原句号（old:）防止不同旧句锚到同一新句时少计 reps；
           新事件（sv:2）用新句号，与旧口径逐字一致。 */
        const creditSent = Number(ev.sv) === 6 ? sKey : ('old:' + String(ev.s));
        const creditKey = ev.w + '|' + creditSent + '|' + day;
        /* 毕业词再被读到也照样进账（Task 2.5）。原来这里挡着 `before !== 'graduated'` 是
           "毕业 = 永不再见"的另一半：事件不进来，引擎就算把词排回池子，due 也永远不顺延，
           同一句会被天天重排。回炉这一遍是实打实的一次接触 —— reps 继续加、
           due 走 wordInterval 排 14 天。 */
        if (!credited.has(creditKey)) {
          credited.add(creditKey);
          slot.reps++;
          slot.lastContactAt = ts;
          slot.lastContactDay = day;
          if (!slot.firstSeenAt) slot.firstSeenAt = ts;
          /* due 必须跟着 reps 一起落在 guard 里面。原先它写在 guard 外面，
             于是「同一天把同一句再读一遍」虽然不加 reps，却把 due 又往后推了一截 ——
             既让排期漂移，也让「同 w|s|day 的重复 contact 对重放是空操作」这条不成立
             （事件流的安全合并、以及任何按这个前提做的压缩，都会因此改账）。
             一次接触 = 一天一次，这是 §5.1 的口径。 */
          slot.due = ts + wordInterval(slot.reps) * DAY_MS;
        }
      } else if (ev.type === 'screen_known' || ev.type === 'screen_unknown' || ev.type === 'screen_undo') {
        if (!ev.w) continue;
        const w = ev.w;
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        const mark = function (name) { (dg[name] || (dg[name] = {}))[w] = 1; };
        const unmark = function (name) { if (dg[name]) delete dg[name][w]; };
        if (ev.type === 'screen_undo') {
          const snap = preScreen.get(w + '|' + day);
          if (!snap) continue;
          applySnapshotG(w, snap.g, snap.gExisted);
          if (snap.wordSlot) st.words[w] = Object.assign({}, snap.wordSlot);
          else delete st.words[w];
          if (snap.creditHad) credited.add(w + '|gc|' + day);
          else { credited.delete(w + '|gc|' + day); }
          unmark('gcKnown'); unmark('gcUnknown');
          if (dg.gcSpot) delete dg.gcSpot[w];
          preScreen.delete(w + '|' + day);
          continue;
        }
        const existed = !!st.gongci[w];
        preScreen.set(w + '|' + day, {
          gExisted: existed,
          g: snapshotG(st.gongci[w]),
          wordSlot: st.words[w] ? Object.assign({}, st.words[w]) : null,
          creditHad: credited.has(w + '|gc|' + day),
        });
        const g = gcInit(st.gongci[w] || (st.gongci[w] = newGongci()));
        if (!g.screenedAt) g.screenedAt = ts;
        g.screened = true;
        g.lastAt = ts;
        g.lastKind = ev.kind || '';
        dg.gcLastScreenAt = Math.max(Number(dg.gcLastScreenAt) || 0, ts);
        if (ev.kind === 'spot_pass' || ev.kind === 'spot_fail') mark('gcSpot');
        if (ev.type === 'screen_known') {
          g.known = true; g.weak = false; g.verifiedAt = ts;
          g.step = 0; g.due = 0; g.lastResult = ''; g.wrongStreak = 0; g.leech = false;
          mark('gcKnown'); unmark('gcUnknown');
          gongciCredit(w, ts, day);
        } else {
          g.known = false; g.weak = true; g.verifiedAt = 0;
          g.step = 0; g.due = 0; g.lastResult = ''; g.gradedAt = 0;
          g.lastResult = ''; g.lastKind = ''; g.wrongStreak = 0; g.leech = false;
          mark('gcUnknown'); unmark('gcKnown');
        }
      } else if (ev.type === 'gongci_add') {
        if (!ev.w) continue;
        const w = ev.w;
        const g = gcInit(st.gongci[w] || (st.gongci[w] = newGongci()));
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        if (!g.screenedAt) g.screenedAt = ts;
        g.screened = true; g.known = false; g.weak = true;
        g.step = 0; g.due = 0; g.lastResult = ''; g.lastKind = ''; g.gradedAt = 0;
        g.wrongStreak = 0; g.leech = false; g.lastAt = ts; g.addedAt = ts; g.verifiedAt = 0;
        /* 手动「加入攻词」= 用户明确意图：覆盖低价值词默认不进队列、同时撤销「不学」排除。 */
        g.explicit = true; g.excluded = false; g.excludedAt = 0; g.excludePrev = null;
        (dg.gcUnknown || (dg.gcUnknown = {}))[w] = 1;
        if (dg.gcKnown) delete dg.gcKnown[w];
        if (dg.gcScreenSkip) delete dg.gcScreenSkip[w];
      } else if (ev.type === 'gongci_skip') {
        if (!ev.w) continue;
        const w = ev.w;
        const kind = ev.kind || 'screen';
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        const bump = function (name) {
          const m = dg[name] || (dg[name] = {});
          m[w] = (Number(m[w]) || 0) + 1;
        };
        bump('gcSkipAny');
        if (kind === 'learn') {
          bump('gcLearnSkip');
        } else if (kind === 'review') {
          (dg.gcReviewSkip || (dg.gcReviewSkip = {}))[w] = 1;
        } else if (kind === 'cloze' || kind === 'learn_validation') {
          /* 验证跳过：今日移除、到期日/状态不变；标 gcLearned 防止今天再被学一学/验证拉起。 */
          (dg.gcLearned || (dg.gcLearned = {}))[w] = 1;
          (dg.gcClozeSkip || (dg.gcClozeSkip = {}))[w] = 1;
        } else {
          (dg.gcScreenSkip || (dg.gcScreenSkip = {}))[w] = 1;
        }
      } else if (ev.type === 'gongci_exclude') {
        if (!ev.w) continue;
        const w = ev.w;
        const existed = !!st.gongci[w];
        const before = existed ? snapshotG(st.gongci[w]) : null;
        const g = gcInit(st.gongci[w] || (st.gongci[w] = newGongci()));
        if (!g.screenedAt) g.screenedAt = ts;
        if (!g.excluded) {
          g.excludePrev = before;
          g.excludeExisted = existed;
        }
        g.excluded = true; g.excludedAt = ts;
      } else if (ev.type === 'gongci_include') {
        if (!ev.w) continue;
        const w = ev.w;
        const g0 = st.gongci[w];
        if (!g0) continue;
        const g = gcInit(g0);
        const prev = g.excludePrev;
        const had = g.excludeExisted !== false && !!prev;
        if (had) {
          Object.keys(g).forEach(function (k) { if (k !== 'appealPrev') delete g[k]; });
          Object.keys(prev).forEach(function (k) {
            g[k] = (k === 'appealPrev' && prev[k]) ? Object.assign({}, prev[k]) : prev[k];
          });
          gcInit(g);
        } else {
          delete st.gongci[w];
        }
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        if (dg.gcSkipAny) delete dg.gcSkipAny[w];
        if (dg.gcScreenSkip) delete dg.gcScreenSkip[w];
      } else if (ev.type === 'gongci_rectify') {
        /* 历史拼写误判纠偏：保留原事件，不猜成认识/不认识，只把判词撤回到「未验证」重新认义。 */
        if (!ev.w) continue;
        const w = ev.w;
        delete st.gongci[w];
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        ['gcUnknown','gcWrong','gcKnown','gcCorrect','gcReview','gcReviewOk','gcReviewWrong',
         'gcReviewSkip','gcSpot','gcLearned','gcAppealed','gcSkipAny','gcScreenSkip','gcClozeSkip',
         'gcLearnSkip'].forEach(function (name) { if (dg[name]) delete dg[name][w]; });
      } else if (ev.type === 'cloze_correct' || ev.type === 'cloze_wrong') {
        if (!ev.w) continue;
        const w = ev.w;
        const ok = ev.type === 'cloze_correct';
        const kind = ev.kind || '';
        if (kind === 'weekly') {
          /* 周留存复测：只度量，不改间隔、不碰接触账。 */
          const wk = weekKey(day);
          const bucket = st.gcWeekly[wk] || (st.gcWeekly[wk] = {});
          bucket[w] = ok ? 1 : 0;
          continue;
        }
        const g = gcInit(st.gongci[w] || (st.gongci[w] = newGongci()));
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        const mark = function (name) { (dg[name] || (dg[name] = {}))[w] = 1; };
        const unmark = function (name) { if (dg[name]) delete dg[name][w]; };
        /* 「复习」= 这条 cloze 作答时该词已被排过期（lastResult 非空）且 due 日 ≤ 当天，
           或事件显式标记 kind='review'。到期复习与今日测一测重叠时只做这一次、两边都记完成。 */
        const wasReview = kind === 'review' ||
          !!(g.lastResult && g.due && dayKey(g.due, boundary) <= day);
        if (!g.screened) { g.screened = true; g.known = false; if (!g.screenedAt) g.screenedAt = ts; }
        g.appealPrev = { step: g.step, due: g.due, lastResult: g.lastResult, lastKind: g.lastKind, weak: g.weak };
        const r = gongciAdvance(g.step, ok, ts);
        g.step = r.step; g.due = r.due; g.lastAt = ts;
        g.lastResult = ok ? 'correct' : 'wrong';
        g.lastKind = kind || (wasReview ? 'review' : 'learn');
        if (!g.gradedAt) g.gradedAt = ts;
        if (ok) {
          g.wrongStreak = 0; g.leech = false; g.weak = false;
          mark('gcCorrect'); unmark('gcWrong');
          unmark('gcAppealed');
          gongciCredit(w, ts, day);
        } else {
          g.wrongStreak = (Number(g.wrongStreak) || 0) + 1;
          if (g.wrongStreak >= 3) {
            g.leech = true;
            /* 连错 3 次：降频（改 2 天后再来，不堵队列）+ 强化卡由界面读 leech 渲染。 */
            g.due = ts + 2 * DAY_MS;
          }
          g.weak = true;
          mark('gcWrong'); unmark('gcCorrect'); unmark('gcAppealed');
        }
        if (wasReview) {
          mark('gcReview');
          if (ok) { mark('gcReviewOk'); unmark('gcReviewWrong'); }
          else { mark('gcReviewWrong'); unmark('gcReviewOk'); }
        }
        if (kind !== 'review' && kind !== 'weekly') mark('gcLearned');
      } else if (ev.type === 'cloze_appeal') {
        if (!ev.w) continue;
        const w = ev.w;
        const g = gcInit(st.gongci[w] || (st.gongci[w] = newGongci()));
        const dg = st.gcDaily[day] || (st.gcDaily[day] = {});
        const mark = function (name) { (dg[name] || (dg[name] = {}))[w] = 1; };
        const unmark = function (name) { if (dg[name]) delete dg[name][w]; };
        if (g.appealPrev) {
          const p = g.appealPrev;
          g.step = p.step || 0; g.due = p.due || 0;
          g.lastResult = p.lastResult || ''; g.lastKind = p.lastKind || '';
          g.weak = !!p.weak;
          delete g.appealPrev;
        }
        g.known = true; g.weak = false; g.verifiedAt = ts; g.appealedAt = ts; g.lastAt = ts;
        g.wrongStreak = 0; g.leech = false;
        mark('gcAppealed'); unmark('gcWrong'); unmark('gcReviewWrong');
        if (dg.gcReview) mark('gcReviewOk');
        /* 申诉记为「已验证认识」，与测一测认识同一口径进接触账（一天一次；间隔不推进）。 */
        gongciCredit(w, ts, day);
      } else if (ev.type === 'gongci_pause') {
        const days = clampPauseDays(ev.days);
        st.gcPauses.push({ ts: ts, fromDay: day, days: days, untilDay: addDaysKey(day, days), resumedAt: 0 });
      } else if (ev.type === 'gongci_resume') {
        st.gcPauses.forEach(function (p) {
          if (p.resumedAt) return;
          if (p.fromDay <= day && day < p.untilDay) {
            p.resumedAt = ts;
            p.days = Math.max(0, dayDiff(p.fromDay, day));
            p.untilDay = day;
          }
        });
      } else if (ev.type === 'gongci_target') {
        const t = Number(ev.to);
        if (Number.isFinite(t)) st.gongciTarget = clampGongciTarget(t);
      } else if (ev.type === 'quiz') {
        /* 历史 ② 答题事件（该功能 2026-10-10 整体删除）只进日账 —— 让「总学习次数 / 趋势」
           里的历史数字保持原样；词槽不再因它发生任何变化（原来的 ok3/语境/err/leech/晋升
           都随状态系统一起删了）。 */
        const d = touchDaily(st, day);
        d.quizDone = (d.quizDone || 0) + 1;
        if (ev.ok) d.correct = (d.correct || 0) + 1;
      } else if (ev.type === 'relearn') {
        /* 「重学」（词详情按钮）：把这颗词拉回主动轮换 —— 接触次数压回 3 以内，
           之后 due 按新次数自然重排。原版还要清晋升凭据，那些字段已随状态系统删除。 */
        const slot = st.words[ev.w];
        if (slot) slot.reps = Math.min(slot.reps || 0, 3);
      } else if (ev.type === 'dayplan') {
        if (ev.day && ev.minutes) touchDaily(st, ev.day).minutes = ev.minutes;
      }
    }

    daySents.forEach(function (set, day) { touchDaily(st, day).sentDone = set.size; });
    return st;
  }

  function wordState(st, key) {
    return (st && st.words && st.words[key]) || newWord();
  }

  /* ---------- 三池装配 ----------
     A 到期复习 / C 新词 / B 加深。时间预算是唯一输入，句数与题数是它的结果。
     装不下的部分今天不排、明天重算 —— 状态里没有任何 debt 字段（原则 5）。 */
  function assemble(state, opts) {
    const o = opts || {};
    const now = o.now || Date.now();
    const total = o.totalSents || 0;
    const wordsOf = typeof o.wordsOf === 'function' ? o.wordsOf : function () { return []; };
    /* 旧故事（v6 之前）的 contact 事件没有 sv 标记：按旧全局句号经 sentOf 映射到新故事同篇同词句；
       新事件带 sv:2 直接用 ev.s。事件本身不改写、eventId 不变。 */
    const sentOf = typeof o.sentOf === 'function' ? o.sentOf : function (s) { return s; };
    const rate = o.rate || 1;
    const secNew = (o.secNew || 25) / rate;
    const secReview = (o.secReview || 8) / rate;
    /* 预算 = 纯通读时间 —— 规格 2026-09-22 D10 定下、2026-10-10 ② 删除后继续成立。
       他原话：「这个时间用通读时间算，我希望是快速刷词」。别把任何「做题时间」加回预算。 */
    const budget = Math.max(0, (o.todayMinutes || 0) * 60);
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const ws = (state && state.words) || {};
    const today = dayKey(now, boundary);
    /* 3.0：按篇排。scope 给定时只从这些全局句号里挑；省略 = 全量（v2.0 行为，逐字不变）。
       闸就设在这一层：三池（due/grow/fresh）只收 scope 内的句，下游 take / 兜底 / 队列
       自然全在 scope 内，不需要在每一处 push 上重复判。 */
    const scope = (o.scope instanceof Set) ? o.scope : null;
    const inScope = (i) => !scope || scope.has(i);

    // 每个词只算一次：一次都没接触 → C；接触满 12 次 → 保温（到期才回 A，带每日配额）；
    // 其余按 due：已过 → A，没到 → B。（2026-10-10 删状态系统：分类只看 reps/due，不看 stage。）
    const due = [], grow = [], fresh = [];
    let dueWords = 0;
    const inPool = {};
    /* 攻词薄弱词：记忆模式各池内对含薄弱词的句子加权优先排序；
       刷句模式（linear）保持句号顺序不跳句 —— 仅在正文里做橙色下划线标记。 */
    const weakSet = {};
    const gcAll = (state && state.gongci) || {};
    Object.keys(gcAll).forEach(function (w) {
      if (gongciIsWeak(state, w, { tierOf: o.tierOf })) weakSet[String(w).toLowerCase()] = 1;
    });
    const weakSentCache = {};
    const weakCountOfSent = function (i) {
      if (weakSentCache[i] !== undefined) return weakSentCache[i];
      const list = wordsOf(i) || [];
      let c = 0;
      for (let k = 0; k < list.length; k++) {
        if (weakSet[String(list[k]).toLowerCase()]) c++;
      }
      return (weakSentCache[i] = c);
    };
    for (let i = 0; i < total; i++) {
      if (!inScope(i)) continue;
      const list = wordsOf(i);
      const weakN = weakCountOfSent(i);
      for (let j = 0; j < list.length; j++) {
        const w = list[j];
        if (inPool[w]) continue;
        /* 「不学这个词」是永久移出攻词：它不再作为任何池的排句驱动（新词/到期/回炉保温都不为它
           单独排句）；但它搭车出现在别的词已选中的句子里没问题 —— 通读接触照常记账。 */
        if (gcAll[w] && gcAll[w].excluded) continue;
        const st = ws[w];
        if (!st || !(st.reps > 0)) {
          inPool[w] = 'C';
          /* 同一句可能因多个新词进 fresh：同句只保留一条，取首个词槽即可（take 会覆盖同句）。 */
          fresh.push({ w: w, i: i, weak: weakN });
          continue;
        }
        /* 满 12 次的词不再"永不再见"（保温第一期 Task 2）：到点了回 A 池，带 g:1 标记，
           下面按每日配额限量接收。没到点（due 还在 14 天内）的直接跳过 —— 注意
           **不许把它塞进 B 池**：B 池的 take 在配额循环之外，塞进去就等于绕开上限。
           优先级说明：计划里写"回炉句低于未毕业词"，真按字面把回炉排到新词之后，
           稳态下 A 池天天满 → 保温一句也排不进去，功能直接等于零。实测那一版
           （回炉与到期词同池按 due 排序、但每天最多 cap 句「专为它新排」）才是
           work/保温预算-实测 §8 量出来的语义，保护新词靠的是 cap 这个上限。 */
        if (st.reps >= MASTER_REPS) {
          if ((st.due || 0) > now) continue;
          /* dueWords【不加】：界面上那格是「N 个词到期 · K 个词是回炉保温」，两个数是两批人，
             加进去就重复计数。更要紧的是下面兜底那句靠它判断"今天还有没有正事" ——
             把保温算成正事，等于让兜底绕过配额上限（见 floor 处注释）。 */
          inPool[w] = 'A';
          due.push({ w: w, i: i, due: st.due || 0, g: 1, weak: weakN });
          continue;
        }
        if (st.lastContactDay === today) continue;         // 今天已经见过，不重复占位
        inPool[w] = (st.due || 0) <= now ? 'A' : 'B';
        if (inPool[w] === 'A') { dueWords++; due.push({ w: w, i: i, due: st.due || 0, weak: weakN }); }
        else grow.push({ w: w, i: i, weak: weakN });
      }
    }
    /* 加权：同一池内先排含薄弱词的句子，池内原有顺序（到期先后 / 句号）保持不变。 */
    due.sort(function (a, b) {
      return ((b.weak ? 1 : 0) - (a.weak ? 1 : 0)) || a.due - b.due || a.i - b.i;
    });
    grow.sort(function (a, b) {
      return ((b.weak ? 1 : 0) - (a.weak ? 1 : 0)) || a.i - b.i;
    });
    fresh.sort(function (a, b) {
      return ((b.weak ? 1 : 0) - (a.weak ? 1 : 0)) || a.i - b.i;
    });

    const chosen = new Map();                              // 句号 → {i, pool, sec}
    let left = budget, droppedA = 0;
    function take(i, pool, sec) {
      const cost = sec;                                       // 一句的代价 = 通读时间（2026-10-10 起 ② 已删，预算就是纯通读）
      if (left < cost) return false;
      let cur = chosen.get(i);
      if (cur) { if (cur.pool === 'C' && pool !== 'C') { left -= cur.sec - sec; cur.pool = pool; cur.sec = sec; } return true; }
      chosen.set(i, { i: i, kind: 'sent', pool: pool, sec: sec, words: wordsOf(i).slice() });
      left -= cost;
      return true;
    }
    /* 刷句模式（2026-10-10 用户定名，原「手动」）：scope 内的句**按句号顺序全装、绝不跳句**。
       「手动更像是刷句模式——连续刷，我希望快速刷完，不需要你定什么时候到期，我刷完一轮
       再刷一轮」。所以这里不走三池挑选（那是记忆模式的事），scope 本身就是今天的队列：
       全局时上游 todayPlan 已把 scope 算成 [接力起点, 起点+N-1]（N = 分钟数 ÷ 25s/句，见宿主
       globalPromiseN），按篇时是「书签在这篇里就接着刷、否则整篇重刷」（刻意不受 N 截断，
       与按篇的整篇承诺同口径）。pool 仍标 C/A（句里有没见过的词 = 新），供正文
       task-new/task-review 染色与「新词」计数，不再驱动挑选顺序。不做预算裁剪：
       预算体现在窗口尺寸上，这里再裁一次会出现「按篇队列比承诺短一截」的对不上。 */
    if (o.linear) {
      for (let i = 0; i < total; i++) {
        if (!inScope(i)) continue;
        const list = wordsOf(i);
        let hasFresh = false;
        for (let j = 0; j < list.length; j++) { const st = ws[list[j]]; if (!st || !(st.reps > 0)) { hasFresh = true; break; } }
        chosen.set(i, { i: i, kind: 'sent', pool: hasFresh ? 'C' : 'A', sec: secNew, words: list.slice() });
      }
    }
    /* 到期句（含回炉句）先取，再取新词，最后加深句 —— 与 work/baowen_probe.mjs 量那批数时
       用的顺序逐字一致，改了顺序就等于换了成本模型，实测那张表不再适用。
       刷句模式不走这段（上面已照单全收），三池只用来算 stats。 */
    const plan = o.plan || (state && state.plan) || null;
    const baowenCap = resolveBaowenCap(plan, o.todayMinutes);
    let baowenSent = 0, retentionDropped = 0;
    const retainedWords = {};
    if (!o.linear) for (let n = 0; n < due.length; n++) {
      const e = due[n];
      if (!e.g) { if (!take(e.i, 'A', secReview)) droppedA++; continue; }
      /* riding：这句已经因为别的词被排进来了 → 这个回炉词免费搭车，**不吃配额**
         （否则"今天为复习排的那句里正好也有它"要白占一句，保温量凭空少一截）。
         riding 必须在 take 之前判 —— take 之后这句就已经在 chosen 里，分不出是谁带进来的。 */
      const riding = chosen.has(e.i);
      if (!riding && baowenSent >= baowenCap) { droppedA++; retentionDropped++; continue; }
      if (!take(e.i, 'A', secReview)) { droppedA++; continue; }
      if (!riding) baowenSent++;
      retainedWords[e.w] = 1;
    }
    const baowenWords = Object.keys(retainedWords).length;
    if (!o.linear && (!plan || !plan.pausedNew)) {
      const roomy = left >= 0.6 * budget || chosen.size === 0 && budget === 0;
      if (roomy) for (let n = 0; n < fresh.length; n++) if (!take(fresh[n].i, 'C', secNew)) break;
      for (let n = 0; n < grow.length; n++) take(grow[n].i, 'B', secReview);
    }

    const queue = [];
    Array.from(chosen.keys()).sort(function (a, b) { return a - b; })
      .forEach(function (i) { queue.push(chosen.get(i)); });

    /* 2026-10-10 删挖空选词：原来这里在队列之后生成两批 ② 题目（一句一题 + 例句二次确认题），
       并把题数与 kSlots 报进 stats —— 整段随功能删除，items 字段一并取消，
       今天的队列就是 queue 本身（句子）。 */

    let floor = false;
    if (!o.linear && !queue.length && (dueWords || fresh.length || grow.length)) {
      /* 兜底那句只从【未满 12 次】的活儿里挑。到点回炉的词是被 cap 拦下来的，不是"预算装不下"：
         兜底的本意是「预算小到一句都排不出，别让他今天没得读」，拿它绕过保温上限，
         等于把「每天不到 15 分钟不保温」这条口径偷偷改成"其实每天还是排一句"。 */
      const seedDue = due.filter(function (e) { return !e.g; });
      const seedWord = seedDue.length ? seedDue[0] : (grow.length ? grow[0] : fresh[0]);
      const i = seedWord.i;
      chosen.set(i, { i: i, kind: 'sent', pool: seedDue.length ? 'A' : 'C',
                      sec: seedDue.length ? secReview : secNew, words: wordsOf(i).slice() });
      queue.push(chosen.get(i));
      floor = true;
    }

    const readSec = queue.reduce(function (a, q) { return a + q.sec; }, 0);
    // 「今天进了几个新词」= 真的被排进队列的 C 池词，不是全库还没见过面的词。
    // 报后者会在第一天显示「3245 个新词」，等于把整本词表说成今天的任务。
    var newTaken = 0, takenSeen = {};
    queue.forEach(function (q) {
      q.words.forEach(function (w) { if (inPool[w] === 'C' && !takenSeen[w]) { takenSeen[w] = 1; newTaken++; } });
    });
    return {
      queue: queue,
      words: Array.from(new Set(queue.reduce(function (a, q) { return a.concat(q.words); }, []))),
      stats: {
        // D10：预算与用量都只算通读时间，所以 usedSec = readSec ≤ budget 由构造保证。
        budgetSec: budget, usedSec: readSec,
        dueWords: dueWords, newWords: newTaken, newPool: fresh.length, droppedA: droppedA,
        floor: floor, day: today,
        todayMinutes: o.todayMinutes || 0,
        /* 保温负载：界面上那句「今天 K 个词是回炉保温」只能从这里取，不许 UI 自己数队列
           （一份逻辑一份实现）。baowenSent 是**句**、且只算"专为回炉新排的"，与配额同单位；
           retentionWords 是**词**，含免费搭车的那些，所以它会 ≥ baowenSent。 */
        baowenCap: baowenCap, baowenSent: baowenSent, retentionWords: baowenWords,
        retentionDropped: retentionDropped,
        /* 刷句模式标记：宿主据此换文案（「连刷 N 句不跳句」而不是「到期/新词进队列」）。 */
        linear: !!o.linear,
      },
    };
  }

  /* ---------- 完工估算（规格 2026-09-21 §4.1 + 2026-09-22 D10）---------- */
  /* 「过完一遍」= 这个词被通读到过至少一次（有一条算进账的接触事件）。
     2026-09-22 他把工期口径改成这个：原话「我希望是快速刷词」「这个时间用通读时间算」。
     判据不是「接触满 12 次进保温」—— 那会把「一年只过完 48 个词」这种数摆到界面上，
     而他每天实打实读进去几十个词，那个数与他的体感差一个量级，压力全来自这里。
     保温中的词仍然看得到（今日面板的回炉数），但那是 state 里数出来的真值，不由这个模型许诺。
     引擎里没有现成计数器，只能遍历 —— 3245 个槽一天一次，量级毫秒，别为它加字段。 */
  function countPassed(st) {
    let n = 0;
    const ws = (st && st.words) || {};
    for (const k in ws) {
      const w = ws[k];
      if ((w.reps || 0) > 0 || (w.firstSeenAt || 0) > 0) n++;
    }
    return n;
  }

  /* 「照每天 N 分钟，把整本词表通读一遍大约要多久」—— 全项目唯一一份算式，界面四处都调这里。
     做法是照真流程走一遍：逐日用现成 assemble 排队列 → 队列翻成 contact 事件
     → 只把新事件续算进同一份 state（Task 1 的 opts.state）→ 数过完的词。
     两条不能省：
       ① 必须深拷 state（见下面 replay 前那行注释）。
       ② 不许在这里另写「每天几个词」的公式。宁可慢，也不能有两份真值。 */
  function estimateDays(state, minutes, opts) {
    const o = opts || {};
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const total = o.totalSents || 0;
    const wordsOf = typeof o.wordsOf === 'function' ? o.wordsOf : function () { return []; };
    /* 旧故事（v6 之前）的 contact 事件没有 sv 标记：按旧全局句号经 sentOf 映射到新故事同篇同词句；
       新事件带 sv:2 直接用 ev.s。事件本身不改写、eventId 不变。 */
    const sentOf = typeof o.sentOf === 'function' ? o.sentOf : function (s) { return s; };
    // 用 Number.isFinite 而不是 `||`：`o.maxDays || 1095` 会把合法的 0 吃掉，
    // 于是「只许跑 0 天」这个输入永远传不进来（封顶分支因此在测试里根本走不到）。
    const maxDays = Number.isFinite(o.maxDays) ? o.maxDays : 1095;
    const horizon = Number.isFinite(o.horizonDays) ? o.horizonDays : 365;
    const start = Number.isFinite(o.now) ? o.now : Date.now();
    const allWords = o.totalWords || 0;
    const plan = o.plan || (state && state.plan) || null;
    const asOpts = { totalSents: total, wordsOf: wordsOf, boundaryHour: boundary, plan: plan,
                     secNew: o.secNew, secReview: o.secReview, rate: o.rate };
    // 深拷是调用方的责任、不是 replay 的（Task 1 契约测试锁死了这个分工）：估算要在
    // 上千个模拟日的循环里天天调 replay，让 replay 内部拷一份 3245 词的表等于白拷一千遍；
    // 但不拷直接喂活状态，replay 原地续算会把他真实进度算坏。两个都不能要，所以拷在这里。
    let st = JSON.parse(JSON.stringify(state || emptyState()));
    st.plan = plan;
    const passedNow = countPassed(st);
    let daysUsed = 0, done = allWords > 0 && passedNow >= allWords, atHorizon = null, empty = false;
    for (let day = 0; !done && day <= maxDays; day++) {
      const now = start + day * DAY_MS;
      const dayName = dayKey(now, boundary);
      // 里程碑与完工日是同一次前向行走上的两个读数（§4.1），绝不为了「一年后过完几个」再跑一遍。
      if (day === horizon) atHorizon = { days: horizon, passed: countPassed(st), at: now };
      asOpts.now = now; asOpts.todayMinutes = minutes;
      const r = assemble(st, asOpts);
      const fresh = [];
      for (let i = 0; i < r.queue.length; i++) {
        const q = r.queue[i];
        for (let j = 0; j < q.words.length; j++) fresh.push(mkContact(q.words[j], q.i, now, dayName));
      }
      if (!fresh.length) { empty = true; break; }   // 今天一个都排不出来 → 再等下去也不会多过完一个词，别再空转
      st = replay(fresh, { state: st, boundaryHour: boundary, wordsOf: wordsOf, plan: plan });
      if (allWords > 0 && countPassed(st) >= allWords) {
        done = true; daysUsed = day + 1;
        // 完工早于里程碑日：过完只进不退（读到过就是读到过），收口时的读数即一年后的答案，
        // 就地补记这一次行走的读数 —— 这不是第二遍模拟，也不写死任何日期算法。
        if (!atHorizon) atHorizon = { days: horizon, passed: countPassed(st), at: start + horizon * DAY_MS };
      }
    }
    return {
      passedNow: passedNow, total: allWords,
      done: done, days: done ? daysUsed : null, doneAt: done ? start + daysUsed * DAY_MS : null,
      atHorizon: atHorizon, capped: !done && !empty, empty: empty,
    };
  }

  /* ---------- 出题机器（fourChoice / blankQuiz / meaningQuiz / recallQuiz）已随
     「② 挖空选词」整体删除（2026-10-10 用户裁定）。历史 quiz 事件仍会在 replay 里
     进日账（保住总学习次数/趋势的历史读数），但不再有任何出题与判分。 ---------- */

  /* ---------- 老进度迁移：句子记的功搬到词上 ----------
     折扣是刻意的：一句读 6 遍 ≠ 句里每个词有效接触 6 次；不打折会让一批词被凭空算成
     「接触满 12 次」。封顶 3 是同一条道理：见到 ≠ 认得，压回主动轮换由排期自己接手。 */
  function migrate(oldPlan, oldProg, now, wordsOf) {
    const at = now || Date.now();
    const plan = (oldPlan && typeof oldPlan === 'object') ? oldPlan : {};
    const prog = (oldProg && typeof oldProg === 'object') ? oldProg : {};
    const events = [];
    const report = { contacts: 0, words: 0, cappedWords: 0, minutes: 0, droppedCycle: 0 };
    const list = typeof wordsOf === 'function' ? wordsOf : function () { return []; };
    const sents = (prog.sentences && typeof prog.sentences === 'object') ? prog.sentences : {};

    Object.keys(sents).forEach(function (sk) {
      const i = parseInt(sk, 10);
      if (!Number.isInteger(i) || i < 0) return;
      const rec = (sents[sk] && typeof sents[sk] === 'object') ? sents[sk] : {};
      const raw = Math.max(0, Number(rec.reps) || 0);
      const reps = Math.min(3, Math.floor(raw / 2));   // 封顶 3：见到 ≠ 认得，压回主动轮换
      if (!reps) return;
      const words = list(i);
      // 「被压回来」按词计数：老口径已经算到巩固/掌握档，或读得多到会被误判成满 12 次的
      if (raw >= 6 || rec.phase === 'solid' || rec.phase === 'mastered') report.cappedWords += words.length;
      const last = Number(rec.lastRead) || Number(rec.nextDue) || at;
      for (let n = 0; n < reps; n++) {
        const ts = Math.max(0, last - (reps - 1 - n) * DAY_MS);
        const day = dayKey(ts, 4);
        for (let j = 0; j < words.length; j++) { events.push(mkContact(words[j], i, ts, day)); report.contacts++; }
      }
    });
    const touched = {};
    for (let n = 0; n < events.length; n++) touched[events[n].w] = 1;
    report.words = Object.keys(touched).length;
    report.droppedCycle = Math.max(0, Number(prog.cycleCount) || 0);
    const minutes = Math.max(5, Math.min(180, Math.round(Number(plan.dailyMinutes) || 15)));
    report.minutes = minutes;

    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(plan.startDate || '')) ? plan.startDate : dayKey(at, 4);
    // 2026-10-06「只复习不见新词」开关已从两个应用删除：迁移老计划时不再继承 1.0 的 paused，
    // 否则存量用户会被锁进"只复习"且再无开关可关。
    const planNew = { todayMinutes: minutes, boundaryHour: 4, startDate: startDate,
                      endDate: null, pausedNew: false };
    const state = replay(events, { boundaryHour: 4, wordsOf: list, plan: planNew });
    state.plan = planNew;
    state.migratedAt = at;
    state.legacy = {
      streak: Math.max(0, Number(prog.streak) || 0), cycleCount: report.droppedCycle,
      lastDay: String(prog.lastDay || ''), pace: (prog.pace && typeof prog.pace === 'object') ? prog.pace : null,
    };
    // 老 daily 的历史只留「那天到过、到过多少句次」，不冒充新口径的句数
    const daily = (prog.daily && typeof prog.daily === 'object') ? prog.daily : {};
    Object.keys(daily).forEach(function (d) {
      const src = daily[d] || {};
      if (Number(src.reps) > 0) state.daily[d] = Object.assign({ legacyReps: Number(src.reps) }, state.daily[d] || {});
    });
    return { events: events, state: state, report: report };
  }

  /* ---- 3.0 按篇化：scope + 三张派生索引 ----
     引擎不认识 SECTIONS（它是纯函数模块），所以篇章归属一律由调用方把 sections 传进来。 */

  // 该篇的全局句号集合。sections[].paragraphs[].length 就是每段的句数，与 index.html 的
  // computeChapterStart / chapterSentCount 同一套口径（跨章句号 = 前面所有篇的句数之和 + 本句在篇内的序号）。
  function articleScope(sections, article) {
    const out = new Set();
    if (!Array.isArray(sections) || !sections[article]) return out;
    let base = 0;
    for (let a = 0; a < article; a++) {
      for (const p of sections[a].paragraphs) base += p.length;
    }
    let n = 0;
    for (const p of sections[article].paragraphs) n += p.length;
    for (let k = 0; k < n; k++) out.add(base + k);
    return out;
  }

  // 词 → 出现在哪几篇。真来源是课文里的 [[词:形式]] 标记，sections[].paragraphs[][] 里存的就是原始串。
  function wordArticle(sections, word) {
    const hits = new Set();
    if (!Array.isArray(sections) || !word) return [];
    const needle = '[[' + word + ':';
    for (let a = 0; a < sections.length; a++) {
      for (const p of sections[a].paragraphs) {
        for (const raw of p) {
          if (typeof raw === 'string' && raw.indexOf(needle) >= 0) { hits.add(a); break; }
        }
      }
    }
    return Array.from(hits).sort((x, y) => x - y);
  }

  /* ---- 攻词派生：队列、今日口径、到期复习、暂停、周测、三档统计 ---- */
  function gongciState(st, w) {
    const g = st && st.gongci && st.gongci[w];
    return g ? gcInit(g) : newGongci();
  }

  /* 暂停 N 天：暂停期间到期整体顺延 N 天，不产生复习债。
     顺延只作用于暂停开始日（fromDay）及之后排期的词，且该词不是在暂停结束后才排的。 */
  function gongciPauseState(st, opts) {
    const o = opts || {};
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const today = dayKey(now, boundary);
    const pauses = (st && Array.isArray(st.gcPauses)) ? st.gcPauses : [];
    let active = null;
    pauses.forEach(function (p) {
      if (!p) return;
      if (p.fromDay <= today && today < p.untilDay) {
        if (!active || String(p.untilDay) > String(active.untilDay)) active = p;
      }
    });
    return {
      active: !!active,
      untilDay: active ? active.untilDay : '',
      untilTs: active ? Date.parse(active.untilDay + 'T12:00:00') : 0,
      leftDays: active ? Math.max(1, dayDiff(today, active.untilDay)) : 0,
      pauses: pauses,
    };
  }

  function gongciEffectiveDue(st, g, boundary) {
    if (!g || !g.due) return 0;
    let due = g.due;
    const b = Number.isInteger(boundary) ? boundary : 4;
    const pauses = (st && Array.isArray(st.gcPauses)) ? st.gcPauses : [];
    const lastDay = g.lastAt ? dayKey(g.lastAt, b) : dayKey(g.due, b);
    for (let i = 0; i < pauses.length; i++) {
      const p = pauses[i];
      if (!p || !p.days) continue;
      const dueDay = dayKey(due, b);
      if (dueDay >= p.fromDay && lastDay < p.untilDay) due += p.days * DAY_MS;
    }
    return due;
  }

  /* 到期复习队列（未封顶）：只收「测过且标了不认识、已有挖空结果、顺延后到期日 ≤ 今天」的词。
     日粒度比较（dayKey）而不是毫秒比较：昨晚 22 点答对 1 天后的词，今早 8 点
     打开就该出现，不该等到晚上 22 点才到期。暂停期间返回空。 */
  function gongciDue(st, opts) {
    const o = opts || {};
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const today = dayKey(now, boundary);
    if (gongciPauseState(st, { now: now, boundaryHour: boundary }).active) return [];
    const gc = (st && st.gongci) || {};
    const out = [];
    Object.keys(gc).forEach(function (w) {
      const g = gc[w];
      if (!g || g.excluded || !g.screened || g.known || !g.lastResult || !g.due) return;
      if (gongciIsLowSkipped(st, w, o.tierOf, o.includeLow)) return;
      const due = gongciEffectiveDue(st, g, boundary);
      if (dayKey(due, boundary) <= today) out.push(w);
    });
    out.sort(function (a, b) {
      const ga = gc[a], gb = gc[b];
      return gongciEffectiveDue(st, ga, boundary) - gongciEffectiveDue(st, gb, boundary) ||
             (ga.screenedAt || 0) - (gb.screenedAt || 0) ||
             (a < b ? -1 : a > b ? 1 : 0);
    });
    return out;
  }

  /* 待学（不认识但还没做过挖空 / 手动加入攻词）的词。
     opts.stats = { firstToday: {w: ts}, sentCount: {w: n} }：今天首次接触优先、今天出现句数多优先。 */
  function gongciLearn(st, opts) {
    const o = opts || {};
    const gc = (st && st.gongci) || {};
    const stats = o.stats || {};
    const firstToday = stats.firstToday || {};
    const sentCount = stats.sentCount || {};
    const out = [];
    Object.keys(gc).forEach(function (w) {
      const g = gc[w];
      if (g && g.excluded) return;
      if (gongciIsLowSkipped(st, w, o.tierOf, o.includeLow)) return;
      if (g && g.screened && !g.known && !g.lastResult) out.push(w);
    });
    out.sort(function (a, b) {
      const ga = gc[a], gb = gc[b];
      const fa = firstToday[a] ? 1 : 0, fb = firstToday[b] ? 1 : 0;
      if (fa !== fb) return fb - fa;
      const ca = sentCount[a] || 0, cb = sentCount[b] || 0;
      if (ca !== cb) return cb - ca;
      return (ga.screenedAt || 0) - (gb.screenedAt || 0) ||
             (a < b ? -1 : a > b ? 1 : 0);
    });
    return out;
  }

  /* 测一测候选：剔除已验证认识、接触满 12 次（保温）、今天已测过、以及今天由到期复习接手的词。
     已测但未验证（筛选过/答错）的词若出现在今日句子中仍可纳入全量普查。 */
  function gongciScreen(st, opts) {
    const o = opts || {};
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const day = o.day || dayKey(now, boundary);
    const words = Array.isArray(o.words) ? o.words : [];
    const gc = (st && st.gongci) || {};
    const ws = (st && st.words) || {};
    const dg = (st && st.gcDaily && st.gcDaily[day]) || {};
    const dueSet = {};
    (Array.isArray(o.excludeDue) ? o.excludeDue : gongciDue(st, { now: now, boundaryHour: boundary, tierOf: o.tierOf, includeLow: o.includeLow }))
      .forEach(function (w) { dueSet[w] = 1; });
    const out = [];
    const seen = {};
    for (let i = 0; i < words.length; i++) {
      const w = String(words[i] == null ? '' : words[i]).trim().toLowerCase();
      if (!w || seen[w]) continue;
      seen[w] = true;
      const g = gc[w];
      if (g && g.excluded) continue;
      if (gongciIsLowSkipped(st, w, o.tierOf, o.includeLow)) continue;
      if (g && g.known) continue;
      if (dg.gcScreenSkip && dg.gcScreenSkip[w]) continue;
      const slot = ws[w];
      if (slot && (slot.reps || 0) >= MASTER_REPS) continue;
      if ((dg.gcKnown && dg.gcKnown[w]) || (dg.gcUnknown && dg.gcUnknown[w]) ||
          (dg.gcAppealed && dg.gcAppealed[w]) || (dg.gcReview && dg.gcReview[w])) continue;
      if (dueSet[w]) continue;
      out.push(w);
    }
    return out;
  }

  function gongciNextDue(st, opts) {
    const o = opts || {};
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const today = dayKey(now, boundary);
    const gc = (st && st.gongci) || {};
    let min = 0;
    Object.keys(gc).forEach(function (w) {
      const g = gc[w];
      if (!g || g.excluded || !g.screened || g.known || !g.lastResult || !g.due) return;
      if (gongciIsLowSkipped(st, w, o.tierOf, o.includeLow)) return;
      const due = gongciEffectiveDue(st, g, boundary);
      if (dayKey(due, boundary) <= today) return;
      if (!min || due < min) min = due;
    });
    return min;
  }

  /* 旧版三档（兼容旧调用）：passed/verified/weak 加上 excluded 才是完整总表。
     新统计页请用 gongciStatus（状态五类）与 gongciValueTiers（价值三档），两套口径分开显示。 */
  function gongciTiers(st, allWords, opts) {
    const o = opts || {};
    const list = Array.isArray(allWords) ? allWords : [];
    const ws = (st && st.words) || {};
    let passed = 0, verified = 0, weak = 0, excluded = 0, passedTouched = 0, untouched = 0;
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const w = String(list[i] == null ? '' : list[i]).trim().toLowerCase();
      if (!w || seen[w]) continue;
      seen[w] = true;
      const g = st && st.gongci && st.gongci[w];
      if (g && g.excluded) { excluded++; continue; }
      if (gongciIsWeak(st, w, { tierOf: o.tierOf, includeLow: o.includeLow })) { weak++; continue; }
      if (g && g.known) { verified++; continue; }
      passed++;
      if (ws[w] && (ws[w].reps || 0) > 0) passedTouched++; else untouched++;
    }
    return { total: passed + verified + weak + excluded, passed: passed, verified: verified, weak: weak,
             excluded: excluded, passedTouched: passedTouched, untouched: untouched };
  }

  /* 状态五类（互斥，优先级：已排除 > 薄弱 > 已验证认识 > 已过完未验证 > 未接触），五类之和 = 全量词数。 */
  function gongciStatus(st, allWords, opts) {
    const o = opts || {};
    const list = Array.isArray(allWords) ? allWords : [];
    const ws = (st && st.words) || {};
    const out = { total: 0, excluded: 0, weak: 0, verified: 0, passed: 0, untouched: 0 };
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const w = String(list[i] == null ? '' : list[i]).trim().toLowerCase();
      if (!w || seen[w]) continue;
      seen[w] = true;
      out.total++;
      const g = st && st.gongci && st.gongci[w];
      if (g && g.excluded) { out.excluded++; continue; }
      if (gongciIsWeak(st, w, { tierOf: o.tierOf, includeLow: o.includeLow })) { out.weak++; continue; }
      if (g && g.known) { out.verified++; continue; }
      if (ws[w] && (ws[w].reps || 0) > 0) { out.passed++; continue; }
      out.untouched++;
    }
    return out;
  }

  /* 价值三档（数据文件驱动，和状态五类是两套口径）：prod 产出词 / rec 认读词 / low 低价值词，和为全量。 */
  function gongciValueTiers(allWords, opts) {
    const o = opts || {};
    const tierOf = gcTierOf(o.tierOf);
    const list = Array.isArray(allWords) ? allWords : [];
    const out = { total: 0, prod: 0, rec: 0, low: 0 };
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const w = String(list[i] == null ? '' : list[i]).trim().toLowerCase();
      if (!w || seen[w]) continue;
      seen[w] = true;
      out.total++;
      const t = tierOf(w);
      if (t === 'prod') out.prod++;
      else if (t === 'low') out.low++;
      else out.rec++;
    }
    return out;
  }

  /* 历史拼写误判审计：旧版没有 mode 字段，旧版抽查只考拼写、旧版挖空也全是拼写。
     仅当某个词的最后一条状态事件是无 mode 的 spot_fail / 非 weekly cloze_wrong 时才纠偏；
     绝不猜它「真认识」或「真不认识」，只撤销拼写判词、回到未验证待认义复测。 */
  function gongciLegacyRectifications(events) {
    const list = Array.isArray(events) ? events : [];
    const lastFail = {};
    const boundary = 4;
    for (let n = 0; n < list.length; n++) {
      const ev = list[n];
      if (!ev || !ev.w) continue;
      const type = ev.type;
      const relevant = type === 'screen_known' || type === 'screen_unknown' || type === 'screen_undo' ||
        type === 'cloze_correct' || type === 'cloze_wrong' || type === 'cloze_appeal' ||
        type === 'gongci_add' || type === 'gongci_exclude' || type === 'gongci_include' ||
        type === 'gongci_rectify' || type === 'gongci_skip';
      if (!relevant) continue;
      const legacyFail = !ev.mode && (
        (type === 'screen_unknown' && ev.kind === 'spot_fail') ||
        (type === 'cloze_wrong' && ev.kind !== 'weekly')
      );
      if (legacyFail) lastFail[ev.w] = ev;
      else delete lastFail[ev.w];
    }
    const out = [];
    Object.keys(lastFail).sort().forEach(function (w) {
      const ev = lastFail[w];
      const ts = Number(ev.ts) || 0;
      const day = ev.day || dayKey(ts, boundary);
      out.push({ type: 'gongci_rectify', w: w, day: day, ts: ts + 1,
                 kind: 'legacy-spelling', to: 'unverified',
                 src: ev.id || eventId(ev) });
    });
    return out;
  }
  function gongciLegacyAudit(events) {
    const list = Array.isArray(events) ? events : [];
    const spot = {}, cloze = {}, corrected = {};
    list.forEach(function (ev) {
      if (!ev || !ev.w) return;
      if (ev.type === 'gongci_rectify' && ev.kind === 'legacy-spelling') { corrected[ev.w] = 1; return; }
      if (ev.mode) return;
      if (ev.type === 'screen_unknown' && ev.kind === 'spot_fail') spot[ev.w] = 1;
      if (ev.type === 'cloze_wrong' && ev.kind !== 'weekly') cloze[ev.w] = 1;
    });
    const words = Object.keys(Object.assign({}, spot, cloze)).sort();
    return { spotFail: Object.keys(spot).length, clozeWrong: Object.keys(cloze).length,
             words: words, corrected: Object.keys(corrected).sort() };
  }

  function gcHash32(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    /* FNV-1a 低位对连续词表有偏（实测 20% 命中），做一轮 murmur3 雪崩混合再取模。 */
    h ^= h >>> 16; h = Math.imul(h, 2246822507);
    h ^= h >>> 13; h = Math.imul(h, 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  }

  /* 认识的词 10% 当场挖空抽查：按 日|词 确定性取模，同一天两台设备抽到同一批。 */
  function gongciSpotSelected(word, day) {
    return gcHash32(String(day || '') + '|' + String(word || '').toLowerCase()) % 10 === 0;
  }

  /* 周留存复测：每周最多抽 20 个 7 天前攻过的词（7天前做过挖空、未到已验证认识），
     只作留存度量，事件 kind='weekly' 不改间隔/不碰接触账。 */
  function gongciWeekly(st, opts) {
    const o = opts || {};
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const day = dayKey(now, boundary);
    const wk = weekKey(day);
    const bucket = (st && st.gcWeekly && st.gcWeekly[wk]) || {};
    const done = Object.keys(bucket).length;
    const remain = Math.max(0, GC_WEEKLY_SIZE - done);
    if (!remain) return [];
    const gc = (st && st.gongci) || {};
    const cands = [];
    Object.keys(gc).forEach(function (w) {
      const g = gc[w];
      if (!g || g.excluded || !g.screened || g.known) return;
      if (gongciIsLowSkipped(st, w, o.tierOf, o.includeLow)) return;
      if (bucket[w] !== undefined) return;
      const at = g.gradedAt || 0;
      if (!at) return;
      const d = dayKey(at, boundary);
      if (dayDiff(d, day) >= 7) cands.push(w);
    });
    cands.sort(function (a, b) {
      const ha = gcHash32(wk + '|' + a), hb = gcHash32(wk + '|' + b);
      return ha - hb || (a < b ? -1 : a > b ? 1 : 0);
    });
    return cands.slice(0, remain);
  }

  /* 今日攻词口径唯一出口（界面所有数字都从这里取）：
     - 今日词表 = 今天实际读完句子的全部目标词（contact 事件句号集合按句序去重）
     - 全量 N = 实测 A + 跳过 B（B 分已认识 / 保温中 / 到期顺延）
     - 真认识率 = 实测中认识数 / 实测数（分母不含跳过，UI 需注明）
     - reviewQueue 受每日 30 封顶，超出进入 reviewDeferred 顺延并明示
     - learnQueue 受每日 40 负荷闸，超出进入 learnDeferred 顺延并明示 */
  function gongciToday(st, opts) {
    const o = opts || {};
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const boundary = Number.isInteger(o.boundaryHour) ? o.boundaryHour : 4;
    const today = dayKey(now, boundary);
    const dg = (st && st.gcDaily && st.gcDaily[today]) || {};
    const gc = (st && st.gongci) || {};
    const ws = (st && st.words) || {};
    const tierOf = gcTierOf(o.tierOf);
    const count = function (m) { return m ? Object.keys(m).length : 0; };
    const keysSet = function (m) { const s = {}; if (m) Object.keys(m).forEach(function (w) { s[w] = 1; }); return s; };
    const isExcluded = function (w) { return !!(gc[w] && gc[w].excluded); };
    const includeLow = !!o.includeLow;
    const isLow = function (w) { return !isExcluded(w) && gongciIsLowSkipped(st, w, tierOf, includeLow); };

    /* 今日句号集合（当天实际完成通读的 contact 事件，多次/混合模式均合并去重）。 */
    const dayMap = (st && st.daySentIds && st.daySentIds[today]) || {};
    const sentIds = Object.keys(dayMap).map(function (x) { return Number(x); })
      .filter(function (n) { return Number.isFinite(n); }).sort(function (a, b) { return a - b; });
    const todayWords = [];
    const wordFirst = {};
    const wordSentCount = {};
    const seenW = {};
    if (typeof o.wordsOf === 'function' && sentIds.length) {
      sentIds.forEach(function (s) {
        const list = o.wordsOf(s) || [];
        const ts = Number(dayMap[String(s)]) || 0;
        const localSeen = {};
        list.forEach(function (raw) {
          const w = String(raw == null ? '' : raw).trim().toLowerCase();
          if (!w) return;
          if (!(w in wordFirst) || (ts && ts < wordFirst[w])) wordFirst[w] = ts;
          if (!localSeen[w]) { localSeen[w] = 1; wordSentCount[w] = (wordSentCount[w] || 0) + 1; }
          if (!seenW[w]) { seenW[w] = 1; todayWords.push(w); }
        });
      });
    } else if (Array.isArray(o.words)) {
      /* 兼容旧调用/单测：没有 contact 句号时直接把 words 当作候选词表。 */
      o.words.forEach(function (raw) {
        const w = String(raw == null ? '' : raw).trim().toLowerCase();
        if (!w || seenW[w]) return;
        seenW[w] = 1; todayWords.push(w);
        wordFirst[w] = 0; wordSentCount[w] = 1;
      });
    }
    const todaySet = seenW;

    const freshKnown = keysSet(dg.gcKnown);
    const freshUnknown = keysSet(dg.gcUnknown);
    const appealed = keysSet(dg.gcAppealed);
    const reviewed = keysSet(dg.gcReview);
    const reviewOk = keysSet(dg.gcReviewOk);
    const reviewWrong = keysSet(dg.gcReviewWrong);
    const reviewSkip = keysSet(dg.gcReviewSkip);
    const screenSkip = keysSet(dg.gcScreenSkip);
    const learnedSet = keysSet(dg.gcLearned);
    const clozeSkipSet = keysSet(dg.gcClozeSkip);
    const learnSkipMap = dg.gcLearnSkip || {};
    const skipAnyMap = dg.gcSkipAny || {};

    /* 到期复习（每日封顶 30；今日已复习/今日已跳过的词都从今日队列移除，
       跳过的词不记完成、不改到期日，明天自然再出现）。 */
    const dueAll = gongciDue(st, { now: now, boundaryHour: boundary, tierOf: tierOf, includeLow: includeLow });
    const reviewDoneWords = Object.keys(reviewed).filter(function (w) { return !isExcluded(w) && !isLow(w); });
    const reviewDone = reviewDoneWords.length;
    const reviewAllow = Math.max(0, GC_REVIEW_CAP - reviewDone);
    const dueAvailable = dueAll.filter(function (w) { return !reviewed[w] && !reviewSkip[w]; });
    const reviewQueue = dueAvailable.slice(0, reviewAllow);
    /* 「最近查过」自动加入次日复习队列（2026-12-18）：查词记录到期的词不是 SRS 到期词，
       直接追加在今日复习队列之后（已排除 / 低价值 / 今天已复习或已跳过的不重复进）。 */
    const extraReviewWords = [];
    if (Array.isArray(o.extraReview)) {
      o.extraReview.forEach(function (raw) {
        const w = String(raw == null ? '' : raw).trim().toLowerCase();
        if (!w || isExcluded(w) || isLow(w) || reviewed[w] || reviewSkip[w]) return;
        if (reviewQueue.indexOf(w) >= 0 || extraReviewWords.indexOf(w) >= 0) return;
        extraReviewWords.push(w);
      });
      extraReviewWords.forEach(function (w) { reviewQueue.push(w); });
    }
    const dueDeferredList = dueAvailable.slice(reviewAllow);
    const dueDeferredSet = {};
    dueDeferredList.forEach(function (w) { dueDeferredSet[w] = 1; });
    const dueAllSet = {};
    dueAll.forEach(function (w) { dueAllSet[w] = 1; });
    const reviewSkippedAll = Object.keys(reviewSkip).filter(function (w) { return !isExcluded(w) && !isLow(w); });

    const paused = gongciPauseState(st, { now: now, boundaryHour: boundary });
    const skippedKnown = [], skippedBaowen = [], skippedDeferred = [], skippedUser = [];
    const lowValueWords = [], lowValueTested = [], excludedToday = [];
    const screenPending = [];
    const testedWords = [];
    const screenKnownList = [], screenUnknownList = [];
    todayWords.forEach(function (w) {
      const g = gc[w];
      const reps = (ws[w] && ws[w].reps) || 0;
      /* 口径优先级：已排除 > 低价值 > 实测 / 跳过 / 待测。两套「三档」不混用。 */
      if (g && g.excluded) { excludedToday.push(w); return; }
      if (isLow(w)) {
        lowValueWords.push(w);
        const lowTested = !!(freshKnown[w] || freshUnknown[w] || appealed[w] || reviewed[w]);
        if (lowTested) lowValueTested.push(w);
        return;
      }
      if (screenSkip[w] || reviewSkip[w]) { skippedUser.push(w); return; }
      let tested = !!(freshKnown[w] || freshUnknown[w] || appealed[w] || reviewed[w]);
      if (!tested) {
        if (g && g.known) { skippedKnown.push(w); return; }
        if (reps >= MASTER_REPS) { skippedBaowen.push(w); return; }
        if (dueAllSet[w]) {
          if (dueDeferredSet[w]) skippedDeferred.push(w);
          /* 否则它是今天待复习的到期词，由复习轮接手（不入测一测待测，也不跳过）。 */
          return;
        }
        screenPending.push(w);
      } else {
        testedWords.push(w);
        let isKnown = false;
        if (appealed[w]) isKnown = true;
        else if (freshKnown[w]) isKnown = true;
        else if (freshUnknown[w]) isKnown = false;
        else if (reviewOk[w]) isKnown = true;
        else if (reviewWrong[w]) isKnown = false;
        if (isKnown) screenKnownList.push(w); else screenUnknownList.push(w);
      }
    });

    /* 待学队列：不认识且未做过认义验证；按价值排序（产出词 → 认读词），同档内今天首次接触优先、
       今日出现句数多优先；学一学第一次跳过移到今日队尾、第二次跳过顺延明天（今天不再出现）；
       每日 40 负荷闸仍然保留。 */
    const wordStats = { firstToday: wordFirst, sentCount: wordSentCount };
    const learnAllRaw = gongciLearn(st, { stats: wordStats, tierOf: tierOf, includeLow: includeLow });
    const learnDeferredSkipList = [];
    const learnCandidates = learnAllRaw.filter(function (w) {
      if (learnedSet[w] || clozeSkipSet[w]) return false;
      if ((Number(learnSkipMap[w]) || 0) >= 2) { learnDeferredSkipList.push(w); return false; }
      return true;
    });
    const learnOrig = {};
    learnCandidates.forEach(function (w, i) { learnOrig[w] = i; });
    const tierRank = function (w) { const t = tierOf(w); return t === 'prod' ? 0 : (t === 'rec' ? 1 : 2); };
    learnCandidates.sort(function (a, b) {
      return (tierRank(a) - tierRank(b)) ||
             (((Number(learnSkipMap[a]) || 0) > 0 ? 1 : 0) - ((Number(learnSkipMap[b]) || 0) > 0 ? 1 : 0)) ||
             (learnOrig[a] - learnOrig[b]);
    });
    const learnDone = count(dg.gcLearned);
    const learnAllow = Math.max(0, GC_LEARN_CAP - learnDone);
    const learnQueue = learnCandidates.slice(0, learnAllow);
    const learnDeferredCap = learnCandidates.slice(learnAllow);
    const learnDeferredList = learnDeferredCap.concat(learnDeferredSkipList);
    const learnSkipOnce = Object.keys(learnSkipMap).filter(function (w) {
      return Number(learnSkipMap[w]) === 1 && !learnedSet[w] && !clozeSkipSet[w] && !isExcluded(w) && !isLow(w);
    });

    /* 历史已过完未验证（所有已接触 ≥1 次但从未攻词，排除今日词、已排除词、低价值词）。 */
    const allWordsSeen = {};
    const historyUnverified = [];
    const allWords = [];
    const pushAll = function (arr) {
      (arr || []).forEach(function (raw) {
        const w = String(raw == null ? '' : raw).trim().toLowerCase();
        if (!w || allWordsSeen[w]) return;
        allWordsSeen[w] = 1; allWords.push(w);
      });
    };
    if (Array.isArray(o.allWords)) pushAll(o.allWords);
    else if (Array.isArray(o.words)) pushAll(o.words);
    else pushAll(Object.keys(ws));
    allWords.forEach(function (w) {
      if (todaySet[w]) return;
      const slot = ws[w];
      const g = gc[w];
      if (g && g.excluded) return;
      if (isLow(w)) return;
      if (slot && (slot.reps || 0) >= 1 && !(g && (g.screened || g.known))) historyUnverified.push(w);
    });
    historyUnverified.sort(function (a, b) {
      return ((ws[b] && ws[b].reps) || 0) - ((ws[a] && ws[a].reps) || 0) ||
             (a < b ? -1 : a > b ? 1 : 0);
    });

    const lastScreenAt = Number(dg.gcLastScreenAt) || 0;
    const screenAdded = lastScreenAt > 0 ? screenPending.filter(function (w) {
      return (wordFirst[w] || 0) > lastScreenAt;
    }).length : 0;

    const valueTiers = gongciValueTiers(allWords, { tierOf: tierOf });
    const tiers = gongciTiers(st, allWords, { tierOf: tierOf, includeLow: includeLow });
    const status = gongciStatus(st, allWords, { tierOf: tierOf, includeLow: includeLow });
    const weakCount = status.weak;
    const testedCount = testedWords.length;
    const knownCount = screenKnownList.length;
    const unknownCount = screenUnknownList.length;
    const trueRate = testedCount > 0 ? knownCount / testedCount : null;
    const screenDen = testedCount + screenPending.length;
    const skippedCount = skippedKnown.length + skippedBaowen.length + skippedDeferred.length + skippedUser.length;

    /* 存量低价值词：曾经测过/学过但按新规则默认不进复习/学一学队列的，自动过滤掉（不要求逐个点）。 */
    const lowValueAutoRemoved = [];
    const excludedWords = [];
    Object.keys(gc).forEach(function (w) {
      const g = gc[w];
      if (!g) return;
      if (g.excluded) { excludedWords.push(w); return; }
      if (gongciIsLowSkipped(st, w, tierOf, includeLow) && (g.screened || g.known || g.lastResult || g.due || g.weak)) {
        lowValueAutoRemoved.push(w);
      }
    });
    lowValueAutoRemoved.sort();
    excludedWords.sort();

    /* 今日用户真正按过「跳过」的词（不含因低价值/已排除自动跳过的），供完成页「跳过 N 个，未完成」。 */
    const skipIncompleteSeen = {};
    Object.keys(skipAnyMap).forEach(function (w) {
      if (isExcluded(w) || isLow(w)) return;
      /* 学一学跳过一次后最终完成了认义验证：不算未完成；验证环节跳过仍算未完成。 */
      if (learnedSet[w] && !clozeSkipSet[w]) return;
      skipIncompleteSeen[w] = 1;
    });
    learnDeferredSkipList.forEach(function (w) { skipIncompleteSeen[w] = 1; });
    const skippedIncomplete = Object.keys(skipIncompleteSeen).sort();

    /* 明日到期（按暂停顺延后的到期日算；低价值与已排除词不占名额）。 */
    const tomorrow = addDaysKey(today, 1);
    let dueTomorrow = 0;
    Object.keys(gc).forEach(function (w) {
      const g = gc[w];
      if (!g || g.excluded || !g.screened || g.known || !g.lastResult || !g.due) return;
      if (gongciIsLowSkipped(st, w, tierOf, includeLow)) return;
      const eff = gongciEffectiveDue(st, g, boundary);
      if (dayKey(eff, boundary) === tomorrow) dueTomorrow++;
    });

    const reviewDeferred = dueDeferredList.length;
    const reviewTotal = reviewDone + reviewQueue.length;
    return {
      day: today,
      paused: paused.active,
      pauseUntilDay: paused.untilDay,
      pauseLeftDays: paused.leftDays,
      pauseUntil: paused.untilTs,
      sentencesDone: sentIds.length,
      todayWords: todayWords,
      totalWords: todayWords.length,
      screenAll: todayWords.length,
      screened: testedCount,
      screenTested: testedWords,
      screenTestedCount: testedCount,
      screenKnown: screenKnownList,
      screenUnknown: screenUnknownList,
      screenKnownCount: knownCount,
      screenUnknownCount: unknownCount,
      known: knownCount,
      unknown: unknownCount,
      correct: count(dg.gcCorrect),
      wrong: count(dg.gcWrong),
      screenPending: screenPending,
      screen: screenPending,
      screenAdded: screenAdded,
      screenDen: screenDen,
      skippedKnown: skippedKnown,
      skippedBaowen: skippedBaowen,
      skippedDeferred: skippedDeferred,
      skippedUser: skippedUser,
      skippedCount: skippedCount,
      skippedIncomplete: skippedIncomplete,
      skippedIncompleteCount: skippedIncomplete.length,
      lowValueWords: lowValueWords,
      lowValueCount: lowValueWords.length,
      lowValueTested: lowValueTested,
      lowValueTestedCount: lowValueTested.length,
      lowValueSkipped: lowValueWords.length - lowValueTested.length,
      lowValueAutoRemoved: lowValueAutoRemoved,
      lowValueStored: lowValueAutoRemoved,
      excludedToday: excludedToday,
      excludedCount: excludedToday.length,
      excludedWords: excludedWords,
      excludedAll: excludedWords,
      recognitionRate: trueRate,
      trueRate: trueRate,
      reviewAllDue: dueAll.length,
      reviewQueue: reviewQueue,
      due: reviewQueue,
      reviewDue: reviewQueue.length,
      reviewDone: reviewDone,
      reviewDoneWords: reviewDoneWords,
      reviewTotal: reviewTotal,
      reviewDeferred: reviewDeferred,
      lookupReviewWords: extraReviewWords,
      reviewDeferredWords: dueDeferredList,
      reviewSkipped: reviewSkippedAll,
      reviewSkippedCount: reviewSkippedAll.length,
      learnAll: learnCandidates,
      learnQueue: learnQueue,
      learn: learnQueue,
      learnDone: learnDone,
      learnDeferred: learnDeferredList.length,
      learnDeferredWords: learnDeferredList,
      learnDeferredSkipWords: learnDeferredSkipList,
      learnSkipOnce: learnSkipOnce,
      learnTotal: learnDone + learnCandidates.length + learnDeferredSkipList.length,
      historyUnverified: historyUnverified,
      historyUnverifiedCount: historyUnverified.length,
      weakCount: weakCount,
      tiers: tiers,
      status: status,
      valueTiers: valueTiers,
      dueTomorrow: dueTomorrow,
      nextDue: gongciNextDue(st, { now: now, boundaryHour: boundary, tierOf: tierOf, includeLow: includeLow }),
      target: clampGongciTarget(o.target != null ? o.target : (st && st.gongciTarget)),
      wordFirst: wordFirst,
      wordSentCount: wordSentCount,
    };
  }

  /* 今天是否已经收工：未暂停、到期复习清空、测一测无待测、待学队列清空。
     到期顺延 / 不认识 >40 的顺延词不进今天队列，收工态在完成页单独明示。 */
  function gongciIsDone(st, opts) {
    const t = gongciToday(st, opts);
    if (t.paused) return false;
    return t.reviewDue === 0 && t.screenPending.length === 0 && t.learnQueue.length === 0;
  }

  /* ---- 认义题（v2：默认验证方式）----
     规则：正确答案 = 该词在今日原句译文里对应的义项；干扰项必须同词性、同档难度优先、
     不能是近义词、不能是该词另一个也成立的义项。无足够干净选项时返回 mode:'self'，
     由界面降级为「显示词 + 原句，用户自评认识/不认识」，绝不硬凑。 */
  function gcNormPos(pos) {
    const p = String(pos || '').trim().toLowerCase();
    if (!p) return '';
    if (p === 'v.' || p === 'vt.' || p === 'vi.' || p === 'verb') return 'v.';
    if (p === 'n.' || p === 'noun') return 'n.';
    if (p === 'adj.' || p === 'adjective') return 'adj.';
    if (p === 'adv.' || p === 'adverb') return 'adv.';
    if (p === 'phr.' || p === 'phrase' || p === 'phr') return 'phr.';
    if (p === 'prep.' || p === 'conj.' || p === 'pron.' || p === 'num.' || p === 'art.' || p === 'int.' || p === 'aux.') return p;
    return p;
  }
  function gongciSplitMeaning(m) {
    const raw = String(m || '').trim();
    if (!raw) return [];
    const parts = raw.split(/[；;]/).map(function (x) { return x.trim(); }).filter(Boolean);
    const out = [];
    let curPos = '';
    const rx = /^((?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|aux|phr|phrase|abbr)\.)\s*/i;
    parts.forEach(function (part) {
      let text = part;
      const pm = text.match(rx);
      if (pm) { curPos = gcNormPos(pm[1]); text = text.slice(pm[0].length).trim(); }
      if (!text) return;
      out.push({ pos: curPos, sense: text, full: (curPos ? curPos + ' ' : '') + text });
    });
    return out;
  }
  function gcCjkChars(str) {
    const out = {};
    const stop = '的地得了着和与及或之其被把让给对向于在以到从为等也都就还而但却很更最';
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (/[\u4e00-\u9fff]/.test(ch) && stop.indexOf(ch) < 0) out[ch] = 1;
    }
    return out;
  }
  function gcGlossOverlap(a, b) {
    const na = String(a || '').replace(/[\s，,。.;；、（）()【】\[\]「」"“”]/g, '');
    const nb = String(b || '').replace(/[\s，,。.;；、（）()【】\[\]「」"“”]/g, '');
    if (!na || !nb) return false;
    if (na === nb || (na.length >= 2 && nb.indexOf(na) >= 0) || (nb.length >= 2 && na.indexOf(nb) >= 0)) return true;
    const ca = gcCjkChars(na), cb = gcCjkChars(nb);
    const ka = Object.keys(ca);
    for (let i = 0; i < ka.length; i++) if (cb[ka[i]]) return true;
    const ea = (na.toLowerCase().match(/[a-z]{2,}/g) || []);
    const eb = (nb.toLowerCase().match(/[a-z]{2,}/g) || []);
    for (let i = 0; i < ea.length; i++) if (eb.indexOf(ea[i]) >= 0) return true;
    return false;
  }
  /* 更严格的「同义/重复」判定：只在整串包含或共享 ≥2 个汉字时算重复（用于干扰项之间去重，
     避免「发动机 / 涡轮机」共享一个「机」就被当成重复项丢掉） */
  function gcStrongOverlap(a, b) {
    const na = String(a || '').replace(/[\s，,。.;；、（）()【】\[\]「」"“”]/g, '');
    const nb = String(b || '').replace(/[\s，,。.;；、（）()【】\[\]「」"“”]/g, '');
    if (!na || !nb) return false;
    if (na === nb || (na.length >= 2 && nb.indexOf(na) >= 0) || (nb.length >= 2 && na.indexOf(nb) >= 0)) return true;
    const ca = gcCjkChars(na), cb = gcCjkChars(nb);
    let shared = 0;
    Object.keys(ca).forEach(function (k) { if (cb[k]) shared++; });
    return shared >= 2;
  }
  function gcSynonymsFromNote(note) {
    const s = String(note || '');
    const out = [];
    const rx = /(?:同义词|近义词)\s*[:：]\s*([^；;。\n]*)/g;
    let m;
    while ((m = rx.exec(s))) {
      const seg = m[1] || '';
      seg.split(/[、,，/]/).forEach(function (chunk) {
        const em = String(chunk).match(/[A-Za-z][A-Za-z' -]*/g);
        if (!em) return;
        em.forEach(function (w) {
          const t = w.trim().toLowerCase();
          if (t) out.push(t);
        });
      });
    }
    return out;
  }
  function gongciMeaningQuestion(word, info, pool, opts) {
    const o = opts || {};
    const w = String(word || '').trim().toLowerCase();
    const wInfo = info || {};
    const senses = gongciSplitMeaning(wInfo.m);
    const zh = String(o.zh || '');
    if (!w || !senses.length) return { mode: 'self', word: w, reason: 'no-meaning' };
    /* 1) 选今日原句译文里对应的义项（字符/双字重合打分，同分取先出现的义项） */
    let bestIdx = 0, bestScore = 0;
    const zhClean = zh.replace(/[\s，,。.;；、！？!?：:（）()]/g, '');
    const zhBigrams = {};
    for (let i = 0; i + 1 < zhClean.length; i++) zhBigrams[zhClean.slice(i, i + 2)] = 1;
    senses.forEach(function (sn, i) {
      const senseClean = sn.sense.replace(/[\s，,。.;；、！？!?：:（）()]/g, '');
      const sc = gcCjkChars(senseClean);
      let score = 0;
      Object.keys(sc).forEach(function (ch) { if (zhClean.indexOf(ch) >= 0) score += 1; });
      let bg = 0;
      for (let k = 0; k + 1 < senseClean.length; k++) {
        if (zhBigrams[senseClean.slice(k, k + 2)]) bg += 2;
      }
      score += bg;
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    });
    let correctSense = senses[bestIdx];
    /* 课文语境义优先（2026-12-18）：调用方传入该词所在句的语境义（如 orientation=迎新/入学介绍），
       正确项必须取语境义，不能拿词条首义「方向」当正确答案。 */
    const ctxRaw = String(o.contextSense || '').trim();
    if (ctxRaw) {
      const ctxList = gongciSplitMeaning(ctxRaw);
      if (ctxList.length) {
        const ctxPos = gcNormPos(ctxList[0].pos) || gcNormPos(senses[bestIdx].pos) || gcNormPos(senses[0].pos);
        const ctxSenseText = ctxList.map(function (x) { return x.sense; }).join('；');
        correctSense = { pos: ctxPos, sense: ctxSenseText, full: (ctxPos ? ctxPos + ' ' : '') + ctxSenseText };
      }
    }
    const correctPos = gcNormPos(correctSense.pos);
    if (!correctPos) return { mode: 'self', word: w, reason: 'no-pos', sense: correctSense };
    const need = Math.max(3, Math.min(5, Number(o.count) || 4) - 1);
    const tierOf = typeof o.tierOf === 'function' ? o.tierOf : function (x) {
      const it = pool && !Array.isArray(pool) ? pool[x] : null;
      return (it && it.tier) || 'rec';
    };
    const correctTier = tierOf(w) || 'rec';
    const ownSenses = senses.map(function (x) { return x.sense; });
    const ownSyn = gcSynonymsFromNote(wInfo.note);
    /* 相关词集合：调用方传入同章词（同语境）+ 词形/词干相近的词。
       干扰项只从「同章同词性」或「形近同词性」里取，绝不拿全书随机词凑数（如 铃/恐怖/磨坊）。 */
    const relatedSet = {};
    if (Array.isArray(o.relatedWords)) o.relatedWords.forEach(function (x) { const k = String(x || '').trim().toLowerCase(); if (k) relatedSet[k] = 1; });
    const nearSet = {};
    if (Array.isArray(o.nearWords)) o.nearWords.forEach(function (x) { const k = String(x || '').trim().toLowerCase(); if (k) nearSet[k] = 1; });
    const stemOf = function (x) { const t = String(x || '').toLowerCase(); return t.length >= 5 ? t.slice(0, 4) : t.slice(0, 2); };
    const formSimilar = function (a, b) {
      const x = String(a || '').toLowerCase(), y = String(b || '').toLowerCase();
      if (!x || !y || x === y) return false;
      if (stemOf(x) === stemOf(y) && stemOf(x).length >= 2) return true;
      if (Math.min(x.length, y.length) >= 4 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0)) return true;
      /* 简单编辑距离（<=2 且长度 >=4） */
      if (Math.min(x.length, y.length) < 4 || Math.abs(x.length - y.length) > 2) return false;
      let prev = new Array(y.length + 1);
      for (let j = 0; j <= y.length; j++) prev[j] = j;
      for (let i = 1; i <= x.length; i++) {
        const cur = [i];
        for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        prev = cur;
      }
      return prev[y.length] <= 2;
    };
    const related = function (cw) { return !!(relatedSet[cw] || formSimilar(w, cw)); };
    const entries = [];
    if (Array.isArray(pool)) {
      pool.forEach(function (it) {
        if (!it) return;
        const cw = String(it.w || it.word || '').trim().toLowerCase();
        if (!cw) return;
        entries.push({ w: cw, m: it.m || '', note: it.note || '', tier: it.tier || tierOf(cw) || 'rec' });
      });
    } else if (pool && typeof pool === 'object') {
      Object.keys(pool).forEach(function (cw) {
        const it = pool[cw] || {};
        if (it && it.m) entries.push({ w: String(cw).toLowerCase(), m: it.m || '', note: it.note || '', tier: tierOf(cw) || 'rec' });
      });
    }
    const cands = [];
    const fallbackCands = [];
    /* 同词另一义项（如 orientation 课文语境是「迎新」，词典里的「方向」可做最佳干扰项）：
       仅当语境义不是词典释义的别名（含词典释义之外的新语素）时才启用，避免把
       「耐用的 / 持久的」这种同义别名当成错误选项造成歧义。 */
    const ctxHasNew = (function () {
      if (!ctxRaw) return false;
      const base = String(wInfo.m || '');
      const cm = gcCjkChars(String(correctSense.sense || ''));
      return Object.keys(cm).some(function (ch) { return base.indexOf(ch) < 0; });
    })();
    if (ctxHasNew) senses.forEach(function (sn) {
      if (gcNormPos(sn.pos) !== correctPos) return;
      if (gcGlossOverlap(sn.sense, correctSense.sense)) return;
      const text = correctPos + ' ' + sn.sense;
      if (gcGlossOverlap(text, correctSense.sense)) return;
      for (let i = 0; i < cands.length; i++) if (gcStrongOverlap(cands[i].sense, sn.sense)) return;
      cands.push({ w: w, text: text, sense: sn.sense, pos: correctPos, tier: correctTier, rel: -1 });
    });
    entries.forEach(function (en) {
      if (en.w === w) return;
      if (en.tier === 'low') return;                 // 低价值词不做干扰项
      /* 同段相邻词优先（允许跨价值档；低价值词仍维持原规则：不互相当干扰项），其余保持同价值档 */
      if (en.tier !== correctTier && !(nearSet[en.w] && correctTier !== 'low')) return;
      const cs = gongciSplitMeaning(en.m);
      if (!cs.length) return;
      const samePos = cs.filter(function (x) { return gcNormPos(x.pos) === correctPos; });
      if (!samePos.length) return;
      /* 不能是近义词 / 该词另一个成立义项 / 与任一义项意思重叠 */
      if (ownSyn.indexOf(en.w) >= 0) return;
      if (gcSynonymsFromNote(en.note).indexOf(w) >= 0) return;
      let bad = false;
      samePos.forEach(function (s) {
        if (bad) return;
        ownSenses.forEach(function (os) { if (gcGlossOverlap(s.sense, os)) bad = true; });
      });
      if (bad) return;
      const text = correctPos + ' ' + samePos[0].sense;
      if (gcStrongOverlap(text, correctSense.sense)) return;
      /* 干扰项排序：形近优先，其次中文义项有共同语素（近义/同类），再其次是同章同词性词 */
      const zhShared = (function (a, b) {
        const STOP = '的地得了着过和与及或是不有在为人事物之其也很都就还要会能可以把被让给对向从到于以为所者等各每';
        const ca = Object.keys(gcCjkChars(a)), cb = gcCjkChars(b);
        for (let i = 0; i < ca.length; i++) if (cb[ca[i]] && STOP.indexOf(ca[i]) < 0) return true;
        return false;
      })(samePos[0].sense, correctSense.sense);
      const relScore = formSimilar(w, en.w) ? 0 : (zhShared ? 1 : (nearSet[en.w] ? 2 : 3));
      const item = { w: en.w, text: text, sense: samePos[0].sense, pos: correctPos, tier: en.tier, rel: relScore };
      if (related(en.w)) cands.push(item);
      else fallbackCands.push(item);
    });
    /* 极小样本（如测试夹具只有 2 个词）或本章同词性词不够时，才允许用全书同词性同档兜底；
       正常六章大词表永远走上面「同章 / 形近」的严格池，不会退化成随机选项。 */
    if (cands.length < need && o.fallbackRelated && fallbackCands.length) {
      fallbackCands.slice(0, need).forEach(function (x) { x.rel = 2; cands.push(x); });
    }
    if (cands.length < need) {
      return { mode: 'self', word: w, reason: 'insufficient-unambiguous-options',
               sense: correctSense, available: cands.length };
    }
    /* 确定性选 3 个干扰项 + 确定性打乱选项顺序（同一天两台设备同一题） */
    const seed = String(o.day || '') + '|' + w;
    cands.sort(function (a, b) {
      return (a.rel - b.rel) || (gcHash32(seed + '|' + a.w) - gcHash32(seed + '|' + b.w)) || (a.w < b.w ? -1 : a.w > b.w ? 1 : 0);
    });
    const picked = [];
    for (let i = 0; i < cands.length && picked.length < need; i++) {
      const c = cands[i];
      let dup = false;
      for (let j = 0; j < picked.length; j++) {
        if (gcStrongOverlap(c.sense, picked[j].sense)) { dup = true; break; }
      }
      if (!dup) picked.push(c);
    }
    if (picked.length < need) {
      return { mode: 'self', word: w, reason: 'insufficient-unambiguous-options',
               sense: correctSense, available: picked.length };
    }
    const all = [{ w: w, text: correctSense.full, sense: correctSense.sense, correct: true }]
      .concat(picked.map(function (c) { return { w: c.w, text: c.text, sense: c.sense, correct: false }; }));
    all.sort(function (a, b) {
      const ha = gcHash32(seed + '|opt|' + a.text), hb = gcHash32(seed + '|opt|' + b.text);
      return (ha - hb) || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0);
    });
    let answerIndex = 0;
    const options = all.map(function (x, i) {
      if (x.correct) answerIndex = i;
      return { w: x.w, text: x.text, sense: x.sense, correct: !!x.correct };
    });
    return { mode: 'meaning', word: w, pos: correctPos, sense: correctSense,
             senseFull: correctSense.full, contextSense: ctxRaw, options: options, answerIndex: answerIndex,
             source: ctxRaw ? 'context-sense' : 'today-sentence' };
  }

  /* ---- 挖空与拼写判定（纯函数） ---- */
  const RX_ESC = /[.*+?^${}()|[\]\\]/g;

  /* 常见词形变化：例句里的目标词可能变形（复数/过去式/进行时/比较级），
     先按最长匹配，避免 accommodation 被 accommodations 抢先切一半。 */
  function wordForms(word) {
    const w = String(word || '').trim().toLowerCase();
    if (!w) return [];
    const set = [w];
    const add = function (f) { if (f && f !== w) set.push(f); };
    if (/\s/.test(w)) {
      add(w + 's');
      const parts = w.split(/\s+/);
      const last = parts[parts.length - 1];
      if (last) {
        parts[parts.length - 1] = last + 's';
        add(parts.join(' '));
      }
    } else if (/[^aeiou]y$/.test(w)) {
      add(w + 's');
      add(w.slice(0, -1) + 'ies');
      add(w.slice(0, -1) + 'ied');
      add(w + 'ing');
      add(w.slice(0, -1) + 'ier');
      add(w.slice(0, -1) + 'iest');
    } else if (/e$/.test(w)) {
      add(w + 's');
      add(w + 'd');
      add(w.slice(0, -1) + 'ing');
      add(w + 'r');
      add(w + 'st');
    } else {
      add(w + 's');
      if (/(s|x|z|ch|sh)$/.test(w)) add(w + 'es');
      add(w + 'ed');
      add(w + 'ing');
      add(w + 'er');
      add(w + 'est');
      if (/[^aeiou][aeiou][bcdfgklmnprstvz]$/.test(w)) {
        const dbl = w + w.slice(-1);
        add(dbl + 'ed');
        add(dbl + 'ing');
        add(dbl + 'er');
        add(dbl + 'est');
      }
      if (/ic$/.test(w)) {
        add(w + 'ked');
        add(w + 'king');
      }
    }
    return Array.from(new Set(set)).sort(function (a, b) {
      return b.length - a.length || (a < b ? -1 : a > b ? 1 : 0);
    });
  }

  /* 生成挖空题面：优先拿 vocab 的例句 ex 把目标词（含常见词形）替换成 ______；
     例句里找不到就降级成「中文释义 → 输入英文」（mode: 'meaning'）。 */
  function gongciCloze(word, info) {
    const inf = info || {};
    const ex = String(inf.ex || '').trim();
    const forms = wordForms(word);
    if (ex && forms.length) {
      const pat = forms.map(function (f) {
        return f.split(/\s+/).map(function (x) { return x.replace(RX_ESC, '\\$&'); }).join('\\s+');
      }).join('|');
      const rx = new RegExp('\\b(?:' + pat + ')\\b', 'i');
      const m = rx.exec(ex);
      if (m) {
        return {
          mode: 'cloze',
          text: ex.slice(0, m.index) + '______' + ex.slice(m.index + m[0].length),
          source: ex, matched: m[0],
        };
      }
    }
    return { mode: 'meaning', text: String(inf.m || ''), source: ex, matched: '' };
  }

  function normSpelling(s) {
    return String(s == null ? '' : s).trim().toLowerCase();
  }

  /* 原句挖空：用今日读到的原句（含 [[词:形式]] 标记）把目标词（全部出现）替换为 ______。
     返回 clean source（朗读用）、实际词形 form/forms、中文译文 zh。 */
  function gongciCleanSentence(raw) {
    return String(raw || '').replace(/\[\[([^\]:]+):([^\]]+)\]\]/g, function (_, k, f) { return f; });
  }

  function gongciClozeSentence(word, raw, zh) {
    const w = normSpelling(word);
    const s = String(raw || '');
    if (!w || !s) return null;
    const rx = /\[\[([^\]:]+):([^\]]+)\]\]/g;
    let m, last = 0, text = '', clean = '', forms = [], matched = false;
    while ((m = rx.exec(s))) {
      clean += s.slice(last, m.index) + m[2];
      text += s.slice(last, m.index);
      if (m[1].trim().toLowerCase() === w) {
        text += '______';
        forms.push(m[2]);
        matched = true;
      } else {
        text += m[2];
      }
      last = m.index + m[0].length;
    }
    clean += s.slice(last);
    text += s.slice(last);
    if (!matched) return null;
    return {
      mode: 'cloze', text: text, source: clean, matched: forms[0] || '',
      form: forms[0] || '', forms: forms, zh: zh || '',
    };
  }

  const SPELLING_PAIRS = [
    ['centre', 'center'], ['centres', 'centers'], ['centred', 'centered'], ['centring', 'centering'],
    ['metre', 'meter'], ['metres', 'meters'], ['litre', 'liter'], ['litres', 'liters'],
    ['theatre', 'theater'], ['theatres', 'theaters'], ['fibre', 'fiber'], ['fibres', 'fibers'],
    ['calibre', 'caliber'], ['sombre', 'somber'], ['spectre', 'specter'], ['lustre', 'luster'],
    ['meagre', 'meager'], ['ochre', 'ocher'], ['manoeuvre', 'maneuver'],
    ['manoeuvres', 'maneuvers'], ['manoeuvred', 'maneuvered'], ['manoeuvring', 'maneuvering'],
    ['defence', 'defense'], ['defences', 'defenses'], ['offence', 'offense'], ['offences', 'offenses'],
    ['licence', 'license'], ['licences', 'licenses'], ['pretence', 'pretense'],
    ['practise', 'practice'], ['practises', 'practices'], ['practised', 'practiced'], ['practising', 'practicing'],
    ['catalogue', 'catalog'], ['catalogues', 'catalogs'], ['dialogue', 'dialog'], ['dialogues', 'dialogs'],
    ['analogue', 'analog'], ['analogues', 'analogs'], ['monologue', 'monolog'], ['monologues', 'monologs'],
    ['programme', 'program'], ['programmes', 'programs'], ['kilogramme', 'kilogram'], ['kilogrammes', 'kilograms'],
    ['connexion', 'connection'], ['connexions', 'connections'],
    ['travelling', 'traveling'], ['travelled', 'traveled'], ['traveller', 'traveler'], ['travellers', 'travelers'],
    ['cancelling', 'canceling'], ['cancelled', 'canceled'],
    ['labelling', 'labeling'], ['labelled', 'labeled'],
    ['modelling', 'modeling'], ['modelled', 'modeled'],
    ['fuelling', 'fueling'], ['fuelled', 'fueled'],
    ['levelling', 'leveling'], ['levelled', 'leveled'],
    ['counselling', 'counseling'], ['counselled', 'counseled'],
    ['jewellery', 'jewelry'], ['fulfil', 'fulfill'], ['fulfilment', 'fulfillment'],
    ['enrol', 'enroll'], ['enrolment', 'enrollment'],
    ['skilful', 'skillful'], ['wilful', 'willful'], ['marvellous', 'marvelous'],
    ['quarrelling', 'quarreling'], ['quarrelled', 'quarreled'],
    ['mould', 'mold'], ['moulds', 'molds'], ['moulded', 'molded'], ['moulding', 'molding'],
    ['smoulder', 'smolder'], ['smoulders', 'smolders'],
    ['plough', 'plow'], ['ploughs', 'plows'], ['ploughed', 'plowed'], ['ploughing', 'plowing'],
    ['grey', 'gray'], ['tyre', 'tire'], ['tyres', 'tires'], ['kerb', 'curb'], ['cheque', 'check'],
    ['cheques', 'checks'], ['draught', 'draft'], ['gaol', 'jail'], ['sceptic', 'skeptic'],
    ['sceptical', 'skeptical'], ['scepticism', 'skepticism'], ['aluminium', 'aluminum'],
    ['encyclopaedia', 'encyclopedia'], ['archaeology', 'archeology'], ['paediatric', 'pediatric'],
    ['mediaeval', 'medieval'], ['diarrhoea', 'diarrhea'], ['oestrogen', 'estrogen'],
    ['sizeable', 'sizable'], ['judgement', 'judgment'], ['acknowledgement', 'acknowledgment'],
    ['ageing', 'aging'], ['storey', 'story'], ['storeys', 'stories'], ['axe', 'ax'],
    ['disc', 'disk'],
    ['programme', 'program'],
  ];
  const SPELLING_MAP = {};
  function gcAddVariantPair(a, b) {
    const x = normSpelling(a), y = normSpelling(b);
    if (!x || !y || x === y) return;
    (SPELLING_MAP[x] || (SPELLING_MAP[x] = {}))[y] = 1;
    (SPELLING_MAP[y] || (SPELLING_MAP[y] = {}))[x] = 1;
  }
  SPELLING_PAIRS.forEach(function (p) { gcAddVariantPair(p[0], p[1]); });
  (function buildSpellingGroups() {
    const groups = [
      ['realis', 'realiz'], ['organis', 'organiz'], ['recognis', 'recogniz'],
      ['analys', 'analyz'], ['apologis', 'apologiz'], ['criticis', 'criticiz'],
      ['emphasis', 'emphasiz'], ['memoris', 'memoriz'], ['summaris', 'summariz'],
      ['specialis', 'specializ'], ['standardis', 'standardiz'], ['visualis', 'visualiz'],
      ['industrialis', 'industrializ'], ['globalis', 'globaliz'], ['privatis', 'privatiz'],
      ['minimis', 'minimiz'], ['maximis', 'maximiz'], ['prioritis', 'prioritiz'],
      ['categoris', 'categoriz'], ['characteris', 'characteriz'], ['centralis', 'centraliz'],
      ['localis', 'localiz'], ['modernis', 'moderniz'], ['normalis', 'normaliz'],
      ['optimis', 'optimiz'], ['authoris', 'authoriz'], ['civilis', 'civiliz'],
      ['colonis', 'coloniz'], ['dramatis', 'dramatiz'], ['energis', 'energiz'],
      ['fertilis', 'fertiliz'], ['formalis', 'formaliz'], ['harmonis', 'harmoniz'],
      ['humanis', 'humaniz'], ['legalis', 'legaliz'], ['mobilis', 'mobiliz'],
      ['nationalis', 'nationaliz'], ['neutralis', 'neutraliz'], ['popularis', 'populariz'],
      ['publicis', 'publiciz'], ['rationalis', 'rationaliz'], ['stabilis', 'stabiliz'],
      ['subsidis', 'subsidiz'], ['symbolis', 'symboliz'], ['sympathis', 'sympathiz'],
      ['theoris', 'theoriz'], ['urbanis', 'urbaniz'], ['utilis', 'utiliz'],
      ['catalys', 'catalyz'], ['paralys', 'paralyz'],
    ];
    const sufs = ['e', 'es', 'ed', 'ing', 'er', 'ers', 'ation', 'ations', 'able', 'ables', 'ability', 'abilities'];
    groups.forEach(function (g) {
      sufs.forEach(function (suf) { gcAddVariantPair(g[0] + suf, g[1] + suf); });
    });
    const ourGroups = [
      ['colour', 'color', ['', 's', 'ed', 'ing', 'ful', 'fully', 'less']],
      ['favour', 'favor', ['', 's', 'ed', 'ing', 'able', 'ite', 'ites', 'ably', 'able']],
      ['behaviour', 'behavior', ['', 's', 'al', 'ally', 'ist', 'ists']],
      ['honour', 'honor', ['', 's', 'ed', 'ing', 'able', 'ary', 'aries']],
      ['labour', 'labor', ['', 's', 'ed', 'ing', 'er', 'ers']],
      ['neighbour', 'neighbor', ['', 's', 'ed', 'ing', 'hood', 'hoods', 'ly']],
      ['humour', 'humor', ['', 's', 'ed', 'ing', 'ous']],
      ['rumour', 'rumor', ['', 's', 'ed', 'ing']],
      ['flavour', 'flavor', ['', 's', 'ed', 'ing', 'ful']],
      ['harbour', 'harbor', ['', 's', 'ed', 'ing']],
      ['vapour', 'vapor', ['', 's']],
      ['endeavour', 'endeavor', ['', 's', 'ed', 'ing']],
      ['savour', 'savor', ['', 's', 'ed', 'ing', 'y']],
      ['valour', 'valor', ['', 's']],
      ['armour', 'armor', ['', 's', 'ed']],
      ['odour', 'odor', ['', 's', 'less']],
      ['parlour', 'parlor', ['', 's']],
      ['glamour', 'glamor', ['', 's', 'ous']],
      ['tumour', 'tumor', ['', 's']],
    ];
    ourGroups.forEach(function (g) {
      g[2].forEach(function (suf) { gcAddVariantPair(g[0] + suf, g[1] + suf); });
    });
  })();

  /* 英美拼写变体：返回包含自身的全部等价拼写。 */
  function spellingVariants(word) {
    const base = normSpelling(word);
    if (!base) return [];
    const out = { };
    out[base] = 1;
    const map = SPELLING_MAP[base];
    if (map) Object.keys(map).forEach(function (v) { out[v] = 1; });
    return Object.keys(out);
  }

  function gcCompactSpell(s) {
    return normSpelling(s).replace(/[\s-]+/g, '');
  }

  /* 原句挖空判分：接受原形 + 原句实际词形 + 英美拼写变体；连字符/空格等价；大小写/首尾空格忽略。
     close=编辑距离 1（只提示不放行）。 */
  function gongciCheckWord(word, form, input) {
    const raw = normSpelling(input);
    if (!raw) return { ok: false, empty: true, close: false };
    const bases = [];
    if (word) bases.push(word);
    if (Array.isArray(form)) form.forEach(function (f) { if (f) bases.push(f); });
    else if (form) bases.push(form);
    const cands = {};
    bases.forEach(function (b) {
      spellingVariants(b).forEach(function (v) { cands[v] = 1; });
    });
    const rawCompact = gcCompactSpell(raw);
    const keys = Object.keys(cands);
    for (let i = 0; i < keys.length; i++) {
      const c = keys[i];
      if (raw === c || rawCompact === gcCompactSpell(c)) {
        return { ok: true, empty: false, close: false };
      }
    }
    for (let i = 0; i < keys.length; i++) {
      if (oneEditApart(gcCompactSpell(keys[i]), rawCompact)) {
        return { ok: false, empty: false, close: true };
      }
    }
    return { ok: false, empty: false, close: false };
  }

  /* 编辑距离恰好为 1（增/删/替一个字符）—— 用来给「拼写差一点，再试一次」提示，
     不会放行，只让用户再试一次。 */
  function oneEditApart(a, b) {
    if (a === b) return false;
    const al = a.length, bl = b.length;
    if (Math.abs(al - bl) > 1) return false;
    if (al === bl) {
      let diff = 0;
      for (let i = 0; i < al; i++) {
        if (a.charCodeAt(i) !== b.charCodeAt(i) && ++diff > 1) return false;
      }
      return diff === 1;
    }
    const lo = al < bl ? a : b, hi = al < bl ? b : a;
    let i = 0, j = 0, skipped = false;
    while (i < lo.length && j < hi.length) {
      if (lo[i] === hi[j]) { i++; j++; continue; }
      if (skipped) return false;
      skipped = true; j++;
    }
    return true;
  }

  /* 判分：去首尾空格、大小写不敏感、必须完全一致；close=差一点（编辑距离 1）。 */
  function gongciCheck(answer, input) {
    const a = normSpelling(answer);
    const v = normSpelling(input);
    if (!v) return { ok: false, empty: true, close: false };
    if (v === a) return { ok: true, empty: false, close: false };
    return { ok: false, empty: false, close: oneEditApart(a, v) };
  }

  /* 2026-10-10 删状态系统：countStagesOf 连同宿主的 countStages 一起删除 ——
     词槽只剩 reps/lastContact/due 这些排期账，没有「阶段」可数。 */

  window.ShadowPlan = {
    DAY_MS, WORD_INTERVALS, GRADUATED_INTERVALS, MASTER_REPS,
    BAOWEN_CAP_SENTS, BAOWEN_MIN_MINUTES, resolveBaowenCap,
    GC_INTERVALS, GC_TARGET_DEFAULT, GC_TARGET_MIN, GC_TARGET_MAX,
    GC_REVIEW_CAP, GC_LEARN_CAP, GC_WEEKLY_SIZE, GC_PAUSE_MAX_DAYS,
    dayKey, dayDiff, addDaysKey, weekKey, wordInterval, emptyState,
    eventId, mkContact, newWord, replay, wordState,
    assemble, migrate,
    countPassed, estimateDays,
    articleScope, wordArticle,
    clampGongciTarget, clampPauseDays, newGongci, gongciState, gongciAdvance,
    gongciIsWeak, gongciPauseState, gongciEffectiveDue,
    gongciDue, gongciLearn, gongciScreen, gongciNextDue, gongciToday, gongciIsDone,
    gongciTiers, gongciStatus, gongciValueTiers, gongciWeekly, gongciSpotSelected,
    gongciLegacyRectifications, gongciLegacyAudit, gongciIsExcluded, gongciIsLowSkipped,
    gongciSplitMeaning, gongciMeaningQuestion,
    wordForms, gongciClozeSentence, gongciCleanSentence,
    spellingVariants, gongciCheckWord, gongciCloze, gongciCheck,
  };
})();

// 攻词验证层 E2E（v3 / v3.1）：
// 今日全量词表 = 当天 contact 句号集合目标词；逐个/批量测一测、撤销、10% 抽查；
// 学一学（美式音标/释义/词伙/今日全部原句切换）→ 原句实际词形挖空（变体、差一点提示、申诉）；
// 到期复习重叠、暂停/恢复、历史未验证批次、完成页口径、三档统计、薄弱词橙标与看原句跳转。
import { test, expect } from '../../fixtures';

const rootUrl = process.env.E2E_ROOT_URL || '';
declare const TASK: any;
declare const ShadowPlan: any;
declare const APP3: any;

const BASE_VOCAB: Record<string, Record<string, string>> = {
  accommodation: {
    p: 'əˌkɒməˈdeɪʃn', us: 'əˌkɑːməˈdeɪʃn',
    m: 'n. 住处；膳宿',
    ex: 'The hotel provides cheap accommodations near campus.',
    exZh: '这家酒店在校园附近提供便宜的住宿。',
    note: '词伙：student accommodation（学生宿舍）',
  },
  reputation: {
    p: 'ˌrepjuˈteɪʃn', us: 'ˌrepjuˈteɪʃn',
    m: 'n. 名声；声誉',
    ex: 'She has a good reputation in the city.',
    exZh: '她在这座城市名声很好。',
    note: '同义词：fame；renown',
  },
  orientation: {
    p: 'ˌɔːriənˈteɪʃn', us: 'ˌɔːriənˈteɪʃn',
    m: 'n. 入学指导；方向',
    ex: 'Freshmen attend orientation week.',
    exZh: '新生参加入学指导周。',
  },
  gazette: {
    p: 'ɡəˈzet', us: 'ɡəˈzet',
    m: 'n. 公报；报纸',
    ex: 'The news appeared in the official gazette.',
    exZh: '这则消息出现在官方公报上。',
  },
  steam: {
    p: 'stiːm', us: 'stiːm',
    m: 'n. 蒸汽',
    ex: 'The machine runs on steam.',
    exZh: '这台机器靠蒸汽运转。',
  },
  engine: {
    p: 'ˈendʒɪn', us: 'ˈendʒɪn',
    m: 'n. 发动机；引擎',
    ex: 'The engine started with a loud noise.',
    exZh: '发动机伴着巨响启动了。',
  },
};

const BASE_CHAPTERS = [
  { title: '校园与文化', words: ['accommodation', 'reputation', 'orientation'] },
  { title: '历史与发明', words: ['gazette', 'engine'] },
  { title: '地球与生命', words: ['steam'] },
];

const BASE_SECTIONS = [{
  title: '校园与文化',
  zh: '校园故事四则',
  paragraphs: [[
    'Our [[accommodation:accommodations]] near campus is cheap and quiet.',
    'Student [[accommodation:accommodation]] is within walking distance.',
    'The college has a good [[reputation:reputation]] in the city.',
    'Freshmen attend [[orientation:orientation]] week before classes.',
    'The local [[gazette:gazette]] reported that the old [[engine:engine]] started again.',
  ]],
  sentZh: [[
    '校园附近的住宿便宜又安静。',
    '学生住宿步行可达。',
    '这所学院在城市里名声很好。',
    '新生在开课前参加入学指导周。',
    '当地公报报道那台旧发动机又启动了。',
  ]],
}];

type StubOpts = {
  vocab?: Record<string, Record<string, string>>;
  chapters?: Array<{ title: string; words: string[] }>;
  sections?: unknown[];
};

async function stubData(page: import('@playwright/test').Page, opts: StubOpts = {}) {
  const vocab = opts.vocab || BASE_VOCAB;
  const chapters = opts.chapters || BASE_CHAPTERS;
  const sections = opts.sections || BASE_SECTIONS;
  await page.route('**/data/sections.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sections) }));
  await page.route('**/data/vocab.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(vocab) }));
  await page.route('**/data/chapters.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chapters) }));
  await page.route('**/data/collocations.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
}

type SeedExtra = {
  type: string; w?: string | null; daysAgo?: number; offsetMs?: number;
  s?: number; kind?: string; days?: number; to?: number;
};

async function fresh(page: import('@playwright/test').Page, opts: StubOpts = {}) {
  await stubData(page, opts);
  await page.goto(`${rootUrl}/index.html`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
}

async function seed(page: import('@playwright/test').Page, o: { todaySents?: number[]; extra?: SeedExtra[] }) {
  await page.evaluate((arg) => {
    const now = Date.now();
    const SP = ShadowPlan;
    const T = TASK;
    const mk = (type: string, w: string | null | undefined, ts: number, more?: Record<string, unknown>) => {
      const e: Record<string, unknown> = Object.assign({ type, ts, day: SP.dayKey(ts, 4) }, more || {});
      if (w == null) delete e.w; else e.w = w;
      e.id = SP.eventId(e);
      return e;
    };
    const events: Array<Record<string, unknown>> = [];
    (arg.todaySents || []).forEach((s) => {
      const ws: string[] = T.sentWordsOf(s) || [];
      ws.forEach((w, i) => events.push(mk('contact', w, now + s * 10 + i, { s })));
    });
    (arg.extra || []).forEach((x: SeedExtra, idx: number) => {
      const base = now - (x.daysAgo || 0) * 24 * 3600 * 1000 + idx * 7;
      const ts = Number.isFinite(x.offsetMs) ? now + Number(x.offsetMs) + idx : base;
      const more: Record<string, unknown> = {};
      if (x.s != null) more.s = x.s;
      if (x.kind) more.kind = x.kind;
      if (x.days != null) more.days = x.days;
      if (x.to != null) more.to = x.to;
      events.push(mk(x.type, x.w, ts, more));
    });
    events.sort((a, b) => Number(a.ts) - Number(b.ts));
    const state = SP.replay(events, { boundaryHour: 4 });
    localStorage.setItem('ielts.shadow.v2', JSON.stringify({
      plan: null, state, events, uploaded: events.length, migratedAt: now,
    }));
  }, o);
}

async function openGongci(page: import('@playwright/test').Page) {
  await page.goto(`${rootUrl}/index.html#/gongci`);
  await page.reload();
}

// 与 js/plan-engine.js 的 gcHash32 / gongciSpotSelected 保持一致（用于构造必被抽中的词）
function spotHash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}
function dayKeyNow() {
  const d = new Date(Date.now() - 4 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function spotSelectedForDay(w: string, day: string) {
  return spotHash(day + '|' + w.toLowerCase()) % 10 === 0;
}
function findSpotWords(n: number) {
  const day = dayKeyNow();
  const out: string[] = [];
  for (let i = 0; i < 100000 && out.length < n; i++) {
    const w = 'probe' + i;
    if (spotSelectedForDay(w, day)) out.push(w);
  }
  return out;
}
function findNonSpotWords(n: number) {
  const day = dayKeyNow();
  const out: string[] = [];
  for (let i = 0; i < 100000 && out.length < n; i++) {
    const w = 'probe' + i;
    if (!spotSelectedForDay(w, day)) out.push(w);
  }
  return out;
}

test.describe('攻词验证层 v3', () => {
  test('全流程：首页入口→全量词表→批量测一测→学一学多原句→原句挖空/申诉→完成页→导出/三档', async ({ page }) => {
    await fresh(page);
    await expect(page.locator('#gcEntry')).toBeVisible();
    await expect(page.locator('[data-gc-home-review]')).toHaveText('今日复习 0/0');
    await expect(page.locator('[data-gc-home-screen]')).toHaveText('测一测 0/0');

    // 今天读完 5 句（contact 句号集合）+ 历史未验证词 steam（昨天 contact，不计入今日）
    await seed(page, { todaySents: [0, 1, 2, 3, 4], extra: [{ type: 'contact', w: 'steam', s: 99, daysAgo: 1 }] });
    await page.goto(`${rootUrl}/index.html#/home`);
    await page.reload();
    await expect(page.locator('[data-gc-home-screen]')).toHaveText('测一测 0/5');
    await expect(page.locator('[data-gc-home-total]')).toHaveText('全量 5 词');
    await page.locator('#gcEntry .gc-e-title').click();
    await expect(page).toHaveURL(/#\/gongci$/);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');

    // 首次引导三句话可关闭
    await expect(page.locator('.gc-guide li')).toHaveCount(3);
    await page.locator('[data-gc-guide-close]').click();
    await expect(page.locator('.gc-guide')).toHaveCount(0);

    await expect(page.locator('[data-gc-stat="review"]')).toHaveText('今日复习 0/0');
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 0/5');
    await expect(page.locator('[data-gc-stat="today"]')).toHaveText('今日读完 5 句 · 全量 5 词');

    const screenCard = page.locator('[data-gc-card="screen"]');
    await expect(screenCard.locator('.gc-word')).toHaveText('accommodation');
    await expect(screenCard).toContainText('/əˌkɑːməˈdeɪʃn/');
    await expect(screenCard).not.toContainText('住处');
    await expect(screenCard.locator('[data-gc-speak="word"]')).toBeVisible();
    await expect(screenCard).toContainText('待测 5 词');

    // 逐个模式：← 不认识先闪正确答案 → 点击跳过 → 撤销上一步恢复待测与账本
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 1/5');
    const reveal = page.locator('[data-gc-card="screen-reveal"]');
    await expect(reveal).toHaveAttribute('data-gc-reveal-kind', 'unknown');
    await expect(reveal.locator('.gc-step-tag')).toHaveText('测一测 · 正确答案');
    await expect(reveal).toContainText('你点了不认识');
    await expect(reveal.locator('.gc-word')).toHaveText('accommodation');
    await expect(reveal.locator('[data-gc-reveal-def]')).toHaveText('n. 住处；膳宿');
    await reveal.locator('[data-gc-reveal-skip]').click();
    await expect(screenCard.locator('.gc-word')).toHaveText('reputation');
    await page.locator('[data-gc-undo]').click();
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 0/5');
    await expect(screenCard.locator('.gc-word')).toHaveText('accommodation');
    const evAfterUndo = await page.evaluate(() => TASK.events().map((e: any) => e.type));
    expect(evAfterUndo.filter((t: string) => t === 'screen_undo')).toHaveLength(1);

    // 切批量模式：默认认识，只勾不认识；把 1 个非抽查命中词留作认识
    const info = await page.evaluate(() => {
      const t = APP3.gongciTodayInfo();
      return { day: t.day, pending: t.screenPending as string[], spot: (t.screenPending as string[]).map((x: string) => ShadowPlan.gongciSpotSelected(x, t.day)) };
    });
    let knownIdx = info.pending.findIndex((w, i) => w !== 'accommodation' && !info.spot[i]);
    if (knownIdx < 0) knownIdx = info.pending.findIndex((w, i) => !info.spot[i]);
    expect(knownIdx, '至少有一个未命中 10% 抽查的词可安全判为认识').toBeGreaterThanOrEqual(0);
    const knownWord = info.pending[knownIdx];
    await page.locator('[data-gc-mode="batch"]').click();
    const batchCard = page.locator('[data-gc-card="screen"][data-gc-screen-mode="batch"]');
    await expect(batchCard.locator('.gc-b-row')).toHaveCount(5);
    for (const w of info.pending) {
      if (w !== knownWord) await batchCard.locator(`input[data-gc-batch-unknown="${w}"]`).check();
    }
    await expect(batchCard.locator('[data-gc-batch-count]')).toHaveText('已勾 4 个不认识');
    await expect(batchCard.locator('.gc-batch-nav')).toHaveCount(0);
    await batchCard.locator('[data-gc-batch-submit]').click();

    // 进入学一学：排序 = 今天首次接触优先、出现句数多优先（accommodation 在 2 句出现）
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 5/5');
    const learnQueue: string[] = await page.evaluate(() => APP3.gongciTodayInfo().learnQueue);
    expect(learnQueue).toHaveLength(4);
    expect(learnQueue[0]).toBe('accommodation');

    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('.gc-step-tag')).toHaveText('学一学 · 1/4');
    await expect(learn.locator('.gc-word')).toHaveText('accommodation');
    await expect(learn).toContainText('/əˌkɑːməˈdeɪʃn/');
    await expect(learn).toContainText('n. 住处；膳宿');
    await expect(learn).toContainText('student accommodation');
    await expect(learn.locator('.gc-sent-head')).toContainText('今日原句 1/2');
    await expect(learn.locator('.gc-sent-text').first()).toContainText('Our accommodations');
    await expect(learn).toContainText('校园附近的住宿便宜又安静。');
    await learn.locator('[data-gc-sent-next]').click();
    await expect(learn.locator('.gc-sent-head')).toContainText('今日原句 2/2');
    await expect(learn.locator('.gc-sent-text').first()).toContainText('Student accommodation');
    await expect(learn).toContainText('学生住宿步行可达。');
    await learn.locator('[data-gc-sent-prev]').click();
    await expect(learn.locator('.gc-sent-head')).toContainText('今日原句 1/2');
    await expect(learn.locator('.gc-word[data-gc-speak="word"]')).toBeVisible();
    await expect(learn.locator('[data-gc-speak="sent"]').first()).toBeVisible();
    await expect(learn.locator('[data-gc-jump]')).toBeVisible();

    for (let i = 0; i < learnQueue.length - 1; i++) {
      await learn.locator('[data-gc-learn-next]').click();
      await expect(learn.locator('.gc-word')).toHaveText(learnQueue[i + 1]);
    }
    await expect(learn.locator('[data-gc-learn-next]')).toHaveText('开始挖空');
    await learn.locator('[data-gc-learn-next]').click();

    // 挖空：第一词用今日原句 + 实际词形 accommodations 判对（也接受原形）
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    const cloze = page.locator('[data-gc-card="cloze"]');
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('Our');
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('______');
    await expect(cloze.locator('.gc-cloze-sent')).not.toContainText('accommodations');
    await expect(cloze.locator('.gc-cloze-zh')).toContainText('校园附近的住宿便宜又安静。');
    await page.locator('#gcInput').fill('accommodations');
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await expect(page.locator('[data-gc-feedback] .gc-fb-word')).toHaveText('accommodation');
    await page.locator('[data-gc-next]').click();

    // 第二词：差一点只提示不放行 → 真错显示答案+音标+释义+朗读；申诉记为会且不推进间隔
    const secondWord = learnQueue[1];
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('______');
    const clozeBefore = await page.evaluate(() => TASK.events().filter((e: any) => e.type.startsWith('cloze_')).length);
    await page.locator('#gcInput').fill(secondWord.slice(0, -1));
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('#gcCloseHint')).toBeVisible();
    await expect(page.locator('#gcCloseHint')).toHaveText('拼写差一点，再试一次');
    const clozeAfterClose = await page.evaluate(() => TASK.events().filter((e: any) => e.type.startsWith('cloze_')).length);
    expect(clozeAfterClose).toBe(clozeBefore);
    await page.locator('#gcInput').fill('zzzzzz');
    await page.locator('#gcInput').press('Enter');
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(fb).toContainText('正确答案');
    await expect(fb.locator('.gc-fb-word')).toHaveText(secondWord);
    await expect(fb.locator('.gc-ipa')).not.toBeEmpty();
    await expect(fb).toContainText(BASE_VOCAB[secondWord].m);
    await expect(fb).toContainText('1 天后再复习');
    await expect(fb.locator('[data-gc-speak="word"]')).toBeVisible();
    await expect(fb.locator('[data-gc-speak="sentence"]')).toBeVisible();
    await expect(fb.locator('[data-gc-appeal]')).toHaveText('我其实会');
    await fb.locator('[data-gc-appeal]').click();
    const appealState = await page.evaluate((w) => {
      const st = TASK.state();
      return { known: st.gongci[w].known, weak: st.gongci[w].weak, step: st.gongci[w].step };
    }, secondWord);
    expect(appealState.known).toBe(true);
    expect(appealState.weak).toBe(false);
    expect(appealState.step).toBe(0);

    // 剩余两词答对
    for (let i = 2; i < learnQueue.length; i++) {
      await expect(cloze.locator('.gc-cloze-sent')).toContainText('______');
      await page.locator('#gcInput').fill(learnQueue[i]);
      await page.locator('#gcInput').press('Enter');
      await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
      await page.locator('[data-gc-next]').click();
    }

    // 完成页：口径与引擎一致；全量 N = 实测 A + 跳过 B；真认识率分母只用实测数
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin).toContainText('今天完成了');
    const t = await page.evaluate(() => APP3.gongciTodayInfo());
    expect(t.totalWords).toBe(5);
    expect(t.sentencesDone).toBe(5);
    await expect(fin.locator('[data-gc-sum="sentences"]')).toHaveText('5');
    await expect(fin.locator('[data-gc-sum="total"]')).toHaveText('5');
    await expect(fin.locator('[data-gc-sum="tested"]')).toHaveText('5');
    await expect(fin.locator('[data-gc-sum="skipped"]')).toHaveText('0');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText(`${Math.round(t.trueRate * 100)}%`);
    await expect(fin.locator('[data-gc-sum="known"]')).toHaveText(String(t.screenKnownCount));
    await expect(fin.locator('[data-gc-sum="unknown"]')).toHaveText(String(t.screenUnknownCount));
    await expect(fin.locator('[data-gc-sum="correct"]')).toHaveText(String(t.correct));
    await expect(fin.locator('[data-gc-breakdown]')).toContainText('全量 5 = 实测 5 + 跳过 0');
    await expect(fin.locator('[data-gc-breakdown]')).toContainText('分母只算实测 5 词');
    await expect(fin.locator('[data-gc-nextdue]')).not.toHaveText('—');
    await expect(fin.locator('[data-gc-history]')).toContainText('每批 20 · 还有 1 个');

    // 事件账本：只追加、同一本 events；不新建独立 localStorage 账
    const evs = await page.evaluate(() => TASK.events());
    const types = evs.map((e: any) => e.type);
    expect(types.filter((x: string) => x === 'screen_known')).toHaveLength(1);
    // 只追加账本：被撤销的那次 screen_unknown 仍留在流里，另有一条 screen_undo 抵消
    expect(types.filter((x: string) => x === 'screen_unknown')).toHaveLength(5);
    expect(types.filter((x: string) => x === 'screen_undo')).toHaveLength(1);
    expect(types.filter((x: string) => x === 'cloze_correct')).toHaveLength(3);
    expect(types.filter((x: string) => x === 'cloze_wrong')).toHaveLength(1);
    expect(types.filter((x: string) => x === 'cloze_appeal')).toHaveLength(1);
    expect(evs.find((e: any) => e.type === 'screen_known').kind).toBe('batch');
    const extraLedger = await page.evaluate(() => ({
      v1: localStorage.getItem('gongci-v1'),
      queue: localStorage.getItem('gongci-queue'),
      keys: Object.keys(localStorage).filter((k) => k.toLowerCase().includes('gongci')),
    }));
    expect(extraLedger.v1).toBeNull();
    expect(extraLedger.queue).toBeNull();
    expect(extraLedger.keys).toHaveLength(0);

    // 导出：CSV / Anki 带词、美式音标、释义、例句；已验证认识的不算生词
    const exp = await page.evaluate(() => {
      const a = APP3;
      return { csv: a.gongciExportText('csv') as string, anki: a.gongciExportText('anki') as string };
    });
    expect(exp.csv.split('\r\n')[0]).toBe('word,us,meaning,example,example_zh');
    expect(exp.csv).not.toContain(`"${knownWord}"`);
    expect(exp.csv).not.toContain(`"${secondWord}"`);
    expect(exp.csv).toContain('/əˌkɑːməˈdeɪʃn/');
    expect(exp.csv).toContain('The hotel provides cheap accommodations near campus.');
    expect(exp.anki).toContain('accommodation\t/əˌkɑːməˈdeɪʃn/<br>');

    // 重开保持收工态
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    await expect(page.locator('[data-gc-card="finish"]')).toContainText('今天完成了');

    // 统计页三档互斥且和 = total（stub 全库 6 词；统计页需已有学习计划才渲染）
    await page.evaluate(() => { TASK.initPlan(15); });
    await page.goto(`${rootUrl}/index.html#/stats`);
    await expect(page.locator('[data-block="gongci"]')).toBeVisible();
    const tierBlock = page.locator('[data-block="gongci"]');
    await expect(tierBlock).toContainText('三档互斥，合计 6 词');
    const nums = await tierBlock.locator('.st-num b').allTextContents();
    expect(nums.map(Number).reduce((a, b) => a + b, 0)).toBe(6);
  });

  test('到期复习与今日词重叠只做一次；答错重置 1 天后并进入完成页', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [0],
      extra: [
        { type: 'screen_unknown', w: 'accommodation', daysAgo: 1 },
        { type: 'cloze_correct', w: 'accommodation', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    await expect(page.locator('[data-gc-stat="review"]')).toHaveText('今日复习 0/1');
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 0/1');
    await expect(page.locator('[data-gc-stat="today"]')).toHaveText('今日读完 1 句 · 全量 1 词');
    const review = page.locator('[data-gc-card="review"]');
    await expect(review.locator('.gc-step-tag')).toHaveText('复习到期词 · 1/1');
    await expect(review.locator('.gc-cloze-sent')).toContainText('Our');
    await expect(review.locator('.gc-cloze-zh')).toContainText('校园附近的住宿便宜又安静。');
    await page.locator('#gcInput').fill('wrong');
    await page.locator('#gcInput').press('Enter');
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(fb).toContainText('accommodation');
    await expect(fb).toContainText('/əˌkɑːməˈdeɪʃn/');
    await expect(page.locator('[data-gc-stat="review"]')).toHaveText('今日复习 1/1');
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 1/1');
    await expect(page.locator('[data-gc-next]')).toHaveText('继续');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-sum="total"]')).toHaveText('1');
    await expect(fin.locator('[data-gc-sum="tested"]')).toHaveText('1');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText('0%');
    await expect(fin.locator('[data-gc-sum="due-tomorrow"]')).toHaveText('1');
    const acc = await page.evaluate(() => {
      const st = TASK.state();
      const SP = ShadowPlan;
      return {
        step: st.gongci.accommodation.step,
        last: st.gongci.accommodation.lastResult,
        dueTomorrow: SP.dayKey(st.gongci.accommodation.due, 4) === SP.addDaysKey(SP.dayKey(Date.now(), 4), 1),
      };
    });
    expect(acc.step).toBe(0);
    expect(acc.last).toBe('wrong');
    expect(acc.dueTomorrow).toBe(true);
  });

  test('暂停 N 天：一键暂停阻断攻词、到期顺延不产生复习债；提前恢复回到复习', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      extra: [
        { type: 'screen_unknown', w: 'accommodation', daysAgo: 1 },
        { type: 'cloze_correct', w: 'accommodation', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    await page.locator('[data-gc-pause-open]').click();
    await expect(page.locator('[data-gc-pause-days]')).toHaveText('5');
    await page.locator('[data-gc-pause-delta="1"]').click();
    await expect(page.locator('[data-gc-pause-days]')).toHaveText('6');
    await page.locator('[data-gc-pause-delta="-1"]').click();
    await expect(page.locator('[data-gc-pause-days]')).toHaveText('5');
    await page.locator('[data-gc-pause-confirm]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'paused');
    const pausedCard = page.locator('[data-gc-card="paused"]');
    await expect(pausedCard).toContainText('攻词暂停中');
    await expect(pausedCard).toContainText('还剩 5 天恢复');
    const pausedState = await page.evaluate(() => {
      const t = APP3.gongciTodayInfo();
      const st = TASK.state();
      const SP = ShadowPlan;
      return { paused: t.paused, reviewDue: t.reviewDue, pauses: st.gcPauses.length, pc: SP.gongciPauseState(st, { now: Date.now(), boundaryHour: 4 }) };
    });
    expect(pausedState.paused).toBe(true);
    expect(pausedState.reviewDue).toBe(0);
    expect(pausedState.pauses).toBe(1);
    expect(pausedState.pc.active).toBe(true);
    // 重新加载仍保持暂停态
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'paused');
    await page.locator('[data-gc-resume]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    const resumed = await page.evaluate(() => {
      const st = TASK.state();
      return { types: st.eventsSeen, evs: TASK.events().map((e: any) => e.type) };
    });
    expect(resumed.evs.filter((x: string) => x === 'gongci_pause')).toHaveLength(1);
    expect(resumed.evs.filter((x: string) => x === 'gongci_resume')).toHaveLength(1);
    await expect(page.locator('[data-gc-stat="review"]')).toHaveText('今日复习 0/1');
  });

  test('认识词 10% 抽查：通过记已验证，失败记不认识并进入学一学', async ({ page }) => {
    const [spotA, spotB] = findSpotWords(2);
    const vocab: Record<string, Record<string, string>> = Object.assign({}, BASE_VOCAB, {
      [spotA]: { p: 'prəʊb', us: 'proʊb', m: 'n. 抽查词甲', ex: 'We saw ' + spotA + ' today.', exZh: '我们今天看到了抽查词甲。' },
      [spotB]: { p: 'prəʊb', us: 'proʊb', m: 'n. 抽查词乙', ex: 'We saw ' + spotB + ' today.', exZh: '我们今天看到了抽查词乙。' },
    });
    const chapters = [
      { title: '校园与文化', words: [spotA, spotB] },
      ...BASE_CHAPTERS,
    ];
    const sections = [{
      title: '校园与文化', zh: '抽查故事',
      paragraphs: [[`We saw [[${spotA}:${spotA}]] and [[${spotB}:${spotB}]] today.`]],
      sentZh: [['我们今天看到了抽查词甲和抽查词乙。']],
    }];
    await fresh(page, { vocab, chapters, sections });
    await seed(page, { todaySents: [0] });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    const card = page.locator('[data-gc-card="screen"]');
    await expect(card.locator('.gc-word')).toHaveText(spotA);
    await page.keyboard.press('ArrowRight'); // 认识 → 命中 10% 抽查
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'spot');
    await expect(page.locator('[data-gc-card="spot"] .gc-step-tag')).toHaveText('抽查 · 10%');
    await page.locator('#gcInput').fill(spotA);
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await expect(page.locator('[data-gc-feedback]')).toContainText('抽查通过');
    await expect(page.locator('[data-gc-appeal]')).toHaveCount(0);
    await page.locator('[data-gc-next]').click();

    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    await expect(card.locator('.gc-word')).toHaveText(spotB);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'spot');
    await page.locator('#gcInput').fill('zzzzzz');
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(page.locator('[data-gc-feedback]')).toContainText('抽查没通过');
    await expect(page.locator('[data-gc-appeal]')).toHaveCount(0);
    await page.locator('[data-gc-next]').click();

    // 抽查失败记进学一学 → 原句挖空答对 → 完成页
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await expect(page.locator('[data-gc-card="learn"] .gc-word')).toHaveText(spotB);
    await page.locator('[data-gc-learn-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    await page.locator('#gcInput').fill(spotB);
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-sum="total"]')).toHaveText('2');
    await expect(fin.locator('[data-gc-sum="known"]')).toHaveText('1');
    await expect(fin.locator('[data-gc-sum="unknown"]')).toHaveText('1');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText('50%');
    const evs = await page.evaluate(() => TASK.events());
    const knownEv = evs.find((e: any) => e.type === 'screen_known');
    const unknownEv = evs.find((e: any) => e.type === 'screen_unknown');
    expect(knownEv.w).toBe(spotA);
    expect(knownEv.kind).toBe('spot_pass');
    expect(unknownEv.w).toBe(spotB);
    expect(unknownEv.kind).toBe('spot_fail');
  });

  test('历史未验证批次：空态入口、每批最多 20、测完更新结果', async ({ page }) => {
    await fresh(page);
    await seed(page, { extra: [{ type: 'contact', w: 'steam', s: 99, daysAgo: 2 }] });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const empty = page.locator('[data-gc-card="empty"]');
    await expect(empty).toContainText('今天还没有读到句子');
    await expect(empty.locator('[data-gc-history]')).toContainText('每批 20 · 共 1 个');
    await empty.locator('[data-gc-history]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-screen-source', 'history');
    const card = page.locator('[data-gc-card="screen"]');
    await expect(card.locator('.gc-step-tag')).toContainText('历史未验证');
    await expect(card.locator('.gc-word')).toHaveText('steam');
    await page.keyboard.press('ArrowLeft');
    // 记为不认识后先闪正确答案，Enter 跳过后进入学一学 → 挖空 → 回到空态并展示本批结果
    const histReveal = page.locator('[data-gc-card="screen-reveal"]');
    await expect(histReveal).toHaveAttribute('data-gc-reveal-kind', 'unknown');
    await expect(histReveal.locator('[data-gc-reveal-def]')).toHaveText('n. 蒸汽');
    await page.keyboard.press('Enter');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await expect(page.locator('[data-gc-card="learn"] .gc-word')).toHaveText('steam');
    await page.locator('[data-gc-learn-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    await page.locator('#gcInput').fill('zzzz');
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'bad');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    await expect(page.locator('[data-gc-card="empty"]')).toContainText('上一批历史词：测 1 · 认识 0');
    await expect(page.locator('[data-gc-history]')).toHaveCount(0);
  });

  test('测一测逐个模式：认识与不认识都闪正确答案，可点击/按键跳过或 1 秒自动继续', async ({ page }) => {
    const [wA, wB] = findNonSpotWords(2);
    const vocab: Record<string, Record<string, string>> = {
      [wA]: { p: 'proʊb', us: 'proʊb', m: 'n. 测试词甲', ex: `We saw ${wA} and ${wB} today.`, exZh: '我们今天看到了测试词甲和测试词乙。' },
      [wB]: { p: 'proʊb', us: 'proʊb', m: 'n. 测试词乙', ex: `We saw ${wA} and ${wB} today.`, exZh: '我们今天看到了测试词甲和测试词乙。' },
    };
    const chapters = [{ title: '校园与文化', words: [wA, wB] }];
    const sections = [{
      title: '校园与文化', zh: '闪现测试',
      paragraphs: [[`We saw [[${wA}:${wA}]] and [[${wB}:${wB}]] today.`]],
      sentZh: [['我们今天看到了测试词甲和测试词乙。']],
    }];
    await fresh(page, { vocab, chapters, sections });
    await seed(page, { todaySents: [0] });
    await openGongci(page);
    const screenCard = page.locator('[data-gc-card="screen"]');
    await expect(screenCard.locator('.gc-word')).toHaveText(wA);

    // 点「认识」→ 闪正确答案（关键词 + 释义），不点任何键 1 秒后自动进入下一词
    await page.keyboard.press('ArrowRight');
    const revealKnown = page.locator('[data-gc-card="screen-reveal"]');
    await expect(revealKnown).toHaveAttribute('data-gc-reveal-kind', 'known');
    await expect(revealKnown).toContainText('你点了认识');
    await expect(revealKnown.locator('.gc-step-tag')).toHaveText('测一测 · 正确答案');
    await expect(revealKnown.locator('.gc-word')).toHaveText(wA);
    await expect(revealKnown.locator('[data-gc-reveal-def]')).toHaveText('n. 测试词甲');
    await expect(page.locator('[data-gc-stat="screen"]')).toHaveText('测一测 1/2');
    await expect(page.locator('[data-gc-card="screen"] .gc-word')).toHaveText(wB, { timeout: 3000 });

    // 点「不认识」→ 同样闪正确答案；按 Enter 立刻跳过进入学一学
    await page.keyboard.press('ArrowLeft');
    const revealUnknown = page.locator('[data-gc-card="screen-reveal"]');
    await expect(revealUnknown).toHaveAttribute('data-gc-reveal-kind', 'unknown');
    await expect(revealUnknown).toContainText('你点了不认识');
    await expect(revealUnknown.locator('[data-gc-reveal-def]')).toHaveText('n. 测试词乙');
    await page.keyboard.press('Enter');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await expect(page.locator('[data-gc-card="learn"] .gc-word')).toHaveText(wB);

    const evs = await page.evaluate(() => TASK.events());
    expect(evs.some((e: any) => e.type === 'screen_known' && e.w === wA)).toBe(true);
    expect(evs.some((e: any) => e.type === 'screen_unknown' && e.w === wB)).toBe(true);
  });

  test('薄弱词正文橙色下划线、词弹窗加入攻词、攻词卡看原句跳转高亮', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [0, 1, 2],
      extra: [{ type: 'screen_unknown', w: 'reputation', offsetMs: 5000 }],
    });
    // 首页 → 打开文章任务模式
    await page.goto(`${rootUrl}/index.html#/home`);
    await page.reload();
    await page.locator('.art-card .a-open').first().click();
    await expect(page.locator('body')).toHaveClass(/task-mode/);
    const weak = page.locator('#art .w.weak[data-w="reputation"]').first();
    await expect(weak).toBeVisible();
    const bw = await weak.evaluate((el) => getComputedStyle(el).borderBottomColor);
    expect(bw).toBe('rgb(232, 137, 43)');

    // 词弹窗「加入攻词」
    await page.locator('#art .w[data-w="accommodation"]').first().click();
    await expect(page.locator('#pop')).toBeVisible();
    await expect(page.locator('#popGcAdd')).toContainText('加入攻词');
    await page.locator('#popGcAdd').click();
    await expect(page.locator('#pop')).toBeHidden();
    const added = await page.evaluate(() => {
      const st = TASK.state();
      const evs = TASK.events();
      return {
        hasAdd: evs.some((e: any) => e.type === 'gongci_add' && e.w === 'accommodation'),
        screened: st.gongci.accommodation && st.gongci.accommodation.screened,
        known: st.gongci.accommodation && st.gongci.accommodation.known,
      };
    });
    expect(added.hasAdd).toBe(true);
    expect(added.screened).toBe(true);
    expect(added.known).toBe(false);

    // 进攻词：加入的词与已知薄弱词都进学一学；「看原句」跳到正文并高亮目标词
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('[data-gc-jump]')).toBeVisible();
    await learn.locator('[data-gc-jump]').first().click();
    await expect(page.locator('body')).toHaveClass(/task-mode/);
    const target = page.locator('#art .w.gc-jump-target').first();
    await expect(target).toBeVisible({ timeout: 5000 });
    await expect(target).toHaveAttribute('data-w', /accommodation|reputation/);
  });
  test('学一学自动连读：先读单词再读今日原句，可关并持久化，手动点读不叠音', async ({ page }) => {
    // 用 init script 在每次页面加载时挂 Spy 到全局 speakAside：同步触发结束回调，记录朗读文本与口音
    await page.addInitScript(() => {
      const w = window as unknown as {
        __spoken: Array<{ text: string; acc?: string }>;
        speakAside?: (t: string, acc?: string, cb?: () => void) => void;
      };
      w.__spoken = [];
      const t0 = Date.now();
      const iv = window.setInterval(() => {
        if (typeof w.speakAside === 'function') {
          window.clearInterval(iv);
          w.speakAside = (text: string, acc?: string, cb?: () => void) => {
            w.__spoken.push({ text, acc });
            if (typeof cb === 'function') cb();
          };
        } else if (Date.now() - t0 > 10000) window.clearInterval(iv);
      }, 5);
    });
    await fresh(page);
    await seed(page, {
      todaySents: [0],
      extra: [{ type: 'screen_unknown', w: 'accommodation' }],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('[data-gc-autoread]')).toHaveAttribute('aria-pressed', 'true');
    await expect(learn.locator('[data-gc-autoread]')).toHaveText('自动朗读 开');

    // 进入词卡自动读：单词 → 原句（美式）；顺序与文本都对
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.map((x) => x.text)))
      .toEqual(['accommodation', 'Our accommodations near campus is cheap and quiet.']);
    const spoken = await page.evaluate(() => (window as unknown as { __spoken: Array<{ acc?: string }> }).__spoken.map((x) => x.acc));
    expect(spoken).toEqual(['us', 'us']);

    // 关闭自动朗读：落 localStorage，不再自动读
    await learn.locator('[data-gc-autoread]').click();
    await expect(learn.locator('[data-gc-autoread]')).toHaveAttribute('aria-pressed', 'false');
    await expect(learn.locator('[data-gc-autoread]')).toHaveText('自动朗读 关');
    expect(await page.evaluate(() => localStorage.getItem('ielts.gc.autoread'))).toBe('0');
    await page.evaluate(() => {
      const w = window as unknown as { __spoken: Array<{ text: string }> };
      w.__spoken.length = 0;
    });
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.length)).toBe(0);

    // 重新打开：立刻恢复自动连读，开关落库
    await learn.locator('[data-gc-autoread]').click();
    await expect(learn.locator('[data-gc-autoread]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('ielts.gc.autoread'))).toBe('1');
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.map((x) => x.text)))
      .toEqual(['accommodation', 'Our accommodations near campus is cheap and quiet.']);

    // 手动点读会取消掉还没播的自动队列：只读手动这一条，不再接原句
    await page.evaluate(() => {
      const w = window as unknown as { __spoken: Array<{ text: string }> };
      w.__spoken.length = 0;
    });
    await learn.locator('.gc-word-btn').click();
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.map((x) => x.text)))
      .toEqual(['accommodation']);
  });
});

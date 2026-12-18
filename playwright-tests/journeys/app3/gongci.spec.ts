// 攻词 v2 E2E：认义优先（默认不拼写）、无歧义降级、词价值分档（低价值默认不进队列）、
// 每张卡出口（跳过 / 不学可撤销）、拼写开关默认关且拼错不罚、历史拼写纠偏、完成页口径、两套统计。
import { test, expect } from '../../fixtures';

const rootUrl = process.env.E2E_ROOT_URL || '';
declare const TASK: any;
declare const ShadowPlan: any;
declare const APP3: any;
declare const VOCAB: any;

const BASE_VOCAB: Record<string, Record<string, string>> = {
  accommodation: { p: 'əˌkɒməˈdeɪʃn', us: 'əˌkɑːməˈdeɪʃn', m: 'n. 住处；膳宿',
    ex: 'The hotel provides cheap accommodations near campus.', exZh: '这家酒店在校园附近提供便宜的住宿。',
    note: '词伙：student accommodation（学生宿舍）' },
  reputation: { p: 'ˌrepjuˈteɪʃn', us: 'ˌrepjuˈteɪʃn', m: 'n. 名声；声誉',
    ex: 'She has a good reputation in the city.', exZh: '她在这座城市名声很好。' },
  orientation: { p: 'ˌɔːriənˈteɪʃn', us: 'ˌɔːriənˈteɪʃn', m: 'n. 入学指导；方向',
    ex: 'Freshmen attend orientation week.', exZh: '新生参加入学指导周。' },
  congestion: { p: 'kənˈdʒestʃən', us: 'kənˈdʒestʃən', m: 'n. 拥堵；拥挤',
    ex: 'The city suffers from heavy congestion every morning.', exZh: '这座城市每天早上都饱受严重拥堵。' },
  gazette: { p: 'ɡəˈzet', us: 'ɡəˈzet', m: 'n. 公报；报纸',
    ex: 'The news appeared in the official gazette.', exZh: '这则消息出现在官方公报上。' },
  steam: { p: 'stiːm', us: 'stiːm', m: 'n. 蒸汽',
    ex: 'The machine runs on steam.', exZh: '这台机器靠蒸汽运转。' },
  engine: { p: 'ˈendʒɪn', us: 'ˈendʒɪn', m: 'n. 发动机；引擎',
    ex: 'The engine started with a loud noise.', exZh: '发动机伴着巨响启动了。' },
  turbine: { p: 'ˈtɜːbaɪn', us: 'ˈtɜːrbaɪn', m: 'n. 涡轮机', ex: 'The turbine spins fast.', exZh: '涡轮机转得很快。' },
  summit: { p: 'ˈsʌmɪt', us: 'ˈsʌmɪt', m: 'n. 顶峰；峰会', ex: 'They reached the summit.', exZh: '他们到达了顶峰。' },
  vessel: { p: 'ˈvesl', us: 'ˈvesl', m: 'n. 船只；容器', ex: 'The vessel left the port.', exZh: '船离开了港口。' },
  meadow: { p: 'ˈmedəʊ', us: 'ˈmedoʊ', m: 'n. 草地', ex: 'Cows graze in the meadow.', exZh: '牛在草地上吃草。' },
  comrade: { p: 'ˈkɒmreɪd', us: 'ˈkɑːmræd', m: 'n. 同志', ex: 'He greeted his comrade.', exZh: '他向同志打招呼。' },
  ledger: { p: 'ˈledʒə', us: 'ˈledʒər', m: 'n. 总账本', ex: 'The ledger records every sale.', exZh: '总账本记录了每笔销售。' },
  anchor: { p: 'ˈæŋkə', us: 'ˈæŋkər', m: 'n. 锚；主持人', ex: 'The ship dropped anchor.', exZh: '船抛下了锚。' },
  blanket: { p: 'ˈblæŋkɪt', us: 'ˈblæŋkɪt', m: 'n. 毯子', ex: 'She wrapped herself in a blanket.', exZh: '她用毯子裹住自己。' },
  lantern: { p: 'ˈlæntən', us: 'ˈlæntərn', m: 'n. 灯笼', ex: 'A lantern hung by the door.', exZh: '门边挂着一盏灯笼。' },
  carriage: { p: 'ˈkærɪdʒ', us: 'ˈkærɪdʒ', m: 'n. 四轮马车', ex: 'The old carriage stood by the gate.', exZh: '那辆四轮马车停在门边。' },
  wagon: { p: 'ˈwæɡən', us: 'ˈwæɡən', m: 'n. 四轮运货马车', ex: 'The wagon carried hay.', exZh: '四轮运货马车运着干草。' },
  pedicab: { p: 'ˈpedIkæb', us: 'ˈpedIkæb', m: 'n. 三轮车', ex: 'He rode a pedicab home.', exZh: '他坐三轮车回家。' },
};

const DEFAULT_TIERS: Record<string, string> = {
  accommodation: 'prod', reputation: 'prod', orientation: 'prod', congestion: 'prod',
  carriage: 'low', wagon: 'low', pedicab: 'low',
};

const BASE_CHAPTERS = [
  { title: '校园与文化', words: ['accommodation', 'reputation', 'orientation', 'congestion'] },
  { title: '历史与发明', words: ['gazette', 'engine', 'steam', 'turbine'] },
  { title: '地球与生命', words: ['summit', 'vessel', 'meadow', 'comrade', 'ledger', 'anchor', 'blanket', 'lantern', 'carriage', 'wagon', 'pedicab'] },
];

const BASE_SECTIONS = [{
  title: '校园与文化',
  zh: '校园故事六则',
  paragraphs: [[
    'The city suffers from heavy [[congestion:congestion]] every morning.',
    'Our [[accommodation:accommodations]] near campus is cheap and quiet.',
    'The college has a good [[reputation:reputation]] in the city.',
    'Freshmen attend [[orientation:orientation]] week before classes.',
    'The old [[carriage:carriage]] stood beside the [[wagon:wagon]] and the [[pedicab:pedicab]].',
    'The local [[gazette:gazette]] reported that the old [[engine:engine]] started again.',
  ]],
  sentZh: [[
    '这座城市每天早上都饱受严重拥堵。',
    '校园附近的住宿便宜又安静。',
    '这所学院在城市里名声很好。',
    '新生在开课前参加入学指导周。',
    '那辆四轮马车停在四轮运货马车和三轮车旁边。',
    '当地公报报道那台旧发动机又启动了。',
  ]],
}];

type StubOpts = {
  vocab?: Record<string, Record<string, string>>;
  chapters?: Array<{ title: string; words: string[] }>;
  sections?: unknown[];
  tiers?: Record<string, string>;
};

async function stubData(page: import('@playwright/test').Page, opts: StubOpts = {}) {
  const vocab = opts.vocab || BASE_VOCAB;
  const chapters = opts.chapters || BASE_CHAPTERS;
  const sections = opts.sections || BASE_SECTIONS;
  const tiers: Record<string, string> = {};
  Object.keys(vocab).forEach((w) => { tiers[w] = 'rec'; });
  Object.assign(tiers, DEFAULT_TIERS, opts.tiers || {});
  await page.route('**/data/sections.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sections) }));
  await page.route('**/data/vocab.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(vocab) }));
  await page.route('**/data/chapters.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chapters) }));
  await page.route('**/data/collocations.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/data/word-tiers.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tiers) }));
}

type SeedExtra = {
  type: string; w?: string | null; daysAgo?: number; offsetMs?: number;
  s?: number; kind?: string; days?: number; to?: number; mode?: string;
};

async function fresh(page: import('@playwright/test').Page, opts: StubOpts = {}) {
  const waitReady = () => page.waitForFunction(
    () => (window as unknown as { __APP_READY?: boolean }).__APP_READY === true,
    undefined, { timeout: 20000 },
  );
  await stubData(page, opts);
  await page.goto(`${rootUrl}/index.html`);
  await waitReady();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitReady();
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
      if (x.mode) more.mode = x.mode;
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
  // 新六篇多拉 story-guide/story-legacy 两份数据，等引擎真的 loadRoot 落盘后再断言，
  // 否则 reload 刚结束就 evaluate 会读到 ROOT2 尚为 null 的空事件表。
  await page.waitForFunction(() => {
    try { return (window as unknown as { __APP_READY?: boolean }).__APP_READY === true && typeof TASK === 'object' && !!TASK.state() && TASK.state().v === 2; } catch (e) { return false; }
  }, undefined, { timeout: 20000 });
  // 2026-12-18：进页先给「开始今日攻词（共 X 词）」确认屏（防误触），测试统一点开始。
  try {
    if (await page.locator('.gc-page[data-gc-phase="confirm"] [data-gc-start]').count()) {
      await page.locator('.gc-page[data-gc-phase="confirm"] [data-gc-start]').click();
    }
  } catch (e) {}
}

function firstSense(m: string) {
  return String(m || '').replace(/^[a-z]+\.\s*/i, '').split(/[；;]/)[0].trim();
}

async function answerMeaning(page: import('@playwright/test').Page, word: string, correct: boolean, mOverride?: string) {
  const card = page.locator('.gc-card').first();
  const mode = await card.getAttribute('data-gc-answer-mode');
  if (mode === 'self') {
    await card.locator(`[data-gc-self="${correct ? 'known' : 'unknown'}"]`).click();
    return;
  }
  const sense = firstSense(mOverride || BASE_VOCAB[word]?.m || '');
  const ctx = await page.evaluate((w) => {
    try { return typeof contextSenseOf === 'function' ? (contextSenseOf(w, 0) || '') : ''; } catch (e) { return ''; }
  }, word).catch(() => '');
  const ctxSense = firstSense(ctx);
  const opts = card.locator('[data-gc-meaning-opt]');
  const n = await opts.count();
  for (let i = 0; i < n; i++) {
    const txt = await opts.nth(i).innerText();
    const hit = txt.includes(sense) || (!!ctxSense && txt.includes(ctxSense));
    if (hit === correct) { await opts.nth(i).click(); return; }
  }
  await opts.first().click();
}

async function resolveSpotIfAny(page: import('@playwright/test').Page) {
  for (let guard = 0; guard < 8; guard++) {
    if ((await page.locator('.gc-page').getAttribute('data-gc-phase')) !== 'spot') return;
    const word = (await page.locator('[data-gc-card="spot"] .gc-word').first().innerText()).trim();
    await answerMeaning(page, word, true);
    await page.locator('[data-gc-feedback]').waitFor();
    await page.locator('[data-gc-next]').click();
  }
}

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

test.describe('攻词 v2（认义优先 / 分档 / 跳过与不学）', () => {
  test('全流程：批量认义测一测→认义验证不拼写→完成页 8 项对账→统计页两套口径分开', async ({ page }) => {
    await fresh(page);
    await expect(page.locator('#gcEntry')).toBeVisible();
    await expect(page.locator('[data-gc-home-review]')).toHaveText('今日复习 0/0');
    await expect(page.locator('[data-gc-home-screen]')).toHaveText('测一测 0/0');

    await seed(page, { todaySents: [0, 1, 2, 3, 4, 5] });
    await page.goto(`${rootUrl}/index.html#/home`);
    await page.reload();
    await expect(page.locator('[data-gc-home-screen]')).toContainText('测一测 0/6');
    await expect(page.locator('[data-gc-home-screen]')).toContainText('低价值 3');
    await expect(page.locator('[data-gc-home-total]')).toHaveText('今日遇到 9 词');
    await page.locator('#gcEntry .gc-e-title').click();
    await expect(page).toHaveURL(/#\/gongci$/);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'confirm');
    await expect(page.locator('[data-gc-start]')).toContainText('开始今日攻词（共 6 词）');
    await page.locator('[data-gc-start]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');

    // 引导 v4；拼写开关默认关
    await expect(page.locator('.gc-guide li')).toHaveCount(3);
    await expect(page.locator('[data-gc-spelling-toggle]')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-gc-spelling-toggle]')).toHaveText('拼写练习 关');
    await page.locator('[data-gc-guide-close]').click();
    await expect(page.locator('.gc-guide')).toHaveCount(0);

    await expect(page.locator('[data-gc-stat="screen"]')).toContainText('测一测 0/6');
    await expect(page.locator('[data-gc-stat="screen"]')).toContainText('低价值 3');
    await expect(page.locator('[data-gc-stat="today"]')).toContainText('今日读完 6 句 · 今日遇到 9 词');

    const screenCard = page.locator('[data-gc-card="screen"]');
    await expect(screenCard.locator('.gc-word')).toHaveText('congestion');
    await expect(screenCard.locator('.gc-tier')).toHaveText('产出词');
    await expect(screenCard.locator('[data-gc-skip]')).toBeVisible();
    await expect(screenCard.locator('[data-gc-exclude]')).toBeVisible();
    await expect(screenCard).not.toContainText('住处');

    // 切批量模式：低价值 3 词不在测一测；可多选「不学」1 词；勾 2 词不认识
    await page.locator('[data-gc-mode="batch"]').click();
    const batch = page.locator('[data-gc-card="screen"][data-gc-screen-mode="batch"]');
    await expect(batch.locator('.gc-b-row')).toHaveCount(6);
    for (const low of ['carriage', 'wagon', 'pedicab']) {
      await expect(batch.locator(`[data-gc-batch-row="${low}"]`)).toHaveCount(0);
    }
    await batch.locator('input[data-gc-batch-exclude="orientation"]').check();
    await batch.locator('input[data-gc-batch-unknown="accommodation"]').check();
    await batch.locator('input[data-gc-batch-unknown="reputation"]').check();
    await expect(batch.locator('[data-gc-batch-count]')).toHaveText('已勾 2 个不认识 · 1 个不学');
    await batch.locator('[data-gc-batch-submit]').click();

    // 若命中 10% 抽查：直接进入认义题（不拼写），答对通过
    await resolveSpotIfAny(page);

    // 学一学：产出词优先，已排除的 orientation 与低价值 3 词都不在队列
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learnQueue: string[] = await page.evaluate(() => APP3.gongciTodayInfo().learnQueue);
    expect(learnQueue).toEqual(['accommodation', 'reputation']);
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('.gc-tier')).toHaveText('产出词');
    await expect(learn.locator('[data-gc-learn-skip]')).toBeVisible();
    await expect(learn.locator('[data-gc-learn-exclude]')).toBeVisible();
    for (let i = 0; i < 3; i++) {
      if ((await page.locator('.gc-page').getAttribute('data-gc-phase')) !== 'learn') break;
      const btn = page.locator('[data-gc-learn-next]');
      const txt = await btn.innerText();
      await btn.click();
      if (txt.includes('开始认义验证')) break;
    }

    // 认义验证：默认认义选择题，不出现输入框；答对/答错都有反馈
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    const cloze = page.locator('[data-gc-card="cloze"]');
    await expect(cloze).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await expect(page.locator('#gcInput')).toHaveCount(0);
    await expect(cloze.locator('[data-gc-quiz-sent]')).toContainText('accommodations');
    await answerMeaning(page, 'accommodation', true);
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await page.locator('[data-gc-next]').click();

    await expect(cloze).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await answerMeaning(page, 'reputation', false);
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(fb).toContainText('1 天后再复习');
    await expect(fb.locator('[data-gc-appeal]')).toBeVisible();
    await page.locator('[data-gc-next]').click();
    // 完成页：8 项指标与恒等式
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    const t = await page.evaluate(() => APP3.gongciTodayInfo());
    expect(t.totalWords).toBe(9);
    expect(t.lowValueCount).toBe(3);
    expect(t.excludedCount).toBe(1);
    expect(t.screenTestedCount).toBe(5);
    expect(t.screenKnownCount).toBe(3);
    expect(t.screenUnknownCount).toBe(2);
    expect(t.trueRate).toBeCloseTo(0.6, 4);
    await expect(fin.locator('[data-gc-sum="sentences"]')).toHaveText('6');
    await expect(fin.locator('[data-gc-sum="total"]')).toHaveText('9');
    await expect(fin.locator('[data-gc-sum="tested"]')).toHaveText('5');
    await expect(fin.locator('[data-gc-sum="skipped"]')).toHaveText('0');
    await expect(fin.locator('[data-gc-sum="low"]')).toHaveText('3');
    await expect(fin.locator('[data-gc-sum="excluded"]')).toHaveText('1');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText('60%');
    await expect(fin.locator('[data-gc-sum="due-tomorrow"]')).not.toHaveText('—');
    await expect(fin.locator('[data-gc-breakdown]')).toContainText('今日遇到 9 词（含重复出现的同一词只计一次）= 实测 5 + 跳过 0 + 低价值 3 + 已排除 1');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('跳过 0 个，未完成');
    const lowBox = fin.locator('[data-gc-low-removed]');
    await expect(lowBox).toContainText('carriage');
    await expect(lowBox).toContainText('wagon');
    await expect(lowBox).toContainText('pedicab');
    await expect(page.locator('[data-gc-reveal-def], [data-gc-legacy-note]')).toHaveCount(0);

    const evs = await page.evaluate(() => TASK.events());
    const types = evs.map((e: any) => e.type);
    expect(types.filter((x: string) => x === 'gongci_exclude')).toHaveLength(1);
    expect(types.filter((x: string) => x === 'cloze_wrong')).toHaveLength(1);
    expect(types.find((x: any) => x === 'cloze_wrong' && false)).toBeUndefined();
    const wrongEv = evs.find((e: any) => e.type === 'cloze_wrong');
    expect(wrongEv.mode).toBe('meaning');
    expect(wrongEv.kind).toBe('learn');
    expect(evs.find((e: any) => e.type === 'cloze_correct').mode).toBe('meaning');
    expect(evs.find((e: any) => e.type === 'gongci_exclude').kind).toBe('batch');
    // 历史未验证词 steam（有 contact 但没有今日句？这里 steam 无今日 contact，仅出现在词库）
    await page.evaluate(() => { TASK.initPlan(15); });
    await page.goto(`${rootUrl}/index.html#/stats`);
    await expect(page.locator('[data-block="gongci"]')).toBeVisible();
    const block = page.locator('[data-block="gongci"]');
    await expect(block).toContainText('价值三档互斥');
    await expect(block).toContainText('状态五类互斥');
    const valNums = (await block.locator('[data-gc-value-tiers] .st-num b').allTextContents()).map(Number);
    const stNums = (await block.locator('[data-gc-status] .st-num b').allTextContents()).map(Number);
    expect(valNums).toHaveLength(3);
    expect(valNums.reduce((a, b) => a + b, 0)).toBe(19);
    expect(valNums).toEqual([4, 12, 3]);
    expect(stNums).toHaveLength(5);
    expect(stNums.reduce((a, b) => a + b, 0)).toBe(19);
    await expect(block.locator('[data-gc-value-tiers]')).toContainText('产出词');
    await expect(block.locator('[data-gc-value-tiers]')).toContainText('认读词');
    await expect(block.locator('[data-gc-value-tiers]')).toContainText('低价值词');
    await expect(block.locator('[data-gc-status]')).toContainText('已排除（不学）');
    await expect(block.locator('[data-gc-status]')).toContainText('未接触');
  });

  test('10% 认义抽查：通过只确认认识不额外跳级；失败记不认识并进学一学', async ({ page }) => {
    const [spotA, spotB] = findSpotWords(2);
    const vocab: Record<string, Record<string, string>> = Object.assign({}, BASE_VOCAB, {
      [spotA]: { p: 'prəʊb', us: 'proʊb', m: 'n. 抽查词甲', ex: `We saw ${spotA} today.`, exZh: '我们今天看到了抽查词甲。' },
      [spotB]: { p: 'prəʊb', us: 'proʊb', m: 'n. 抽查词乙', ex: `We saw ${spotB} today.`, exZh: '我们今天看到了抽查词乙。' },
    });
    const sections = [{
      title: '校园与文化', zh: '抽查故事',
      paragraphs: [[`We saw [[${spotA}:${spotA}]] and [[${spotB}:${spotB}]] today.`]],
      sentZh: [['我们今天看到了抽查词甲和抽查词乙。']],
    }];
    await fresh(page, { vocab, sections, chapters: [{ title: '校园与文化', words: [spotA, spotB] }],
      tiers: { [spotA]: 'prod', [spotB]: 'prod' } });
    await seed(page, { todaySents: [0] });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    const screen = page.locator('[data-gc-card="screen"]');
    await expect(screen.locator('.gc-word')).toHaveText(spotA);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'spot');
    const spot = page.locator('[data-gc-card="spot"]');
    await expect(spot).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await expect(spot.locator('.gc-step-tag')).toHaveText('抽查 · 认义（10%）');
    await expect(page.locator('#gcInput')).toHaveCount(0);
    await answerMeaning(page, spotA, true, vocab[spotA].m);
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'ok');
    await expect(fb).toContainText('抽查通过');
    await expect(fb).toContainText('不额外跳级推进间隔');
    await page.locator('[data-gc-next]').click();
    const stA = await page.evaluate((w) => {
      const g = TASK.state().gongci[w];
      return { known: g.known, step: g.step, due: g.due, weak: g.weak };
    }, spotA);
    expect(stA.known).toBe(true);
    expect(stA.step).toBe(0);
    expect(stA.due).toBe(0);
    expect(stA.weak).toBe(false);

    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    await expect(screen.locator('.gc-word')).toHaveText(spotB);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'spot');
    await answerMeaning(page, spotB, false, vocab[spotB].m);
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(page.locator('[data-gc-feedback]')).toContainText('抽查没通过');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await expect(page.locator('[data-gc-card="learn"] .gc-word')).toHaveText(spotB);
    const evs = await page.evaluate(() => TASK.events());
    const knownEv = evs.find((e: any) => e.type === 'screen_known');
    const unknownEv = evs.find((e: any) => e.type === 'screen_unknown');
    expect(knownEv.kind).toBe('spot_pass');
    expect(knownEv.mode).toBe('meaning');
    expect(unknownEv.kind).toBe('spot_fail');
    expect(unknownEv.mode).toBe('meaning');
    const stB = await page.evaluate((w) => {
      const g = TASK.state().gongci[w];
      return { known: g.known, weak: g.weak };
    }, spotB);
    expect(stB.known).toBe(false);
    expect(stB.weak).toBe(true);
  });

  test('认义题选项不足时降级为自评；低价值词手动加入攻词可覆盖默认并进入认义验证', async ({ page }) => {
    await fresh(page);
    // 只有低价值 3 个候选，且低价值互相不做干扰项 → 选项不足降级自评
    await seed(page, {
      todaySents: [4],
      extra: [{ type: 'gongci_add', w: 'carriage', offsetMs: 500 }],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('.gc-word')).toHaveText('carriage');
    await expect(learn.locator('.gc-tier')).toHaveText('低价值词');
    await learn.locator('[data-gc-learn-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    const card = page.locator('[data-gc-card="cloze"]');
    await expect(card).toHaveAttribute('data-gc-answer-mode', 'self');
    await expect(card).toContainText('选项不足，已降级为看原句自评');
    await expect(card.locator('[data-gc-quiz-sent]')).toContainText('carriage');
    await expect(card.locator('[data-gc-skip]')).toBeVisible();
    await expect(card.locator('[data-gc-exclude]')).toBeVisible();
    await card.locator('[data-gc-self="known"]').click();
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const st = await page.evaluate(() => {
      const g = TASK.state().gongci.carriage;
      return { known: g.known, explicit: g.explicit, lastResult: g.lastResult, weak: g.weak };
    });
    expect(st.known).toBe(false);
    expect(st.explicit).toBe(true);
    expect(st.lastResult).toBe('correct');
    expect(st.weak).toBe(false);
    const ev = await page.evaluate(() => TASK.events().find((e: any) => e.type === 'cloze_correct'));
    expect(ev.kind).toBe('learn');
    expect(ev.mode).toBe('self');
  });

  test('到期复习默认认义：答错重置 1 天后，不进入拼写', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [1],
      extra: [
        { type: 'screen_unknown', w: 'accommodation', daysAgo: 1, kind: 'one' },
        { type: 'cloze_correct', w: 'accommodation', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn', mode: 'meaning' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    await expect(page.locator('[data-gc-stat="review"]')).toHaveText('今日复习 0/1');
    const review = page.locator('[data-gc-card="review"]');
    await expect(review).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await expect(review.locator('.gc-step-tag')).toContainText('复习到期词 · 认义');
    await expect(page.locator('#gcInput')).toHaveCount(0);
    await expect(review.locator('[data-gc-skip]')).toBeVisible();
    await expect(review.locator('[data-gc-exclude]')).toBeVisible();
    await answerMeaning(page, 'accommodation', false);
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(fb).toContainText('accommodation');
    await expect(fb).toContainText('1 天后再复习');
    await expect(page.locator('[data-gc-stat="review"]')).toHaveText('今日复习 1/1');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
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
    const ev = await page.evaluate(() => TASK.events().find((e: any) => e.type === 'cloze_wrong'));
    expect(ev.mode).toBe('meaning');
    expect(ev.kind).toBe('review');
    await expect(page.locator('[data-gc-card="finish"] [data-gc-sum="rate"]')).toHaveText('0%');
    await expect(page.locator('[data-gc-card="finish"] [data-gc-sum="due-tomorrow"]')).toHaveText('1');
  });

  test('拼写练习默认关；开启后仅产出词用拼写、空提交有提示、拼错不记错不罚间隔、可跳过', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [1],
      extra: [
        { type: 'screen_unknown', w: 'accommodation', daysAgo: 1, kind: 'one' },
        { type: 'cloze_correct', w: 'accommodation', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn', mode: 'meaning' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    // 默认关：认义卡，无输入框
    await expect(page.locator('[data-gc-card="review"]')).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await expect(page.locator('#gcInput')).toHaveCount(0);
    // 开启拼写练习 → 产出词立刻变为拼写卡
    await page.locator('[data-gc-spelling-toggle]').click();
    await expect(page.locator('[data-gc-spelling-toggle]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('ielts.gc.spelling'))).toBe('1');
    await expect(page.locator('[data-gc-card="review"]')).toHaveAttribute('data-gc-answer-mode', 'typing');
    await expect(page.locator('#gcInput')).toBeVisible();

    // 空提交：明确提示，不产生事件
    const evCountBefore = await page.evaluate(() => TASK.events().length);
    await page.locator('[data-gc-card="review"] button[type="submit"]').click();
    await expect(page.locator('#gcEmptyHint')).toBeVisible();
    await expect(page.locator('#gcEmptyHint')).toContainText('请先输入拼写再提交');
    expect(await page.evaluate(() => TASK.events().length)).toBe(evCountBefore);

    // 拼错：只提示正确拼法，不记不认识、不罚间隔、不影响真认识率
    const before = await page.evaluate(() => JSON.parse(JSON.stringify(TASK.state().gongci.accommodation)));
    await page.locator('#gcInput').fill('zzzzzz');
    await page.locator('#gcInput').press('Enter');
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'bad spelling-miss');
    await expect(fb).toContainText('拼写没对上（不记错）');
    await expect(fb.locator('[data-gc-correct-spelling]')).toHaveText('accommodations');
    await expect(fb).toContainText('不记不认识、不罚间隔、不影响真认识率');
    const after = await page.evaluate(() => TASK.state().gongci.accommodation);
    expect(after.known).toBe(before.known);
    expect(after.step).toBe(before.step);
    expect(after.due).toBe(before.due);
    expect(after.lastResult).toBe(before.lastResult);
    expect(after.weak).toBe(before.weak);
    const evs = await page.evaluate(() => TASK.events());
    expect(evs.filter((e: any) => e.type === 'cloze_wrong')).toHaveLength(0);
    const skipEv = evs[evs.length - 1];
    expect(skipEv.type).toBe('gongci_skip');
    expect(skipEv.kind).toBe('review');
    expect(skipEv.spelling).toBe(1);
    // 跳过语义：今日队列移除、到期日不变；完成页跳过 1 个未完成
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText('—');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('跳过 1 个，未完成');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('accommodation');
  });

  test('拼写开启后认读词仍只考认义', async ({ page }) => {
    await fresh(page);
    await page.evaluate(() => localStorage.setItem('ielts.gc.spelling', '1'));
    await seed(page, {
      todaySents: [5],
      extra: [
        { type: 'screen_unknown', w: 'gazette', daysAgo: 1, kind: 'one' },
        { type: 'cloze_correct', w: 'gazette', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn', mode: 'meaning' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    await expect(page.locator('[data-gc-card="review"]')).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await expect(page.locator('#gcInput')).toHaveCount(0);
  });

  test('学一学跳过：一次移到队尾，再次顺延到明天；完成页报未完成；明天回到队列', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [1, 2],
      extra: [
        { type: 'screen_unknown', w: 'accommodation', offsetMs: 500, kind: 'one', mode: 'meaning' },
        { type: 'screen_unknown', w: 'reputation', offsetMs: 600, kind: 'one', mode: 'meaning' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('.gc-word')).toHaveText('accommodation');
    await learn.locator('[data-gc-learn-skip]').click();
    // 第一次跳过：移到今日队尾，注意提示；下一个是 reputation
    await expect(learn.locator('[data-gc-learn-skip-note]')).toContainText('移到今日队尾');
    await expect(learn.locator('[data-gc-learn-skip-note]')).toContainText('accommodation');
    await expect(learn.locator('.gc-word')).toHaveText('reputation');
    await learn.locator('[data-gc-learn-next]').click();
    await expect(learn.locator('.gc-word')).toHaveText('accommodation');
    await learn.locator('[data-gc-learn-skip]').click();
    // 第二次跳过：顺延明天；reputation 进入认义验证
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    const cloze = page.locator('[data-gc-card="cloze"]');
    await expect(cloze.locator('.gc-word')).toHaveText('reputation');
    await answerMeaning(page, 'reputation', true);
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('跳过 1 个，未完成');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('accommodation');
    const next = await page.evaluate(() => {
      const SP = ShadowPlan;
      const st = TASK.state();
      const tierOf = (w: string) => ((window as any).WORD_TIERS && (window as any).WORD_TIERS[w]) || 'rec';
      const tmr = SP.gongciToday(st, {
        now: Date.now() + SP.DAY_MS, boundaryHour: 4,
        allWords: Object.keys(VOCAB), wordsOf: (s: number) => TASK.sentWordsOf(s), tierOf,
      });
      return { learnQueue: tmr.learnQueue, deferred: tmr.learnDeferredWords };
    });
    expect(next.learnQueue).toContain('accommodation');
    expect(next.learnQueue).not.toContain('reputation');
  });

  test('复习跳过与验证跳过：今日移除、到期日不变，明天再出现；不记错不改间隔', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [1],
      extra: [
        { type: 'screen_unknown', w: 'accommodation', daysAgo: 1, kind: 'one' },
        { type: 'cloze_correct', w: 'accommodation', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn', mode: 'meaning' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    const before = await page.evaluate(() => JSON.parse(JSON.stringify(TASK.state().gongci.accommodation)));
    await page.locator('[data-gc-card="review"] [data-gc-skip]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const after = await page.evaluate(() => TASK.state().gongci.accommodation);
    expect(after.due).toBe(before.due);
    expect(after.step).toBe(before.step);
    expect(after.lastResult).toBe(before.lastResult);
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('accommodation');
    const evs = await page.evaluate(() => TASK.events());
    const skipEv = evs[evs.length - 1];
    expect(skipEv.type).toBe('gongci_skip');
    expect(skipEv.kind).toBe('review');
    const tmr = await page.evaluate(() => {
      const SP = ShadowPlan;
      const st = TASK.state();
      const tierOf = (w: string) => ((window as any).WORD_TIERS && (window as any).WORD_TIERS[w]) || 'rec';
      const t = SP.gongciToday(st, {
        now: Date.now() + SP.DAY_MS, boundaryHour: 4,
        allWords: Object.keys(VOCAB), wordsOf: (s: number) => TASK.sentWordsOf(s), tierOf,
      });
      return { reviewQueue: t.reviewQueue };
    });
    expect(tmr.reviewQueue).toContain('accommodation');
  });

  test('学一学验证跳过：今日移除、状态不变，明天再出现；完成页报跳过未完成', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [2],
      extra: [{ type: 'screen_unknown', w: 'reputation', offsetMs: 500, kind: 'one', mode: 'meaning' }],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await page.locator('[data-gc-learn-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    const before = await page.evaluate(() => JSON.parse(JSON.stringify(TASK.state().gongci.reputation)));
    await page.locator('[data-gc-card="cloze"] [data-gc-skip]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const after = await page.evaluate(() => TASK.state().gongci.reputation);
    expect(after.step).toBe(before.step);
    expect(after.due).toBe(before.due);
    expect(after.known).toBe(before.known);
    await expect(page.locator('[data-gc-card="finish"] [data-gc-skipped-incomplete]')).toContainText('reputation');
    const ev = await page.evaluate(() => TASK.events()[TASK.events().length - 1]);
    expect(ev.type).toBe('gongci_skip');
    expect(ev.kind).toBe('cloze');
    const tmr = await page.evaluate(() => {
      const SP = ShadowPlan;
      const st = TASK.state();
      const tierOf = (w: string) => ((window as any).WORD_TIERS && (window as any).WORD_TIERS[w]) || 'rec';
      const t = SP.gongciToday(st, {
        now: Date.now() + SP.DAY_MS, boundaryHour: 4,
        allWords: Object.keys(VOCAB), wordsOf: (s: number) => TASK.sentWordsOf(s), tierOf,
      });
      return { learnQueue: t.learnQueue };
    });
    expect(tmr.learnQueue).toContain('reputation');
  });

  test('测一测跳过：不计真认识率分母、完成页报未完成；不学可撤销且刷新后保持', async ({ page }) => {
    await fresh(page);
    await seed(page, { todaySents: [0, 1, 2] });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    const card = page.locator('[data-gc-card="screen"]');
    await expect(card.locator('.gc-word')).toHaveText('congestion');
    // 跳过第一个
    await card.locator('[data-gc-skip]').click();
    await expect(card.locator('.gc-word')).toHaveText('accommodation');
    // 第二个点不学
    await card.locator('[data-gc-exclude]').click();
    const undo = page.locator('[data-gc-undo-exclude]');
    await expect(undo).toContainText('accommodation');
    await expect(card.locator('.gc-word')).toHaveText('reputation');
    // 刷新后排除仍生效（不学 = 永久移出攻词）
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    await expect(page.locator('.gc-page [data-gc-stat="screen"]')).toContainText('测一测 0/1');
    await expect(page.locator('[data-gc-card="screen"] .gc-word')).toHaveText('reputation');
    const excludedNow = await page.evaluate(() => TASK.state().gongci.accommodation.excluded);
    expect(excludedNow).toBe(true);
    // 从已排除面板撤销
    await page.locator('[data-gc-excluded-toggle]').click();
    const panel = page.locator('[data-gc-excluded-panel]');
    await expect(panel).toContainText('accommodation');
    await panel.locator('[data-gc-include="accommodation"]').click();
    const restored = await page.evaluate(() => {
      const g = TASK.state().gongci.accommodation || {};
      return { excluded: !!g.excluded, excludedAt: g.excludedAt };
    });
    expect(restored.excluded).toBe(false);
    await expect(page.locator('.gc-page [data-gc-stat="screen"]')).toContainText('测一测 0/2');
    const evs = await page.evaluate(() => TASK.events().map((e: any) => e.type));
    expect(evs.filter((x: string) => x === 'gongci_exclude')).toHaveLength(1);
    expect(evs.filter((x: string) => x === 'gongci_include')).toHaveLength(1);
    expect(evs.filter((x: string) => x === 'gongci_skip')).toHaveLength(1);
    // 撤回未学完的两个词：跳过与撤销可正常收尾（撤销后排队顺序回到 contact 顺序）
    await expect(page.locator('[data-gc-card="screen"] .gc-word')).toHaveText('accommodation');
    await page.locator('[data-gc-card="screen"] [data-gc-skip]').click();
    await expect(page.locator('[data-gc-card="screen"] .gc-word')).toHaveText('reputation');
    await page.locator('[data-gc-card="screen"] [data-gc-skip]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-sum="tested"]')).toHaveText('0');
    await expect(fin.locator('[data-gc-sum="skipped"]')).toHaveText('3');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText('—');
    await expect(fin.locator('[data-gc-skipped-incomplete]')).toContainText('跳过 3 个，未完成');
  });

  test('低价值词默认跳过：不进学一学 / 不进明日复习、不占名额；存量自动清理并列出', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [4],
      extra: [
        // 存量：今天之前已经测过/学过低价值词
        { type: 'screen_unknown', w: 'carriage', daysAgo: 1, kind: 'one' },
        { type: 'cloze_correct', w: 'carriage', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn' },
        { type: 'screen_unknown', w: 'wagon', daysAgo: 1, kind: 'one' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const t = await page.evaluate(() => APP3.gongciTodayInfo());
    expect(t.totalWords).toBe(3);
    expect(t.lowValueCount).toBe(3);
    expect(t.screenPending).toEqual([]);
    expect(t.learnQueue).toEqual([]);
    expect(t.reviewQueue).toEqual([]);
    expect(t.dueTomorrow).toBe(0);
    expect(t.trueRate).toBeNull();
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin.locator('[data-gc-sum="rate"]')).toHaveText('—');
    await expect(fin.locator('[data-gc-sum="low"]')).toHaveText('3');
    await expect(fin.locator('[data-gc-sum="tested"]')).toHaveText('0');
    const lowBox = fin.locator('[data-gc-low-removed]');
    await expect(lowBox).toContainText('carriage');
    await expect(lowBox).toContainText('wagon');
    await expect(lowBox).toContainText('pedicab');
    await expect(lowBox.locator('[data-gc-retire-low]')).toBeVisible();
    await lowBox.locator('[data-gc-retire-low]').click();
    const ex = await page.evaluate(() => {
      const st = TASK.state();
      return { carriage: st.gongci.carriage.excluded, wagon: st.gongci.wagon.excluded, pedicab: !!(st.gongci.pedicab && st.gongci.pedicab.excluded) };
    });
    expect(ex).toEqual({ carriage: true, wagon: true, pedicab: false });
    await expect(page.locator('[data-gc-excluded-toggle]')).toHaveText('已排除 2');
  });

  test('历史拼写误判追加纠偏：原事件保留、不猜认识/不认识，转为待认义复测', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [1, 2],
      extra: [
        // 旧版拼写抽查失败 / 挖空答错（无 mode），且是这些词的最后状态事件
        { type: 'screen_unknown', w: 'accommodation', offsetMs: 300, kind: 'spot_fail' },
        { type: 'cloze_wrong', w: 'reputation', offsetMs: 400, kind: 'learn' },
        // 真实「不认识」（批量测一测）不应被纠偏
        { type: 'screen_unknown', w: 'orientation', offsetMs: 500, kind: 'one' },
      ],
    });
    await openGongci(page);
    // init 时自动追加纠偏事件；两词回到未验证待测
    const res = await page.evaluate(() => {
      const evs = TASK.events();
      const st = TASK.state();
      return {
        rect: evs.filter((e: any) => e.type === 'gongci_rectify').map((e: any) => ({ w: e.w, kind: e.kind, to: e.to, src: e.src })),
        oldSpot: evs.filter((e: any) => e.type === 'screen_unknown' && e.w === 'accommodation').length,
        oldCloze: evs.filter((e: any) => e.type === 'cloze_wrong' && e.w === 'reputation').length,
        acc: !!st.gongci.accommodation,
        rep: !!st.gongci.reputation,
        oriWeak: !!(st.gongci.orientation && st.gongci.orientation.weak),
        t: APP3.gongciTodayInfo().screenPending.slice(),
      };
    });
    expect(res.rect.map((x: any) => x.w).sort()).toEqual(['accommodation', 'reputation']);
    for (const r of res.rect) {
      expect(r.kind).toBe('legacy-spelling');
      expect(r.to).toBe('unverified');
      expect(r.src).toBeTruthy();
    }
    expect(res.oldSpot).toBe(1);
    expect(res.oldCloze).toBe(1);
    expect(res.acc).toBe(false);
    expect(res.rep).toBe(false);
    expect(res.oriWeak).toBe(true);
    // 纠偏后的词重新出现在今日测一测待测中（未猜成认识或跳过）
    expect(res.t).toContain('accommodation');
    expect(res.t).toContain('reputation');
    // 幂等：刷新不会重复追加纠偏
    await openGongci(page);
    const n2 = await page.evaluate(() => TASK.events().filter((e: any) => e.type === 'gongci_rectify').length);
    expect(n2).toBe(2);
  });

  test('暂停 N 天：一键暂停阻断攻词、到期顺延不产生复习债；提前恢复回到复习', async ({ page }) => {
    await fresh(page);
    await seed(page, {
      todaySents: [1],
      extra: [
        { type: 'screen_unknown', w: 'accommodation', daysAgo: 1, kind: 'one' },
        { type: 'cloze_correct', w: 'accommodation', daysAgo: 1, offsetMs: -24 * 3600 * 1000 + 1000, kind: 'learn', mode: 'meaning' },
      ],
    });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    await page.locator('[data-gc-pause-open]').click();
    await expect(page.locator('[data-gc-pause-days]')).toHaveText('5');
    await page.locator('[data-gc-pause-delta="1"]').click();
    await expect(page.locator('[data-gc-pause-days]')).toHaveText('6');
    await page.locator('[data-gc-pause-delta="-1"]').click();
    await page.locator('[data-gc-pause-confirm]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'paused');
    await expect(page.locator('[data-gc-card="paused"]')).toContainText('攻词暂停中');
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'paused');
    await page.locator('[data-gc-resume]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    const evs = await page.evaluate(() => TASK.events().map((e: any) => e.type));
    expect(evs.filter((x: string) => x === 'gongci_pause')).toHaveLength(1);
    expect(evs.filter((x: string) => x === 'gongci_resume')).toHaveLength(1);
  });

  test('测一测逐个模式：认识与不认识都闪正确答案，可点击跳过或 1 秒自动继续', async ({ page }) => {
    const [wA, wB] = findNonSpotWords(2);
    const vocab: Record<string, Record<string, string>> = Object.assign({}, BASE_VOCAB, {
      [wA]: { p: 'proʊb', us: 'proʊb', m: 'n. 测试词甲', ex: `We saw ${wA} and ${wB} today.`, exZh: '我们今天看到了测试词甲和测试词乙。' },
      [wB]: { p: 'proʊb', us: 'proʊb', m: 'n. 测试词乙', ex: `We saw ${wA} and ${wB} today.`, exZh: '我们今天看到了测试词甲和测试词乙。' },
    });
    const sections = [{
      title: '校园与文化', zh: '闪现测试',
      paragraphs: [[`We saw [[${wA}:${wA}]] and [[${wB}:${wB}]] today.`]],
      sentZh: [['我们今天看到了测试词甲和测试词乙。']],
    }];
    await fresh(page, { vocab, sections, chapters: [{ title: '校园与文化', words: [wA, wB] }] });
    await seed(page, { todaySents: [0] });
    await openGongci(page);
    const screenCard = page.locator('[data-gc-card="screen"]');
    await expect(screenCard.locator('.gc-word')).toHaveText(wA);
    await page.keyboard.press('ArrowRight');
    const revealKnown = page.locator('[data-gc-card="screen-reveal"]');
    await expect(revealKnown).toHaveAttribute('data-gc-reveal-kind', 'known');
    await expect(revealKnown).toContainText('你点了认识');
    await expect(revealKnown.locator('.gc-word')).toHaveText(wA);
    await expect(page.locator('[data-gc-stat="screen"]')).toContainText('测一测 1/2');
    await expect(page.locator('[data-gc-card="screen"] .gc-word')).toHaveText(wB, { timeout: 3000 });
    await page.keyboard.press('ArrowLeft');
    const revealUnknown = page.locator('[data-gc-card="screen-reveal"]');
    await expect(revealUnknown).toHaveAttribute('data-gc-reveal-kind', 'unknown');
    await expect(revealUnknown).toContainText('你点了不认识');
    await page.keyboard.press('Enter');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await expect(page.locator('[data-gc-card="learn"] .gc-word')).toHaveText(wB);
  });

  test('历史未验证批次：空态入口、每批最多 20、认义题测完更新结果', async ({ page }) => {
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
    const histReveal = page.locator('[data-gc-card="screen-reveal"]');
    await expect(histReveal).toHaveAttribute('data-gc-reveal-kind', 'unknown');
    await expect(histReveal.locator('[data-gc-reveal-def]')).toHaveText('n. 蒸汽');
    await page.keyboard.press('Enter');
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    await page.locator('[data-gc-learn-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    await expect(page.locator('[data-gc-card="cloze"]')).toHaveAttribute('data-gc-answer-mode', 'meaning');
    await answerMeaning(page, 'steam', false);
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    await expect(page.locator('[data-gc-card="empty"]')).toContainText('上一批历史词：测 1 · 认识 0');
    await expect(page.locator('[data-gc-history]')).toHaveCount(0);
  });

  test('薄弱词正文橙色下划线、词弹窗加入攻词、攻词卡看原句跳转高亮', async ({ page }) => {
    await fresh(page);
    await seed(page, { todaySents: [1, 2], extra: [{ type: 'screen_unknown', w: 'reputation', offsetMs: 5000, kind: 'one' }] });
    await page.goto(`${rootUrl}/index.html#/home`);
    await page.reload();
    await page.locator('.art-card .a-open').first().click();
    await expect(page.locator('body')).toHaveClass(/task-mode/);
    const weak = page.locator('#art .w.weak[data-w="reputation"]').first();
    await expect(weak).toBeVisible();
    const bw = await weak.evaluate((el) => getComputedStyle(el).borderBottomColor);
    expect(bw).toBe('rgb(232, 137, 43)');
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
    await seed(page, { todaySents: [1], extra: [{ type: 'screen_unknown', w: 'accommodation', offsetMs: 500 }] });
    await openGongci(page);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('[data-gc-autoread]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.map((x) => x.text)))
      .toEqual(['accommodation', 'Our accommodations near campus is cheap and quiet.']);
    const spoken = await page.evaluate(() => (window as unknown as { __spoken: Array<{ acc?: string }> }).__spoken.map((x) => x.acc));
    expect(spoken).toEqual(['us', 'us']);
    await learn.locator('[data-gc-autoread]').click();
    await expect(learn.locator('[data-gc-autoread]')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('ielts.gc.autoread'))).toBe('0');
    await page.evaluate(() => { (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.length = 0; });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.length)).toBe(0);
    await learn.locator('[data-gc-autoread]').click();
    await expect(learn.locator('[data-gc-autoread]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.map((x) => x.text)))
      .toEqual(['accommodation', 'Our accommodations near campus is cheap and quiet.']);
    await page.evaluate(() => { (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.length = 0; });
    await learn.locator('.gc-word-btn').click();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string }> }).__spoken.map((x) => x.text)))
      .toEqual(['accommodation']);
  });
});

// 3.0 M4：随身听（PRD §7）。服务器归 global-setup.ts 起停（仓库根 8932）：
// 站点在仓库根，和 shell/home/stats/words 一样用 E2E_ROOT_URL，不走 baseURL。
import { test, expect } from '../../fixtures';
import { waitShadowReady } from '../../utils/app-ready';

declare const TASK: {
  hasPlan: boolean;
  resetV2(): void;
  initPlan(minutes: number): void;
  readDone(i: number): void;
  state(): { daily: Record<string, unknown>; words: Record<string, unknown>; sents: Record<number, { lastReadAt: number }> };
  listenState(): { a: number; idx: number; total: number; playing: boolean; loop: number; rate: number; expanded: boolean; text: string };
  listenArticle: number | null;
  listenStat(): { totalSents: number; totalMs: number; byArticle: Record<string, number>; last: Record<string, number> };
  listenLast(a: number): number;
  listenOpen(a: number): void;
  listenSetSrc(src: 'all' | 'today'): string;
  listenToggle(): void;
  setManualStart(gi: number): boolean;
  openArticle(a: number): void;
  listenExpand(): void;
  listenCollapse(): void;
  listenSeek(local: number): void;
  listenStep(d: number): void;
  listenSetTickForTest(ts: number): void;
  repsOf(a: number): number;
  article: number | null;
};
declare const ShadowPlan: { articleScope(sections: unknown, a: number): Set<number>; newWord(): Record<string, unknown>; dayKey(ts: number, b: number): string; DAY_MS: number };
declare const SECTIONS: Array<{ title: string; subheads: string[] }>;
declare const APP3: { route(): void; articleStat(a: number): { progress: number; lastAt: number; ever: number; total: number }; renderListen?: unknown };
declare const dataReady: boolean;
/* 快速跳转（任务模式与随身听共用同一弹窗）：这三个是 index.html 的全局函数 */
declare const toggleJumpPop: (force?: boolean) => void;
declare const jumpGo: () => void;
declare const syncJumpHint: () => void;

const rootUrl = process.env.E2E_ROOT_URL || '';

/* 两篇小课文：篇 0 = 4 句，篇 1 = 2 句；句号全局连续（0–3 / 4–5）。 */
const TWO: Record<string, string> = (() => {
  const mk = (title: string, lines: string[]) => ({
    title, zh: title, subheads: ['第一卷'],
    paragraphs: [lines],
    sentZh: [lines.map((_, i) => `第 ${i + 1} 句译文。`)],
    paraZh: [''],
  });
  const sections = [
    mk('地球与生命', ['The [[atmosphere:atmosphere]] protects life.', 'We need [[oxygen:oxygen]] to live.',
      'The [[atmosphere:atmosphere]] keeps us warm.', 'Plants give us [[oxygen:oxygen]].']),
    mk('校园与文化', ['A [[library:library]] is quiet.', 'The [[library:library]] opens late.']),
  ];
  const vocab = { atmosphere: { m: 'n. 大气' }, oxygen: { m: 'n. 氧气' }, library: { m: 'n. 图书馆' } };
  return { 'sections.json': JSON.stringify(sections), 'vocab.json': JSON.stringify(vocab), 'chapters.json': '[]' };
})();

async function stubData(page: import('@playwright/test').Page, payloads: Record<string, string>) {
  for (const [name, body] of Object.entries(payloads)) {
    await page.route(`**/data/${name}*`, (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body }));
  }
}

/* 把朗读引擎换成录音笔：__cbs 记交给引擎的回调，__finish() 手动兑现「这句播完了」。
   headless 里 speechSynthesis 不发声（和 task.spec.ts 同一套 stub）。 */
async function installSpeakStub(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const w = window as unknown as { speak: (t: string, cb?: () => void) => void; __cbs: (() => void)[] };
    w.__cbs = [];
    w.speak = function (t: string, cb?: () => void) { if (cb) w.__cbs.push(cb); };
  });
}
const finishSpeak = (page: import('@playwright/test').Page) =>
  page.evaluate(() => { const w = window as unknown as { __cbs: (() => void)[] }; const cb = w.__cbs.shift(); if (cb) cb(); });

async function gotoListen(page: import('@playwright/test').Page) {
  await page.goto(`${rootUrl}/index.html#/listen`);
  await waitShadowReady(page);
  await page.waitForFunction(() => {
    const w = window as unknown as { APP3?: { renderListen?: unknown } };
    const v = document.getElementById('appView');
    return !!(w.APP3 && typeof w.APP3.renderListen === 'function' && v && v.querySelector('.listen-page'));
  }, undefined, { timeout: 20000 });
}

test.describe('3.0 随身听（M4，PRD §7）', () => {
  test('播放卡片默认态：篇名/卷名/位置 + ◄ ▶⏸ ► + 位置条；且能起播', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);

    // 默认篇 = 最近在学的那篇（无历史 → 第 1 篇）
    await expect(page.locator('.listen-page > h1')).toHaveText('随身听');
    await expect(page.locator('.ls-art')).toContainText('地球与生命');
    await expect(page.locator('.ls-vol')).toContainText('第 1 卷');
    await expect(page.locator('.ls-info')).toContainText('第 1 / 4 句');
    await expect(page.locator('.ls-info')).toContainText('还剩 3 句');
    for (const sel of ['.ls-prev', '.ls-play', '.ls-next', '.ls-expand']) {
      await expect(page.locator(sel)).toBeVisible();
    }
    await expect(page.locator('.ls-seek')).toHaveAttribute('max', '4');

    // 起播：点 ▶ → playing 变 true（同一套播放链）
    await installSpeakStub(page);
    await page.locator('.ls-play').click();
    await expect.poll(() => page.evaluate(() => TASK.listenState().playing)).toBe(true);
    await expect(page.locator('.ls-play')).toHaveAttribute('aria-label', '暂停');
  });

  test('点卡片展开全屏阅读：正文 + 播放条现身；关闭收回卡片（不是回首页）', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await installSpeakStub(page);

    await page.locator('.ls-cover').click();
    await expect(page.locator('body')).toHaveClass(/listen-mode/);
    await expect(page.locator('#art')).toBeVisible();
    await expect(page.locator('#art .sent').first()).toBeVisible();
    await expect(page.locator('#audiobar')).toBeVisible();
    // 展开只是换形态，不动播放链（2026-10-04 用户口径）：未播放就不自动起播，正文无高亮
    await expect.poll(() => page.evaluate(() => TASK.listenState().playing)).toBe(false);
    await expect(page.locator('#art .sent.playing')).toHaveCount(0);

    // 关闭 → 收回卡片，仍在 #/listen
    await page.locator('#lsClose').click();
    await expect(page.locator('body')).not.toHaveClass(/listen-mode/);
    await expect(page).toHaveURL(/#\/listen/);
    await expect(page.locator('.ls-card')).toBeVisible();
  });

  test('连续播放会推进：兑现一句 → 自动进下一句（不用手点）', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await installSpeakStub(page);
    await page.locator('.ls-play').click();
    await expect.poll(() => page.evaluate(() => TASK.listenState().idx)).toBe(0);
    await finishSpeak(page);
    await expect.poll(() => page.evaluate(() => TASK.listenState().idx), '连播要自动推进').toBe(1);
    await expect(page.locator('.ls-info')).toContainText('第 2 / 4 句');
  });

  /* 2026-12-08 用户：「退出后重新进入随身听，学习记录丢了，从这一章第一句开始」。
     位置存 prefs.listenPos[篇]（全局句号，点句/每句播完都写），重开 app 要回到那一句；
     篇也要回到上次那篇（listenPosAt 参与默认篇选择）。 */
  test('重开 app：随身听回到上次那篇、那一句（不是本章第一句）', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    // 切到第 2 篇并落到第 2 句（点句即记位置）
    await page.evaluate(() => { TASK.listenStep(1); });
    await page.evaluate(() => { TASK.listenSeek(1); });
    await expect.poll(() => page.evaluate(() => TASK.listenState().idx)).toBe(1);
    expect(await page.evaluate(() => TASK.listenState().a)).toBe(1);
    // 重开（等价于退出 Safari 应用再进）
    await page.reload();
    await waitShadowReady(page);
    await page.waitForFunction(() => {
      const v = document.getElementById('appView');
      return !!(v && v.querySelector('.listen-page'));
    }, undefined, { timeout: 20000 });
    await expect.poll(() => page.evaluate(() => TASK.listenState().a), { timeout: 5000 }).toBe(1);
    await expect.poll(() => page.evaluate(() => TASK.listenState().idx), { timeout: 5000 }).toBe(1);
  });

  test('篇末自动切下一篇（六篇循环）', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await installSpeakStub(page);
    // 直接跳到本片末句（第 4 句）再放完 → 应自动切到第 2 篇
    await page.evaluate(() => TASK.listenSeek(3));
    await expect.poll(() => page.evaluate(() => TASK.listenState().idx)).toBe(3);
    await finishSpeak(page);
    await expect.poll(() => page.evaluate(() => TASK.listenState().a), '篇末要切下一篇').toBe(1);
    await expect.poll(() => page.evaluate(() => TASK.listenState().idx)).toBe(0);
    await expect(page.locator('.ls-art')).toContainText('校园与文化');
  });

  /* 2026-12-04 用户改口径：「随身听播放的也算到任务量里」——
     旧 §7.6「收听只记收听账、绝不碰精读」作废（那套是为了防口袋连播把 everRead 刷穿，
     现在用户明确要听=读）。新锁两件事：
     ① 听一句 = 精读一句：reps / everRead / 日账 sentDone 一起涨（任务量的分子就在这份账上）；
     ② 一句一天只计一次：同一句再听一遍不许再涨（循环 N 遍、A-B 回绕共用这条闸）。
     夹具仍让「听的那几句」是还没精读过的句子 —— 涨只能来自收听这条新链路。 */
  test('随身听计入任务量：听一句算读过一句，同一句当天只计一次', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await page.evaluate(() => { TASK.resetV2(); TASK.initPlan(15); });
    await page.evaluate(() => TASK.listenOpen(0));
    const snap = () => page.evaluate(() => ({
      reps: TASK.repsOf(0), prog: APP3.articleStat(0).progress, ever: APP3.articleStat(0).ever,
      sentDone: (TASK.state().daily as Record<string, { sentDone?: number }>)[ShadowPlan.dayKey(Date.now(), 4)]?.sentDone || 0,
      listen: TASK.listenStat().totalSents,
      listenMs: TASK.listenStat().totalMs,
      last: TASK.listenStat().last[0] || 0,
    }));
    const before = await snap();
    expect(before.ever, '基线：这一篇还没精读过').toBe(0);
    expect(before.listen).toBe(0);

    // 听 3 句（stub 兑现完播）
    await installSpeakStub(page);
    await page.locator('.ls-play').click();
    for (let k = 0; k < 3; k++) {
      await page.evaluate(() => TASK.listenSetTickForTest(Date.now() - 90000));  // 每句前拨慢 90s → 3 句 ≈ 4.5 分钟
      await finishSpeak(page);
    }
    const after = await snap();
    // 精读账：跟着涨（这就是「算到任务量里」）
    expect(after.reps, '听一句要记一次精读次数').toBeGreaterThan(before.reps);
    expect(after.ever, '通读句数要涨：听了就算读过这句').toBeGreaterThan(before.ever);
    expect(after.sentDone, '日账 sentDone（任务量分子）要涨').toBeGreaterThan(before.sentDone);
    // 收听账：也照涨（两本账并存，谁也不替代谁）
    expect(after.listen, '收听句数要动').toBeGreaterThanOrEqual(3);
    expect(after.listenMs, '收听时长要动').toBeGreaterThan(0);
    expect(after.last, '最近收听要更新').toBeGreaterThan(0);

    // 同一句再听一遍（第 1 句）→ 精读账不再涨，收听账照涨
    await page.evaluate(() => TASK.listenSeek(0));
    // 回听要等这一句真被重新发起（seek → playFrom 是手势链，录音笔里才有新回调可兑现）
    await expect.poll(() => page.evaluate(() => ((window as unknown as { __cbs: unknown[] }).__cbs || []).length), { timeout: 5000 }).toBeGreaterThan(0);
    await finishSpeak(page);
    const again = await snap();
    expect(again.reps, '同一句当天听第二遍不再 +reps').toBe(after.reps);
    expect(again.sentDone, '同一句当天听第二遍不再涨任务量').toBe(after.sentDone);
    /* 收听账在这条里只锁「不被误清零」（回听照实 +1 需要真播放链的 onend；录音笔下 seek 会 bump
       speakToken，预取回调按代际丢弃，这里兑现到的未必是这一句 —— 收听账的累加由
       「学习数据页随身听块」与 listen-ux 那几条专门锁）。 */
    expect(again.listen, '收听账不许被回听抹掉').toBeGreaterThanOrEqual(after.listen);
  });

  test('学习数据页随身听块读到的是真收听数据（不是占位）', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await page.evaluate(() => { TASK.resetV2(); TASK.initPlan(15); });
    await installSpeakStub(page);
    await page.locator('.ls-play').click();
    await page.evaluate(() => TASK.listenSetTickForTest(Date.now() - 60000));
    await finishSpeak(page);
    const want = await page.evaluate(() => Math.round(TASK.listenStat().totalMs / 60000));
    await page.goto(`${rootUrl}/index.html#/stats`);
    await waitShadowReady(page);
    await page.waitForFunction(() => {
      const v = document.getElementById('appView');
      return !!(v && v.querySelector('.st-block[data-block="listen"]'));
    });
    await expect(page.locator('.st-empty[data-empty="listen"]'), '空态占位必须已被真数据取代').toHaveCount(0);
    await expect(page.locator('.st-block[data-block="listen"] .st-num[data-k="listen-min"] b')).toHaveText(String(want));
    await expect(page.locator('.st-block[data-block="listen"] .st-num[data-k="listen-sents"] b')).not.toHaveText('0');
  });

  test('§7.5 首页联动：默认播「最近在学的那篇」；听过之后首页卡片「最近学习」跟着更新', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await page.evaluate(() => { TASK.resetV2(); TASK.initPlan(15); });
    await installSpeakStub(page);
    // 只听第 1 篇（第 0 篇完全没动）→ 第 1 篇成为「最近在学的那篇」
    await page.evaluate(() => TASK.listenOpen(1));
    await page.locator('.ls-play').click();
    await finishSpeak(page);

    // 首页：第 1 篇卡片「最近学习」应显示「今天」（读数 = max(精读 lastReadAt, 收听 last)）
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitShadowReady(page);
    await expect(page.locator('.art-card[data-a="1"]')).toContainText('今天');
    await expect(page.locator('.art-card[data-a="0"]')).toContainText('还没学过');

    // 回随身听（刷新 → 默认篇按「最近在学」现算，不是沿用上一趟的 _listenArticle）
    await page.goto(`${rootUrl}/index.html#/listen`);
    await waitShadowReady(page);
    await page.reload();
    await waitShadowReady(page);
    await page.waitForFunction(() => !!document.querySelector('.ls-art'));
    await expect(page.locator('.ls-art')).toContainText('校园与文化');
  });

  test('深色模式：随身听卡片不是白底、文字可读（PRD §10.1）', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    const light = await page.locator('.ls-card').evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.evaluate(() => document.body.classList.add('dark'));
    const dark = await page.locator('.ls-card').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(dark).not.toBe(light);
    expect(dark).not.toBe('rgb(255, 255, 255)');
    const color = await page.locator('.ls-now').evaluate((el) => getComputedStyle(el).color);
    expect(color).not.toBe('rgb(0, 0, 0)');
    // 页面底：写死的暖白 #faf8f4 在深色下必须换成 token（否则整屏还是亮的）
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg, '深色下随身听页底不能还是写死的 #faf8f4').not.toBe('rgb(250, 248, 244)');
    expect(bodyBg, '深色下页底不能是透明（token 没落到）').not.toBe('rgba(0, 0, 0, 0)');
  });

  test('无障碍：h1 唯一、控件可聚焦、位置条可键盘、触摸目标 ≥44px', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    await expect(page.locator('.listen-page > h1')).toHaveCount(1);
    const seek = page.locator('.ls-seek');
    expect(await seek.evaluate((el) => el.tagName)).toBe('INPUT');
    await seek.focus();
    expect(await page.evaluate(() => document.activeElement === document.querySelector('.ls-seek'))).toBe(true);
    for (const sel of ['.ls-prev', '.ls-play', '.ls-stop', '.ls-next', '.ls-expand']) {
      const h = await page.locator(sel).evaluate((el) => el.getBoundingClientRect().height);
      expect(h, `${sel} 触摸目标 ≥44px`).toBeGreaterThanOrEqual(44);
    }
    for (const sel of ['.ls-play', '.ls-stop', '.ls-next', '.ls-prev', '.ls-expand']) {
      await expect(page.locator(sel)).toHaveAttribute('aria-label', /./);
    }
  });

  /* refine2 ④（2026-09-25 用户）：原来整条 --grad 实心绿大按钮太抢，改成 2.0 次级/文字按钮那套
     弱化形态（不是主按钮实心）；唯一登记过的主按钮配色 #2bd4a4 + 白字不许动，这颗正是远离它。
     行为不回退：点它仍进入展开全屏阅读（body.listen-mode）。 */
  /* 2026-09-26 用户改样式：弱化文字按钮 → 薄荷软胶囊（icon + 展开全文阅读）——
     仍不是主按钮实心（#2bd4a4+白字不许动），但要有清楚的「打开全文」的形。 */
  test('「展开全文阅读」= 薄荷软胶囊（非主按钮实心），仍能展开', async ({ page }) => {
    await stubData(page, TWO);
    await gotoListen(page);
    const btn = page.locator('.ls-expand');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveText(/展开全文阅读/);
    expect(await btn.locator('i').count(), '带一枚展开图标').toBeGreaterThan(0);

    const form = await btn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, img: cs.backgroundImage,
               border: cs.borderTopWidth, weight: Number(cs.fontWeight) || 0 };
    });
    expect(form.img, '不是 --grad 渐变实心主按钮（background-image 应为 none）').toBe('none');
    expect(form.bg, '软胶囊有底色（不再是透明弱化）').not.toMatch(/^rgba?\(0, 0, 0, 0\)$|transparent/);
    expect(form.border, '有描边（accent-line）').toBe('1px');
    expect(form.weight, '字重 600（可读但不是主按钮）').toBe(600);

    // 仍可点、仍能展开（行为锁）
    await btn.click();
    await expect(page.locator('body')).toHaveClass(/listen-mode/);
  });
});

/* ============ 2026-10-12 随身听二连（bug 修 + 新功能） ============ */

/** 随身听「仅今日任务」从起点播（2026-10-12 用户 bug：设了起点=第三章第一句，
    随身听却从第一章第一句播）。根因：currentArticle 被 listenOpen(0) 钉成 0 时，
    todayPlan 的按篇分支见「起点不在本篇」退化成「整篇从头重刷」→ 队列从篇 1 句 1 起。
    修复：刷句模式（起点在账）直接取起点窗口（manualRange），与 currentArticle 无关。
    反向验证：把 listenTodayBuild 的起点分支临时去掉 → 该锁红（会从篇 0 播）。 */
test('今日任务不跟当前篇跑：起点在篇 2 就从篇 2 播（currentArticle 钉在篇 1 也不许回头）', async ({ page }) => {
  await stubData(page, TWO);
  await page.goto(`${rootUrl}/index.html#/home`);
  await waitShadowReady(page);
  await page.evaluate(() => {
    TASK.resetV2(); TASK.initPlan(15);
    TASK.setManualStart(4);   // TWO：第二篇（校园与文化）首句 = 全局句号 4
    TASK.openArticle(0);      // 把 currentArticle 钉在篇 0 —— bug 触发条件（真实路径里由 listenOpen(0) 造成）
  });
  await gotoListen(page);
  await installSpeakStub(page);
  await page.evaluate(() => { TASK.listenSetSrc('today'); TASK.listenOpen(0); });   // listenOpen(0) 复刻真实钉法
  await page.evaluate(() => TASK.listenToggle());
  await expect.poll(() => page.evaluate(() => (TASK.listenState() as { a: number }).a),
    { message: '起播句应在起点所在篇（篇 1/第二篇），不许回篇 0 从头播' }).toBe(1);
  const st = await page.evaluate(() => TASK.listenState() as unknown as { idx: number; src: string });
  expect(st.idx, '从起点句（该篇第 1 句）开始').toBe(0);
  expect(st.src).toBe('today');
});

/** 一级页快速跳转（2026-10-12 用户：「随身听一级页面要支持快速跳转到某章某句，
    与任务模式交互一致」）：复用同一个 jumpPop 弹窗，落点走 TASK.listenJumpTo
    （跨篇 + 起播；范围分发见下一条例子 —— 这条从「全部文章」出发，跳完仍是 all）。 */
test('一级页快速跳转：跳篇 2 句 1 起播、范围切回「全部文章」', async ({ page }) => {
  await stubData(page, TWO);
  await gotoListen(page);
  await installSpeakStub(page);
  await page.locator('.ls-jump').click();
  await expect(page.locator('#jumpPop')).toBeVisible();
  await page.evaluate(() => {
    (document.getElementById('jumpCh') as unknown as { value: string }).value = '1';
    syncJumpHint();
    (document.getElementById('jumpN') as unknown as { value: string }).value = '1';
    jumpGo();
  });
  await expect(page.locator('#jumpPop')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (TASK.listenState() as { a: number }).a)).toBe(1);
  const st = await page.evaluate(() => TASK.listenState() as unknown as { idx: number; src: string; playing: boolean });
  expect(st.idx).toBe(0);
  expect(st.playing, '跳转即起播').toBe(true);
  expect(st.src, '跳转后范围切回「全部文章」').toBe('all');
});

/** 信息行 = 第二个跳转入口 + 范围感知落点（2026-10-12 用户第二轮：「这一块也要加快速跳转，
    要注意选的是全部/今日任务时这里的交互」）。三层锁：
    ① 点信息行开同一个 jumpPop；弹窗开着时再点入口不许「关了又开」闪（点外关闭白名单）；
    ② 今日任务中跳**队列内**的句子 → 保持 today，队列游标定位到目标句；
    ③ 今日任务中跳**队列外**的句子 → 自动切回「全部文章」（HUD/范围按钮跟着走）。
    反向验证：把 listenJumpTo 的队列内分支去掉（退回「一律切 all」）→ ② 必须红。 */
test('信息行跳转：范围感知 —— 今日任务内跳队列保持队列、跳队列外切「全部文章」', async ({ page }) => {
  await stubData(page, TWO);
  await gotoListen(page);
  await installSpeakStub(page);

  // ① 信息行可点 → 同一个 jumpPop；重复点击保持开着（白名单不许闪烁）
  await page.locator('.ls-info').click();
  await expect(page.locator('#jumpPop')).toBeVisible();
  await page.locator('.ls-info').click();
  await expect(page.locator('#jumpPop'), '再点入口应保持开着（不走点外关闭）').toBeVisible();
  await page.evaluate(() => toggleJumpPop(false));
  await expect(page.locator('#jumpPop')).toBeHidden();

  // ② 今日任务：起点=篇 1 首句（全局句号 4）→ TWO 只到句 5，队列 = [4, 5]
  await page.evaluate(() => { TASK.resetV2(); TASK.initPlan(15); TASK.setManualStart(4); });
  await page.evaluate(() => TASK.listenSetSrc('today'));
  await expect.poll(() => page.evaluate(() => (TASK.listenState() as { src: string }).src)).toBe('today');
  await page.locator('.ls-info').click();
  await expect(page.locator('#jumpHint'), '今日任务中弹窗要有落点说明').toContainText('自动切到「全部文章」');
  await page.evaluate(() => {
    (document.getElementById('jumpCh') as unknown as { value: string }).value = '1';
    syncJumpHint();
    (document.getElementById('jumpN') as unknown as { value: string }).value = '2';
    jumpGo();
  });
  await expect.poll(() => page.evaluate(() => (TASK.listenState() as { a: number }).a)).toBe(1);
  let st = await page.evaluate(() => TASK.listenState() as unknown as { idx: number; src: string; todayPos: number; playing: boolean });
  expect(st.idx).toBe(1);
  expect(st.src, '队列内跳转保持「今日任务」').toBe('today');
  expect(st.todayPos, '队列游标定位到目标句').toBe(1);
  expect(st.playing).toBe(true);

  // ③ 队列外：跳篇 0 句 1（全局句号 0，不在 [4,5]）→ 自动切「全部文章」
  await page.locator('.ls-info').click();
  await expect(page.locator('#jumpHint')).toContainText('自动切到「全部文章」');
  await page.evaluate(() => {
    (document.getElementById('jumpCh') as unknown as { value: string }).value = '0';
    syncJumpHint();
    (document.getElementById('jumpN') as unknown as { value: string }).value = '1';
    jumpGo();
  });
  await expect.poll(() => page.evaluate(() => (TASK.listenState() as { src: string }).src)).toBe('all');
  st = await page.evaluate(() => TASK.listenState() as unknown as { a: number; idx: number });
  expect(st.a).toBe(0);
  expect(st.idx).toBe(0);
});

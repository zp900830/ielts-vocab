// 3.0 故事脉络二级页（2026-12-17 新版六篇 · 数据驱动）
// 锁四件事：入口位置与路由、冷启动直链不依赖登录、页面内容与 data/story-guide.json 同源对账、
// 两条出口（返回首页 / 去读这一篇）与移动端排版。
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../fixtures';

declare const TASK: {
  active: boolean;
  resetV2(): void;
  initPlan(minutes: number): void;
  state(): Record<string, unknown> | null;
};

const rootUrl = process.env.E2E_ROOT_URL || '';

const NEW_TITLES = ['校园与文化', '衣食住行', '地球与生命', '历史与发明', '身体与时间', '社会与规则'];
const SIX: Record<string, string> = (() => {
  const mk = (title: string) => ({
    title, zh: title, subheads: ['场景1 测试'],
    paragraphs: [['Sentence about [[word:word]].']],
    sentZh: [['第 1 句。']],
    paraZh: [''],
  });
  return {
    'sections.json': JSON.stringify(NEW_TITLES.map(mk)),
    'vocab.json': JSON.stringify({ word: { m: 'word' } }),
    'chapters.json': JSON.stringify(NEW_TITLES.map((title) => ({ title, words: ['word'] }))),
    'word-tiers.json': JSON.stringify({ word: 'rec' }),
  };
})();
const EMPTY: Record<string, string> = { 'sections.json': '[]', 'vocab.json': '{}', 'chapters.json': '[]', 'word-tiers.json': '{}' };

async function stubData(page: import('@playwright/test').Page, payloads: Record<string, string>) {
  for (const [name, body] of Object.entries(payloads)) {
    await page.route(`**/data/${name}*`, (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body }));
  }
}
const waitTask = (page: import('@playwright/test').Page) =>
  page.waitForFunction(() => { try { return typeof TASK !== 'undefined' && !!TASK.state; } catch (e) { return false; } });
const isMobileVp = (page: import('@playwright/test').Page) =>
  page.evaluate(() => window.matchMedia('(max-width: 700px)').matches);
const openMe = async (page: import('@playwright/test').Page) => {
  const mobile = await isMobileVp(page);
  const host = page.locator(mobile ? '#appView .me-page' : '#mePop');
  const modal = page.locator('#loginModal');
  await page.locator('#meCard').click();
  if (await modal.isVisible()) await modal.locator('[data-login-settings]').click();
  if (!mobile && !(await host.isVisible())) await page.locator('#meCard').click();
  await expect(host).toBeVisible();
  return host;
};

type Guide = {
  lead: string; setting?: string;
  characters: { name: string; role?: string; desc?: string }[];
  subplots: { name: string; desc: string }[];
  chapters: { title: string; summary: string; sentenceCount: number; targetCount: number; wordCount: number;
    scenes: { n: number; title: string; heading: string; sentCount: number }[] }[];
};
const GUIDE: Guide = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), '..', 'data', 'story-guide.json'), 'utf8')) as Guide;
const TOTAL_SENTS = GUIDE.chapters.reduce((a, c) => a + c.sentenceCount, 0);
const OLD_WORDS = ['利奥', '小波', '小梅', '林老师', '老林', '梅姨', '王叔', '安娜', '山姆',
  '同名族', '六站路线', '1833 句', '老屋餐厅', '旧物改造店', '跨国列车', '备考的一天', '情感基调'];

test.describe('3.0 故事脉络（#/story）· 新版六篇', () => {
  test('入口：PC 浮窗最后一行是「故事脉络」，点了先收浮窗再切到 #/story', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubData(page, SIX);
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitTask(page);
    const pop = await openMe(page);
    const last = pop.locator('.mp-row').last();
    await expect(last.locator('.mp-label'), '最后一行是「故事脉络」').toHaveText('故事脉络');
    await expect(last.locator('[data-me-story]')).toBeVisible();
    expect(await pop.locator('a[href]').count(), '仍然没有外链入口').toBe(0);
    await last.locator('[data-me-story]').click();
    expect(await page.evaluate(() => location.hash), '点了就切路由').toBe('#/story');
    await expect(page.locator('#mePop'), 'PC 浮窗先收掉，不压在页面上').toBeHidden();
    await expect(page.locator('#appView .story-page')).toBeVisible();
  });

  test('手机端：这一行在「我的」页面里，点了切路由（浮窗仍是空壳）', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await stubData(page, SIX);
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitTask(page);
    const me = await openMe(page);
    await expect(me.locator('.mp-row .mp-label').last()).toHaveText('故事脉络');
    await me.locator('[data-me-story]').click();
    expect(await page.evaluate(() => location.hash)).toBe('#/story');
    await expect(page.locator('#appView .story-page')).toBeVisible();
    expect(await page.locator('#mePop').evaluate((el) => el.innerHTML.trim()),
      '浮窗在手机端保持空壳').toBe('');
  });

  test('冷启动直链：数据接口全空 + 未登录，整页照样画全（不挂 loading、不弹登录）', async ({ page }) => {
    await stubData(page, EMPTY);
    await page.goto(`${rootUrl}/index.html#/story`);
    const pg = page.locator('#appView .story-page');
    await expect(pg, '直链直接画，不等 dataReady').toBeVisible();
    await expect(pg.locator('.pg-title')).toHaveText('故事脉络');
    await expect(pg.locator('.sy-stop')).toHaveCount(6);
    await expect(pg.locator('.sy-person')).toHaveCount(GUIDE.characters.length);
    await expect(pg.locator('.sy-subplot')).toHaveCount(GUIDE.subplots.length);
    await expect(pg.locator('.sy-usage')).toHaveCount(1);
    await expect(pg.locator('.sy-sub')).toContainText(GUIDE.lead);
    await expect(page.locator('#loginModal'), '故事页不该把登录弹窗叫出来').toBeHidden();
  });

  test('内容对账：人物 / 三副线 / 六篇梗概与场景结构与 data/story-guide.json 一致，无旧故事残留', async ({ page }) => {
    await stubData(page, EMPTY);
    await page.goto(`${rootUrl}/index.html#/story`);
    const pg = page.locator('#appView .story-page');
    await expect(pg.locator('.sy-stop')).toHaveCount(6);

    // ① 篇名与顺序
    await expect(pg.locator('.sy-name')).toHaveText(GUIDE.chapters.map((c) => c.title));
    expect(GUIDE.chapters.map((c) => c.title)).toEqual(NEW_TITLES);
    // ② 每篇句数/标注/词数
    const metas = await pg.locator('.sy-stop .sy-meta').evaluateAll((els) =>
      els.map((el) => el.textContent || ''));
    GUIDE.chapters.forEach((c, i) => {
      expect(metas[i]).toContain(`${c.sentenceCount} 句`);
      expect(metas[i]).toContain(`${c.targetCount} 标注`);
      expect(metas[i]).toContain(`${c.wordCount} 词`);
    });
    // ③ 一句话梗概
    const arcs = await pg.locator('.sy-stop .sy-arc').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()));
    expect(arcs).toEqual(GUIDE.chapters.map((c) => c.summary));
    // ④ 场景标题逐条与新版文件一致
    const sceneTexts = await pg.locator('.sy-stop .sy-volname').evaluateAll((els) =>
      els.map((el) => (el.textContent || '').trim()));
    const EXPECT_SCENES = GUIDE.chapters.flatMap((c) => c.scenes.map((s) => `${s.heading}${s.sentCount} 句`));
    expect(sceneTexts).toEqual(EXPECT_SCENES);
    // ⑤ 人物与副线
    await expect(pg.locator('.sy-person-name')).toHaveText(GUIDE.characters.map((c) => c.name));
    const pageText = await pg.evaluate((el) => el.textContent || '');
    expect(pageText).toContain('陈屿');
    expect(pageText).toContain('32');
    expect(pageText).toContain('Portside');
    GUIDE.subplots.forEach((sp) => expect(pageText).toContain(sp.name));
    // ⑥ 总数与数据一致
    expect(pageText).toContain(`${TOTAL_SENTS} 句`);
    // ⑦ 旧故事残留清零
    for (const w of OLD_WORDS) expect(pageText, `旧故事残留：${w}`).not.toContain(w);
  });

  test('两条出口：返回首页回 #/home；二级页本身不点亮任何导航项', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubData(page, SIX);
    await page.goto(`${rootUrl}/index.html#/story`);
    await waitTask(page);
    const pg = page.locator('#appView .story-page');
    await expect(pg.locator('.sy-stop')).toHaveCount(6);
    await expect(page.locator('.sidenav .nav-item.on'), '二级页不该把任何一项导航点亮').toHaveCount(0);
    await pg.locator('.sy-back').click();
    expect(await page.evaluate(() => location.hash)).toBe('#/home');
    await expect(page.locator('#appView .art-card'), '真的落在首页上了').toHaveCount(6);
    await expect(page.locator('.sidenav .nav-item.on'), '回到首页后导航态要跟着回来').toHaveCount(1);
    await expect(page.locator('.sidenav .nav-item.on')).toHaveAttribute('data-route', 'home');
  });

  test('去读这一篇：走 openArticle，进第 0 站（校园与文化）的任务模式', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubData(page, SIX);
    await page.goto(`${rootUrl}/index.html#/story`);
    await waitTask(page);
    await page.evaluate(() => { TASK.resetV2(); TASK.initPlan(15); });
    await page.locator('#appView .story-page .sy-read').first().click();
    await expect(page.locator('body'), '进任务模式').toHaveClass(/task-mode/);
    await expect(page.locator('#taskBar')).toBeVisible();
    expect(await page.evaluate(() => TASK.active), '任务真的活了').toBe(true);
    await expect(page.locator('#ttTitle .tt-zh'), '进的是第 0 站那一篇').toHaveText('校园与文化');
  });

  test('图标字形真的渲得出（返回 + 6 篇图标 = 7 颗 ri-*）', async ({ page }) => {
    await stubData(page, EMPTY);
    await page.goto(`${rootUrl}/index.html#/story`);
    await expect(page.locator('#appView .story-page .sy-stop')).toHaveCount(6);
    const icons = page.locator('#appView .story-page i[class*="ri-"]');
    await expect(icons).toHaveCount(7);
    await page.waitForFunction(() => {
      const els = document.querySelectorAll('#appView .story-page i[class*="ri-"]');
      if (els.length !== 7) return false;
      return Array.from(els).every((el) => {
        const c = getComputedStyle(el, '::before').content;
        return !!c && c !== 'none' && c !== 'normal';
      });
    }, null, { timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.fonts.check('16px remixicon')), 'remixicon 未加载').toBe(true);
  });

  test('深色：卡片不是白底、标题字不是黑', async ({ page }) => {
    await stubData(page, EMPTY);
    await page.goto(`${rootUrl}/index.html#/story`);
    const card = page.locator('#appView .sy-card').first();
    await expect(card).toBeVisible();
    const read = async () => card.evaluate((el) => ({
      bg: getComputedStyle(el).backgroundColor,
      name: getComputedStyle(el.querySelector('.sy-name') as HTMLElement).color,
    }));
    const light = await read();
    await page.evaluate(() => document.body.classList.add('dark'));
    const dark = await read();
    expect(dark.bg, '深色下卡片必须换底').not.toBe(light.bg);
    expect(dark.bg).not.toBe('rgb(255, 255, 255)');
    expect(dark.name, '深色下篇名必须换字色').not.toBe(light.name);
    expect(dark.name).not.toBe('rgb(0, 0, 0)');
  });

  test('触摸目标：返回键与每站「去读这一篇」≥44px；手机档不横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await stubData(page, EMPTY);
    await page.goto(`${rootUrl}/index.html#/story`);
    const pg = page.locator('#appView .story-page');
    await expect(pg.locator('.sy-stop')).toHaveCount(6);
    for (const sel of ['.sy-back', '.sy-read']) {
      const t = pg.locator(sel).first();
      await expect(t).toBeVisible();
      const h = await t.evaluate((el) => el.getBoundingClientRect().height);
      expect(h, `${sel} 触摸目标`).toBeGreaterThanOrEqual(44);
    }
    const wide = await pg.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide, '故事页不该横向溢出').toBeLessThanOrEqual(0);
  });
});

// 2026-12-18 P0 找词回路：
//   ① 阅读页词库「全部词库」搜跨章词 → 切章、滚到原句、高亮约 2 秒、顶部条提示 + 返回恢复位置/面板/搜索词；
//   ② 单词本中英文搜索（马车 / wag）→ 出 wagon/carriage；
//   ③ 单词本详情「去原文定位」→ 进正文定位，返回恢复单词本滚动位置与展开行。
import { test, expect } from '../../fixtures';
import { waitShadowReady } from '../../utils/app-ready';

declare const TASK: {
  resetV2(): void;
  initPlan(minutes: number): void;
};
declare const onChapterChange: (val: string | number, fromTask?: boolean) => void;

const rootUrl = process.env.E2E_ROOT_URL || '';

const P0 = (() => {
  const mk = (title: string, lines: string[], words: string[]) => ({
    title, zh: title, subheads: ['第一卷'],
    paragraphs: [lines],
    sentZh: [lines.map((_, i) => `第 ${i + 1} 句译文。`)],
    paraZh: [''],
    words,
  });
  const sections = [
    mk('地球与生命', [
      'The [[atmosphere:atmosphere]] protects life.',
      'We need [[oxygen:oxygen]] to live.',
    ], ['atmosphere', 'oxygen']),
    mk('校园与文化', [
      'A [[wagon:wagon]] carries hay to the market.',
      'The old [[carriage:carriage]] waits by the gate.',
    ], ['wagon', 'carriage']),
  ];
  const vocab = {
    atmosphere: { p: 'ˈætməsfɪər', m: 'n. 大气；气氛' },
    oxygen: { p: 'ˈɒksɪdʒən', m: 'n. 氧气' },
    wagon: { p: 'ˈwæɡən', m: 'n. 四轮马车；运货马车' },
    carriage: { p: 'ˈkærɪdʒ', m: 'n. 四轮马车；马车' },
  };
  const chapters = [
    { title: '地球与生命', words: ['atmosphere', 'oxygen'] },
    { title: '校园与文化', words: ['wagon', 'carriage'] },
  ];
  return {
    'sections.json': JSON.stringify(sections),
    'vocab.json': JSON.stringify(vocab),
    'chapters.json': JSON.stringify(chapters),
  };
})();

async function stubData(page: import('@playwright/test').Page) {
  for (const [name, body] of Object.entries(P0)) {
    await page.route(`**/data/${name}*`, (r) =>
      r.fulfill({ status: 200, contentType: 'application/json', body }));
  }
}

test.describe('2026-12-18 P0 · 找词与跨章定位', () => {
  test('阅读页词库跨章定位：切章、高亮原句、顶部提示，返回恢复章节/面板/搜索词/位置', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html#/`);
    await waitShadowReady(page);
    await page.evaluate(() => { TASK.resetV2(); TASK.initPlan(15); });
    await page.locator('.art-card .a-open').first().click();
    await expect(page.locator('body')).toHaveClass(/task-mode/);
    await page.locator('#edgeTab').click();
    await expect(page.locator('#panel')).toBeVisible();
    await page.locator('#wqTabAll').click();
    await page.locator('#q').fill('wag');
    const item = page.locator('#vlist .item[data-k="wagon"]');
    await expect(item).toBeVisible();
    // 记住搜索前的滚动位置
    const yBefore = await page.evaluate(() => window.scrollY || 0);

    await item.locator('.loc').click();
    // 切到第 2 篇《校园与文化》，滚到 wagon 原句并高亮
    await expect.poll(() => page.evaluate(() => {
      const el = document.querySelector('#art .w[data-w="wagon"]');
      return !!(el && el.classList.contains('loc-hit') && el.closest('.sent') && el.closest('.sent').classList.contains('loc-hit-sent'));
    }), { message: '目标词与所在句应立即高亮', timeout: 2500 }).toBe(true);
    const bar = page.locator('#locateBar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('已定位到《校园与文化》第 1 句');
    await expect(bar.locator('#locReturnBtn')).toContainText('返回刚才位置');
    const hitText = await page.locator('#art .w[data-w="wagon"]').evaluate((el) => el.closest('.sent')?.textContent || '');
    expect(hitText).toContain('carries hay');
    // 约 2 秒后高亮自动撤掉
    await expect.poll(() => page.evaluate(() => {
      const el = document.querySelector('#art .w[data-w="wagon"]');
      return !!(el && !el.classList.contains('loc-hit'));
    }), { timeout: 3500 }).toBe(true);

    // 返回：章节回到第 1 篇、面板仍开、搜索词与全部词库视图保留
    await bar.locator('#locReturnBtn').click();
    await expect(page.locator('#q')).toHaveValue('wag');
    await expect(page.locator('#wqTabAll')).toHaveClass(/on/);
    await expect(page.locator('#panel')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/panel-open/);
    await expect(page.locator('#art .w[data-w="atmosphere"]').first()).toBeVisible();
    expect(await page.evaluate(() => document.querySelector('#art .w[data-w="wagon"]'))).toBeNull();
    await expect(bar).not.toHaveClass(/show/);
    const yAfter = await page.evaluate(() => window.scrollY || 0);
    expect(Math.abs(yAfter - yBefore), '回到刚才滚动位置（允许几像素误差）').toBeLessThan(80);
    // 面板依然停留在 wagon 的搜索结果
    await expect(page.locator('#vlist .item[data-k="wagon"]')).toBeVisible();
  });

  test('单词本搜「马车」/「wag」都能出 wagon/carriage，详情「去原文定位」并返回恢复位置', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html#/words`);
    await waitShadowReady(page);
    await expect(page.locator('.words-page > h1')).toHaveText('单词本');

    const wordsVisible = () => page.locator('.wb-row .wr-word').allInnerTexts();
    // 中文搜索
    await page.locator('#wSearch').fill('马车');
    await expect.poll(async () => (await wordsVisible()).sort(), { timeout: 2000 }).toEqual(['carriage', 'wagon']);
    // 部分拼写 / 模糊搜索
    await page.locator('#wSearch').fill('wag');
    await expect.poll(async () => (await wordsVisible()).sort(), { timeout: 2000 }).toEqual(['wagon']);
    // 卡片含中文释义
    await expect(page.locator('.wb-row[data-w="wagon"] .wr-zh')).toContainText('马车');
    // 加载更多按筛选结果计算：全部词只有 4 个，清空搜索后不出现「还剩」多于结果
    await page.locator('#wSearch').fill('');
    await expect.poll(async () => (await wordsVisible()).length).toBe(4);

    // 打开详情 → 去原文定位
    await page.locator('.wb-row[data-w="wagon"]').click();
    await expect(page.locator('.wb-detail .wd-word')).toHaveText('wagon');
    await page.evaluate(() => { window.scrollTo(0, 220); });
    const yBefore = await page.evaluate(() => window.scrollY || 0);
    await page.locator('.wb-detail .wd-locate[data-locate-word="wagon"]').click();
    await expect(page.locator('body')).toHaveClass(/task-mode/);
    await expect.poll(() => page.evaluate(() => {
      const el = document.querySelector('#art .w[data-w="wagon"]');
      return !!(el && el.classList.contains('loc-hit'));
    }), { message: '单词本定位后应高亮目标词', timeout: 2500 }).toBe(true);
    const bar = page.locator('#locateBar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('已定位到《校园与文化》第 1 句');
    // 返回：回到 #/words，详情行保持展开，搜索词与滚动位置恢复
    await bar.locator('#locReturnBtn').click();
    await expect(page).toHaveURL(/#\/words/);
    await expect(page.locator('.wb-detail .wd-word')).toHaveText('wagon');
    await expect(page.locator('.wb-row[data-w="wagon"]')).toHaveAttribute('aria-expanded', 'true');
    const yAfter = await page.evaluate(() => window.scrollY || 0);
    expect(Math.abs(yAfter - yBefore), '返回后恢复单词本滚动位置').toBeLessThan(80);
  });

  test('P4 低成本：搜索词进入最近查过与次日复习队列；详情可加入复习/标记已掌握', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html#/words`);
    await waitShadowReady(page);
    await page.locator('#wSearch').fill('马车');
    await expect.poll(async () => (await page.locator('.wb-row .wr-word').allInnerTexts()).sort(), { timeout: 2000 }).toEqual(['carriage', 'wagon']);
    const store = await page.evaluate(() => ({
      recent: JSON.parse(localStorage.getItem('ielts-recent-lookups-v1') || '[]'),
      review: JSON.parse(localStorage.getItem('ielts-lookup-review-v1') || '{}'),
    }));
    expect(store.recent.map((x: { w: string }) => x.w).sort()).toEqual(['carriage', 'wagon']);
    expect(store.review.wagon && store.review.wagon.due, '查过的词写入次日复习队列').toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(page.locator('#wRecent .recent-chip[data-recent="wagon"]')).toBeVisible();
    await expect(page.locator('#wRecent .recent-chip[data-recent="carriage"]')).toBeVisible();

    await page.locator('.wb-row[data-w="wagon"]').click();
    await page.locator('.wb-detail .wd-review-add').click();
    await expect(page.locator('.wb-detail .wd-review-add')).toHaveText('已加入复习');
    await page.locator('.wb-detail .wd-mastered').click();
    await expect(page.locator('.wb-detail .wd-mastered')).toHaveText('已标记掌握');
    const mastered = await page.evaluate(() => JSON.parse(localStorage.getItem('ielts-lookup-review-v1') || '{}').wagon);
    expect(mastered.mastered).toBe(true);
  });
});

// 攻词模式 E2E（2026-12-15）：
// 独立入口 #/gongci：测一测（章节优先级 / ←不认识 →认识 / 目标可调）
// → 学一学（美式音标 / 释义 / 例句 / 译文 / 词伙 / 可点读）
// → 挖空填词（拼写严格判分、差一点只提示、答错显示答案+音标+释义、本轮末尾重测一次）
// → 完成页（口径唯一 / 收工态 / 导出）→ 跨天到期复习（到期词优先）。
import { test, expect } from '../../fixtures';

const rootUrl = process.env.E2E_ROOT_URL || '';

const VOCAB: Record<string, Record<string, string>> = {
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

const CHAPTERS = [
  { title: '地球与生命', words: ['steam'] },
  { title: '校园与文化', words: ['accommodation', 'reputation', 'orientation'] },
  { title: '历史与发明', words: ['gazette', 'engine'] },
];

async function stubData(page: import('@playwright/test').Page) {
  await page.route('**/data/sections.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/data/vocab.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(VOCAB) }));
  await page.route('**/data/chapters.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CHAPTERS) }));
  await page.route('**/data/collocations.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
}

const stats = (page: import('@playwright/test').Page) => ({
  review: page.locator('[data-gc-stat="review"]'),
  fresh: page.locator('[data-gc-stat="new"]'),
});

test.describe('攻词模式', () => {
  test('完整流程：测一测→学一学→挖空判分→错词重测→完成页→收工态与导出', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('#gcEntry')).toBeVisible();
    await expect(page.locator('[data-gc-home-review]')).toHaveText('今日复习 0/0');
    await expect(page.locator('[data-gc-home-new]')).toHaveText('新词 0/15');
    await page.locator('#gcOpen').click();
    await expect(page).toHaveURL(/#\/gongci$/);
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');

    // 目标 15 → 5（可调 5–30）
    await page.locator('[data-gc-target="-5"]').click();
    await page.locator('[data-gc-target="-5"]').click();
    await expect(page.locator('[data-gc-target-val]')).toHaveText('5');
    await expect(stats(page).fresh).toHaveText('新词 0/5');
    await expect(stats(page).review).toHaveText('今日复习 0/0');

    // 测一测：章节优先级 校园与文化 → 历史与发明 → 地球与生命；
    // 只显示英文 + 美式音标 + 发音按钮，不泄漏中文。
    const card = page.locator('[data-gc-card="screen"]');
    await expect(card.locator('.gc-word')).toHaveText('accommodation');
    await expect(card).toContainText('/əˌkɑːməˈdeɪʃn/');
    await expect(card.locator('[data-gc-speak="word"]')).toBeVisible();
    await expect(card).not.toContainText('住处');
    await page.keyboard.press('ArrowLeft'); // 不认识
    await expect(stats(page).fresh).toHaveText('新词 1/5');
    await expect(card.locator('.gc-word')).toHaveText('reputation');
    await page.keyboard.press('ArrowLeft'); // 不认识
    await expect(stats(page).fresh).toHaveText('新词 2/5');
    await expect(card.locator('.gc-word')).toHaveText('orientation');
    await page.keyboard.press('ArrowRight'); // 认识 → 记接触并跳过
    await expect(stats(page).fresh).toHaveText('新词 2/5');
    await expect(card.locator('.gc-word')).toHaveText('gazette');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft'); // engine? 不，顺序 gazette → engine → steam
    await expect(card.locator('.gc-word')).toHaveText('steam');
    await expect(stats(page).fresh).toHaveText('新词 4/5');
    await page.keyboard.press('ArrowLeft'); // steam → 第 5 个不认识，测一测停

    // 学一学：进入学习卡片，信息完整且默认美式音标
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'learn');
    const learn = page.locator('[data-gc-card="learn"]');
    await expect(learn.locator('.gc-word')).toHaveText('accommodation');
    await expect(learn).toContainText('/əˌkɑːməˈdeɪʃn/');
    await expect(learn).toContainText('n. 住处；膳宿');
    await expect(learn).toContainText('The hotel provides cheap accommodations near campus.');
    await expect(learn).toContainText('这家酒店在校园附近提供便宜的住宿。');
    await expect(learn).toContainText('student accommodation');
    await expect(learn.locator('.gc-speak[data-gc-speak="word"]')).toBeVisible();
    await expect(learn.locator('[data-gc-speak="ex"]').first()).toBeVisible();
    // 学完 5 张卡（accommodation / reputation / gazette / engine / steam）
    await learn.locator('[data-gc-learn-next]').click(); // reputation
    await expect(learn.locator('.gc-word')).toHaveText('reputation');
    await learn.locator('[data-gc-learn-next]').click(); // gazette
    await learn.locator('[data-gc-learn-next]').click(); // engine
    await learn.locator('[data-gc-learn-next]').click(); // steam
    await expect(learn.locator('.gc-word')).toHaveText('steam');
    await expect(learn.locator('[data-gc-learn-next]')).toHaveText('开始挖空');
    await learn.locator('[data-gc-learn-next]').click();

    // 挖空填词
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'cloze');
    const cloze = page.locator('[data-gc-card="cloze"]');
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('The hotel provides cheap');
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('______');
    await expect(cloze.locator('.gc-cloze-sent')).not.toContainText('accommodations');
    await expect(cloze.locator('.gc-cloze-zh')).toContainText('便宜的住宿');

    const input = page.locator('#gcInput');
    const events = () => page.evaluate(() => TASK.events().map((e: { type: string }) => e.type));

    // 差一点：只提示、不判错、不记事件
    await input.fill('accomodation');
    await input.press('Enter');
    await expect(page.locator('#gcCloseHint')).toBeVisible();
    await expect(page.locator('#gcCloseHint')).toHaveText('拼写差一点，再试一次');
    const beforeClose = await events();
    expect(beforeClose.filter((t) => t.startsWith('cloze_'))).toHaveLength(0);

    // 拼对了：大小写不敏感
    await page.locator('#gcInput').fill('Accommodation');
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await expect(page.locator('[data-gc-feedback] .gc-fb-word')).toHaveText('accommodation');
    await page.locator('[data-gc-next]').click();

    // reputation：答错 → 显示正确答案 + 音标 + 释义 + 朗读按钮 + 1 天后复习
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('She has a good');
    await page.locator('#gcInput').fill('reptuation');
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'bad');
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toContainText('正确答案');
    await expect(fb.locator('.gc-fb-word')).toHaveText('reputation');
    await expect(fb).toContainText('/ˌrepjuˈteɪʃn/');
    await expect(fb).toContainText('n. 名声；声誉');
    await expect(fb).toContainText('1 天后再复习');
    await expect(fb.locator('[data-gc-speak="word"]')).toBeVisible();
    await page.locator('[data-gc-next]').click();

    // gazette / engine / steam 都答对
    for (const w of ['gazette', 'engine', 'steam']) {
      await expect(cloze.locator('.gc-cloze-sent')).toContainText('______');
      await page.locator('#gcInput').fill(w);
      await page.locator('#gcInput').press('Enter');
      await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
      await page.locator('[data-gc-next]').click();
    }

    // 本轮末尾重测一次错词 reputation
    await expect(cloze.locator('.gc-step-tag')).toHaveText('再练一次');
    await expect(cloze.locator('.gc-cloze-sent')).toContainText('She has a good');
    await page.locator('#gcInput').fill('reputation');
    await page.locator('#gcInput').press('Enter');
    await expect(page.locator('[data-gc-feedback]')).toHaveAttribute('data-gc-feedback', 'ok');
    await page.locator('[data-gc-next]').click();

    // 完成页：数字唯一口径，不无限追加新词
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    const fin = page.locator('[data-gc-card="finish"]');
    await expect(fin).toContainText('今天完成了');
    await expect(fin.locator('[data-gc-sum="screened"]')).toHaveText('6');
    await expect(fin.locator('[data-gc-sum="known"]')).toHaveText('1');
    await expect(fin.locator('[data-gc-sum="unknown"]')).toHaveText('5');
    await expect(fin.locator('[data-gc-sum="correct"]')).toHaveText('5');
    await expect(fin.locator('[data-gc-nextdue]')).not.toHaveText('—');
    await expect(stats(page).fresh).toHaveText('新词 5/5');

    // 事件账本：只追加攻词事件；「认识」与挖空答对都喂了接触账
    const evTypes = await events();
    expect(evTypes.filter((t) => t === 'screen_unknown')).toHaveLength(5);
    expect(evTypes.filter((t) => t === 'screen_known')).toHaveLength(1);
    expect(evTypes.filter((t) => t === 'cloze_correct')).toHaveLength(5);
    expect(evTypes.filter((t) => t === 'cloze_wrong')).toHaveLength(1);
    const ledger = await page.evaluate(() => {
      const st = TASK.state();
      return {
        orientationReps: st.words.orientation.reps,
        accReps: st.words.accommodation.reps,
        accStep: st.gongci.accommodation.step,
        repStep: st.gongci.reputation.step,
        repKnown: st.gongci.reputation.known,
        repDueNextDay: ShadowPlan.dayKey(st.gongci.reputation.due, 4) >
          ShadowPlan.dayKey(Date.now(), 4),
        noExtraLedger: localStorage.getItem('gongci-v1') === null,
      };
    });
    expect(ledger.orientationReps, '「认识」记一次接触').toBe(1);
    expect(ledger.accReps, '挖空答对记一次接触').toBe(1);
    expect(ledger.accStep).toBe(1);
    expect(ledger.repStep, '错词重测答对从 0 升到 1').toBe(1);
    expect(ledger.repDueNextDay).toBe(true);

    // 导出：CSV / Anki 都带 词、美式音标、释义、例句；认识的不算生词
    const exp = await page.evaluate(() => ({
      csv: APP3.gongciExportText('csv'),
      anki: APP3.gongciExportText('anki'),
    }));
    expect(exp.csv.split('\r\n')[0]).toBe('word,us,meaning,example,example_zh');
    expect(exp.csv).toContain('"accommodation","/əˌkɑːməˈdeɪʃn/"');
    expect(exp.csv).toContain('The hotel provides cheap accommodations near campus.');
    expect(exp.csv).not.toContain('orientation');
    expect(exp.anki).toContain('accommodation\t/əˌkɑːməˈdeɪʃn/<br>n. 住处；膳宿<br>The hotel provides cheap accommodations near campus.');

    // 同一天重开：保持收工态，不再追加新词
    await page.reload();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'finish');
    await expect(page.locator('[data-gc-sum="unknown"]')).toHaveText('5');
    await page.goto(`${rootUrl}/index.html#/home`);
    await expect(page.locator('[data-gc-home-new]')).toHaveText('新词 5/5');
  });

  test('跨天：到期复习优先出现，答错重置为 1 天后且回到测一测', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html`);
    await page.evaluate(() => {
      localStorage.clear();
      const now = Date.now();
      const y = now - 24 * 3600 * 1000;
      const mk = (type: string, w: string, ts: number) => {
        const e: Record<string, unknown> = { type, w, ts, day: (window as unknown as { ShadowPlan: { dayKey(t: number, b: number): string } }).ShadowPlan.dayKey(ts, 4) };
        e.id = (window as unknown as { ShadowPlan: { eventId(x: unknown): string } }).ShadowPlan.eventId(e);
        return e;
      };
      const events = [
        mk('gongci_target', '', y - 2000),
        mk('screen_unknown', 'accommodation', y),
        mk('cloze_correct', 'accommodation', y + 1000),
        mk('screen_unknown', 'reputation', y + 2000),
      ];
      // gongci_target 事件没有 w，to 字段必填
      (events[0] as Record<string, unknown>).to = 5;
      delete (events[0] as Record<string, unknown>).w;
      events[0].id = (window as unknown as { ShadowPlan: { eventId(x: unknown): string } }).ShadowPlan.eventId(events[0]);
      const SP = (window as unknown as { ShadowPlan: { replay(e: unknown[], o: unknown): unknown } }).ShadowPlan;
      const state = SP.replay(events, { boundaryHour: 4 });
      localStorage.setItem('ielts.shadow.v2', JSON.stringify({
        plan: null, state, events, uploaded: 1, migratedAt: now,
      }));
    });
    await page.goto(`${rootUrl}/index.html#/gongci`);
    await page.reload();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'review');
    await expect(stats(page).review).toHaveText('今日复习 0/1');
    await expect(page.locator('[data-gc-stat="new"]')).toHaveText('新词 0/5');
    const review = page.locator('[data-gc-card="review"]');
    await expect(review.locator('.gc-step-tag')).toHaveText('复习到期词');
    await expect(review.locator('.gc-cloze-sent')).toContainText('The hotel provides cheap');
    await expect(review.locator('.gc-cloze-zh')).toContainText('便宜的住宿');

    // 复习答错：重置 1 天后 + 今天复习 1/1；下一屏回到测一测，不重复出现到期词
    await page.locator('#gcInput').fill('wrong');
    await page.locator('#gcInput').press('Enter');
    const fb = page.locator('[data-gc-feedback]');
    await expect(fb).toHaveAttribute('data-gc-feedback', 'bad');
    await expect(fb).toContainText('accommodation');
    await expect(fb).toContainText('/əˌkɑːməˈdeɪʃn/');
    await expect(stats(page).review).toHaveText('今日复习 1/1');
    await expect(page.locator('[data-gc-next]')).toHaveText('继续');
    await page.locator('[data-gc-next]').click();
    await expect(page.locator('.gc-page')).toHaveAttribute('data-gc-phase', 'screen');
    await expect(page.locator('[data-gc-card="screen"] .gc-word')).toHaveText('orientation');

    const acc = await page.evaluate(() => {
      const st = TASK.state();
      return {
        step: st.gongci.accommodation.step,
        last: st.gongci.accommodation.lastResult,
        dueTomorrow: ShadowPlan.dayKey(st.gongci.accommodation.due, 4) ===
          ShadowPlan.dayKey(Date.now() + 24 * 3600 * 1000, 4),
        reps: st.words.accommodation.reps,
      };
    });
    expect(acc.step).toBe(0);
    expect(acc.last).toBe('wrong');
    expect(acc.dueTomorrow, '答错间隔重置为 1 天后').toBe(true);
    expect(acc.reps, '答错不记接触（此前只有 1 次答对接触）').toBe(1);
  });

  test('首页整张攻词卡片可点（不再只认右下角按钮）', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.locator('#gcEntry')).toBeVisible();
    await page.locator('#gcEntry .gc-e-title').click();
    await expect(page).toHaveURL(/#\/gongci$/);
    await expect(page.locator('.gc-page')).toBeVisible();
  });
});
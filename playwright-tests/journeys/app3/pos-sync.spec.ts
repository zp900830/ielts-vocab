// 2026-12-11 用户报障（逐字）：「本来我在电脑上已经学了第三章的一半了，但是手机上接着学习的时候，
// 却是从第三章第一句我开始，我搞不懂这个记录和同步的逻辑到底是什么了」。
//
// 旧口径：位置是**一条全局记录** `{chapter, chapterI, i, t}`，两端共写；
// 云端合并还要求「当前正开着同一篇」才认（`sents.length` + chapter 窗口），
// 而启动那一刻首页没有正文 → 云端位置被静默丢弃 → 进篇只能落「今日队列第一条未读」。
//
// 本文件锁新口径（按篇一条 + 逐篇比 t + 推前先合并）：
// ① 换设备：手机首次打开就接着电脑那一句，不是本篇第一句；
// ② 推上云先读再合并：本机没有的篇从云端带回，绝不把对端位置抹掉；
// ③ 读别的篇不覆盖本篇存档（旧结构下 savePos 会把记录改写成「刚读的那篇」）；
// ④ 旧结构（单条）读时就地迁移成 by 表，老用户不用清账。
import { test, expect } from '../../fixtures';
import type { Page } from '@playwright/test';

declare const TASK: {
  resetV2(): void;
  initPlan(minutes: number): void;
  setManualStart(gi: number): void;
  openArticle(a: number): void;
  savePos(): void;
  posForArticle(a: number): { i: number; chapterI?: number; t: number } | null;
  posMapSnapshot(): { v: number; by: Record<string, { i: number; chapterI?: number; t: number }> } | null;
  cloudPullMarks(): Promise<void>;
};

const rootUrl = process.env.E2E_ROOT_URL || '';

/* 第 3 篇（衣食住行）12 句，其余各 2 句：全局 22 句，第 3 篇占 [4, 15]。
   词带篇号前缀，否则引擎的「一词只算一次」会把后几篇当成重复，队列收不回本篇。 */
const POSDATA: Record<string, string> = (() => {
  const mk = (title: string, ai: number, n: number) => ({
    title, zh: title, subheads: [''],
    paragraphs: [Array.from({ length: n }, (_, i) => `Sentence ${i} about [[p${ai}_w${i}:p${ai}_w${i}]].`)],
    sentZh: [Array.from({ length: n }, (_, i) => `第 ${i} 句。`)],
    paraZh: [''],
  });
  const titles = ['地球与生命', '校园与文化', '衣食住行', '社会与规则', '历史与发明', '身体与时间'];
  const counts = [2, 2, 12, 2, 2, 2];
  const vocab: Record<string, { m: string }> = {};
  counts.forEach((n, ai) => { for (let i = 0; i < n; i++) vocab[`p${ai}_w${i}`] = { m: 'n. 词' + ai + '-' + i }; });
  return {
    'sections.json': JSON.stringify(titles.map((t, i) => mk(t, i, counts[i]))),
    'vocab.json': JSON.stringify(vocab),
    'chapters.json': '[]',
  };
})();

const ART = 2;            // 第三篇
const LOCAL_I = 5;        // 学到第 6 句（「一半」的替身）
const ART_START = 4;      // 第 3 篇第一句的全局句号
const GI = ART_START + LOCAL_I;

async function stubData(page: Page) {
  for (const [name, body] of Object.entries(POSDATA)) {
    await page.route(`**/data/${name}*`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
  }
}
async function waitReady(page: Page) {
  await page.waitForFunction(() => {
    try { return typeof SECTIONS !== 'undefined' && SECTIONS.length > 0 && typeof TASK === 'object'; } catch (e) { return false; }
  }, undefined, { timeout: 20000 });
}

/* 假 Supabase：user_data 行由 addInitScript 参数给，reload 后仍在；upsert 记进 __upserts。
   `window.supabase` 用 getter 钉住 —— 仓库里的 vendor 包加载时会再赋值，普通属性会被覆盖。 */
async function installFakeCloud(page: Page, row: unknown) {
  await page.addInitScript((serverRow) => {
    const w = window as unknown as {
      __upserts: { table: string; payload: Record<string, unknown> }[];
      __row: unknown;
    };
    w.__upserts = [];
    w.__row = serverRow;
    const mkClient = () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: 'pos-user', email: 'a@b.c' } } } }) },
      from: (table: string) => {
        const chain = {
          select() { return this; },
          eq() { return this; },
          order() { return this; },
          limit() { return this; },
          gt() { return this; },
          async range() { return { data: [], error: null, count: 0 }; },
          async maybeSingle() { return { data: table === 'user_data' ? w.__row : null, error: null }; },
          then(res: (v: unknown) => unknown) {
            return Promise.resolve({ data: table === 'user_data' ? w.__row : [], error: null }).then(res);
          },
        };
        return Object.assign(chain, {
          upsert: async (payload: Record<string, unknown>) => { w.__upserts.push({ table, payload }); return { error: null }; },
          insert: async (payload: Record<string, unknown>) => { w.__upserts.push({ table, payload }); return { error: null }; },
          delete: async () => ({ error: null }),
        });
      },
    });
    const fake = { createClient: () => mkClient() };
    try {
      Object.defineProperty(window, 'supabase', { configurable: true, get: () => fake, set: () => {} });
    } catch (e) { (window as unknown as { supabase: unknown }).supabase = fake; }
    // 云端 TTS 状态查询：别让 boot 在这个请求上等 12s
    const of = window.fetch;
    window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
      const u = String(input && (input as Request).url ? (input as Request).url : input);
      if (u.indexOf('/functions/v1/tts') >= 0) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true, azure: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return of.call(window, input, init);
    };
  }, row);
}

const posOf = (page: Page, a: number) => page.evaluate((art) => TASK.posForArticle(art), a);
/* 直接读存档（两种结构都认）：反向验证时要能在「新接口不存在」的旧代码上照样量出行为 */
const storedPos = (page: Page, a: number) => page.evaluate((art) => {
  const raw = localStorage.getItem('ielts-pos');
  if (!raw) return null;
  let o: { v?: number; by?: Record<string, unknown>; chapter?: number; i?: number } | null = null;
  try { o = JSON.parse(raw); } catch (e) { return null; }
  if (!o) return null;
  if (o.v === 2 && o.by) return (o.by[String(art)] as { i?: number } | undefined) || null;
  if (Number.isInteger(o.i) && Number.isInteger(o.chapter) && o.chapter === art) return o;
  return null;
}, a);
const playingIdx = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll('#art .sent')).findIndex((el) => el.classList.contains('playing')));

/* 建一份「今天从第 3 篇第一句开始」的计划（分钟给足，队列覆盖整篇） */
async function planFromArt3(page: Page) {
  await page.evaluate((start) => {
    try { TASK.resetV2(); } catch (e) {}
    TASK.initPlan(60);
    try { TASK.setManualStart(start); } catch (e) {}
  }, ART_START);
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady(page);
  await page.waitForTimeout(600);
}

test.describe('跨设备续读位置（按篇记录 + 云端合并）', () => {
  test('换设备：手机第一次打开就接着电脑那一句，不是本篇第一句', async ({ page }) => {
    await stubData(page);
    const T = Date.now() - 3600 * 1000;   // 电脑端一小时前停在这句
    await installFakeCloud(page, { marks: [], pos: { v: 2, by: { [String(ART)]: { i: GI, chapterI: LOCAL_I, t: T } } } });
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitReady(page);
    await page.waitForTimeout(1500);      // 等 boot 的 pull（书签+位置）落定

    // ① 落盘：首页没有正文也要把云端位置并进本机存档（旧代码就是在这里丢的）
    const merged = await storedPos(page, ART);
    expect(merged, '打开首页就该把云端那篇的位置落到本机').not.toBeNull();
    expect(merged!.i).toBe(GI);

    // ② 进篇：从「继续学 / 卡片」同一条路（openArticle）进去，高亮落在存档句
    await planFromArt3(page);
    await page.evaluate((a) => TASK.openArticle(a), ART);
    await page.waitForTimeout(800);
    await expect(page.locator('body')).toHaveClass(/task-mode/);
    expect(await playingIdx(page), `应落在本篇第 ${LOCAL_I + 1} 句上`).toBe(LOCAL_I);
  });

  test('推上云前先合并：本机没有的篇要从云端带回，绝不抹掉对端位置', async ({ page }) => {
    await stubData(page);
    const T = Date.now() - 3600 * 1000;
    await installFakeCloud(page, { marks: [], pos: { v: 2, by: { [String(ART)]: { i: GI, chapterI: LOCAL_I, t: T } } } });
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitReady(page);
    await page.waitForTimeout(1500);

    // 造一个「本机只有第 1 篇位置」的局面（等价于刚装好、只读过一篇的设备）
    await page.evaluate(() => {
      localStorage.setItem('ielts-pos', JSON.stringify({ v: 2, by: { '0': { i: 1, chapterI: 1, t: Date.now() } } }));
    });
    await page.evaluate(() => TASK.savePos());   // 触发一次 push（2s debounce）
    await expect.poll(async () => page.evaluate(() => {
      const w = window as unknown as { __upserts: { table: string; payload: { pos?: { by?: Record<string, unknown> } } }[] };
      const row = w.__upserts.filter((u) => u.table === 'user_data').pop();
      return row && row.payload && row.payload.pos && row.payload.pos.by ? Object.keys(row.payload.pos.by).sort().join(',') : '';
    }), { timeout: 8000, message: '推上去的 pos 要含两篇（本机 0 + 云端带回的 2）' }).toBe('0,2');
  });

  test('读别的篇不覆盖本篇存档（按篇记，不再是一条全局记录）', async ({ page }) => {
    await stubData(page);
    await installFakeCloud(page, { marks: [], pos: null });
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitReady(page);
    await planFromArt3(page);

    // 在第 3 篇停在第 6 句
    await page.evaluate((a) => TASK.openArticle(a), ART);
    await page.waitForTimeout(500);
    await page.evaluate((i) => {
      const s = document.querySelectorAll('#art .sent');
      if (s[i]) (s[i] as HTMLElement).click();
    }, LOCAL_I);
    await page.evaluate(() => TASK.savePos());
    const before = await posOf(page, ART);
    expect(before, '第 3 篇要有位置').not.toBeNull();

    // 换去第 1 篇读一句（旧结构会把那条全局记录改写成第 1 篇 → 第 3 篇的位置就没了）
    await page.evaluate(() => TASK.openArticle(0));
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const s = document.querySelectorAll('#art .sent');
      if (s[0]) (s[0] as HTMLElement).click();
    });
    await page.waitForTimeout(200);
    await page.evaluate(() => TASK.savePos());

    const after = await posOf(page, ART);
    expect(after, '读过第 1 篇之后，第 3 篇的存档必须还在').not.toBeNull();
    expect(after!.i, '第 3 篇停在原来那句').toBe(before!.i);
    expect(await posOf(page, 0), '第 1 篇自己也有位置').not.toBeNull();
  });

  test('PWA 恢复前台：再拉一次云端位置（不只认启动那一次）', async ({ page }) => {
    await stubData(page);
    const oldT = Date.now() - 3600 * 1000;
    await installFakeCloud(page, { marks: [], pos: { v: 2, by: { [String(ART)]: { i: GI, chapterI: LOCAL_I, t: oldT } } } });
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitReady(page);
    await page.waitForTimeout(1500);
    expect((await storedPos(page, ART))!.i, '启动先拿到一小时前那句').toBe(GI);

    /* 手机上的 PWA 多数是被「恢复」而不是整页重载：boot 那次 pull 可能已经过了几个小时。
       模拟对端刚又读了几句（云端记录变新），回到前台时应当再合并一次。 */
    await page.evaluate((args) => {
      const [art, gi, li] = args;
      const w = window as unknown as { __row: { pos: { by: Record<string, { i: number; chapterI: number; t: number }> } } };
      w.__row.pos.by[String(art)] = { i: gi, chapterI: li, t: Date.now() };
    }, [ART, GI + 3, LOCAL_I + 3]);
    await page.evaluate(() => TASK.cloudPullMarks());
    await page.waitForTimeout(300);
    expect((await storedPos(page, ART))!.i, '再拉一次要跟上对端的新位置').toBe(GI + 3);
  });

  test('旧结构（单条 chapter/chapterI）读时就地迁移成按篇表', async ({ page }) => {
    await stubData(page);
    await page.goto(`${rootUrl}/index.html#/home`);
    await waitReady(page);
    await page.evaluate((gi) => {
      localStorage.setItem('ielts-pos', JSON.stringify({ chapter: 2, chapterI: 5, i: gi, t: Date.now() - 5000 }));
    }, GI);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitReady(page);

    const m = await page.evaluate(() => TASK.posMapSnapshot());
    expect(m!.v, '读到旧结构要迁成 v2').toBe(2);
    expect(m!.by[String(ART)] && m!.by[String(ART)].i, '旧记录落在它自己那一篇下').toBe(GI);
  });
});

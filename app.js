/* 3.0 外壳路由。#/home（六张卡片）/ #/stats（学习数据页）/ #/words（单词本）/ #/listen（随身听）
   四个一级页都是真页（M4 起随身听落地）。
   #/me 是 2026-10-08 加的，但它只有移动端是一级页：手机底栏那一格点它进页面，PC 上「我的」
   仍旧是侧栏那一行向上弹的浮窗、不是路由（撞上 #/me 弹回首页，见 route() 里那条分叉）。
   #/story 是 2026-10-10 加的**二级页**（六篇故事脉络，入口在「我的」里）：不进侧栏导航、
   可深链，页内「返回首页」回 #/home，选中态不落在任何 nav-item 上。 */
(function () {
  const ROUTES = ['home', 'gongci', 'stats', 'words', 'collocations', 'listen', 'me', 'story'];
  /* refine3 ⑦：「正在载入…」占位统一出口。薄荷绿三点轻脉冲（纯 CSS，见 index.html 的 .iel-loading），
     尊重 prefers-reduced-motion；role=status 让读屏知道在加载，而不是一片空白。 */
  function loadingHtml(page) {
    /* 情感化 loading（2026-09-26 用户）：单词卡小精灵（会眨眼轻跳）+ 拟人文案；reduced-motion 降级为静止。
       2026-12-18：文案按页面区分，随身听不再显示「单词卡马上就来」。 */
    const MSG = {
      home: '正在加载首页', gongci: '正在准备攻词', stats: '正在整理学习数据',
      words: '正在整理单词本', collocations: '正在加载词伙表', listen: '正在准备随身听',
      me: '正在准备「我的」', story: '正在加载故事脉络',
    };
    const msg = MSG[page] || '正在加载学习数据';
    return '<div class="iel-loading" role="status" aria-live="polite">'
      + '<span class="ld-buddy" aria-hidden="true"><span class="ld-card"><i class="ld-eye l"></i><i class="ld-eye r"></i><i class="ld-cheek l"></i><i class="ld-cheek r"></i><i class="ld-mouth"></i></span><span class="ld-shadow"></span></span>'
      + '<span class="ld-line"><span class="ld-msg">' + msg + '</span>'
      + '<span class="ld-dots" aria-hidden="true"><i></i><i></i><i></i></span></span></div>';
  }
  let cur = 'home';
  /* 独立窗口的「标题栏拖拽区」缩进（2026-12-11 第五轮，前四轮都修不到的地方）。
     用户是 Safari「添加到程序坞」的网页应用：那种窗口**没有独立标题栏**，红黄绿三颗灯直接
     压在网页上，那一条是**窗口拖拽区**。落在那条带子里的点会被系统拿去做「拖动窗口」，
     DOM 一个事件都收不到 —— 于是顶部胶囊里的返回键「画在眼前、点下去毫无反应」，
     而底部任务条（不在那条带子里）天天点得好好的。这也解释了为什么 Chromium / WebKit
     的自动化矩阵全绿：它们都不是独立窗口，没有这条带子。
     判定：没有浏览器工具栏（outerHeight − innerHeight ≈ 0）且是鼠标精度指针 → 认出独立窗口，
     把顶部整条布局下移 34px 让开。CSS 侧只有一个变量 --tt-top-inset。 */
  (function applyTopInset() {
    try {
      if (navigator.webdriver) return;          // 自动化环境不加，别把测试几何挪走
      const mq = window.matchMedia;
      if (!mq) return;
      const standalone = (mq('(display-mode: standalone)').matches) || (navigator.standalone === true);
      const chromeH = (window.outerHeight || 0) - (window.innerHeight || 0);
      const noChrome = chromeH >= 0 && chromeH <= 6;   // 没有标签栏/工具栏 = 独立窗口
      /* 必须同时是鼠标精度指针：iPhone 装到主屏也是 standalone，但那边顶上是状态栏/刘海（
         内容本来就排在它下面），加这一夹反而白让 30px。粗指针一律不加。 */
      const fine = mq('(pointer: fine)').matches;
      if (fine && (standalone || noChrome)) {
        /* 34px ≈ 独立窗口标题栏（那条拖拽区）的高度，再留几像素余量。 */
        document.documentElement.style.setProperty('--tt-top-inset', '34px');
      }
    } catch (e) {}
  })();
  let _hlArticle = null;   // 数据页点文章小卡 → 回首页要高亮的那一篇（§5.4）
  /* ---- 3.0 单词本（M3，PRD §6）----
     2026-10-10 ② 下线「连状态系统一起删」：五态档位与筛选整套退役（原词表全局经报告 A5
     收敛到 index.html 那份，也一并删除），单词本只报接触账 ——
     见没见过、接触几次、最近一次什么时候。 */
  const W_BATCH = 60;              // 增量渲染每批行数
  let _wordIndex = null, _wordIndexOrder = null, _wordIndexFor = null;
  let _wordsShown = W_BATCH;
  function route() {
    const raw = (location.hash || '#/home').replace(/^#\//, '').split('/');
    const h = raw[0];
    cur = ROUTES.includes(h) ? h : 'home';
    /* 「我的」的宿主按视口分叉（2026-10-08 用户）：移动端 = 一级页面，PC = 浮窗。
       PC 档撞上 #/me（深链、或窗口从手机拖宽）没有地方放它，弹回首页。
       这么切还有个硬理由：两个宿主绝不能同时活着 —— #voicePop / #mpEta / #meImportFile
       这些 id 是内容模板里的，双份会让 renderVoicePop / refreshMeEta 各捡到一半。 */
    if (cur === 'me' && !meIsMobile()) { cur = 'home'; location.hash = '#/home'; return; }
    /* 一级页导航 = 离开任务模式（2026-09-28 用户报障：「我都返回了，不在任务模式了，还仍在播放」——
       头部 #ttBack 那条已修，但点左侧导航 / 浏览器后退只改 hash 走这里，任务模式没退出、播放没停）。
       exitTaskMode 内含停播三件套 + 收 chrome（index.html）。
       时间窗豁免：词详情「播放这句」是先改 hash 再 enterTaskMode，紧随其后的这次 hashchange
       是进入动作自带的、不是用户导航 —— __taskEnterAt 由 enterTaskMode/enterFreeTaskMode 盖章。 */
    if (typeof TASK !== 'undefined' && TASK.active) {
      const enteredAt = window.__taskEnterAt || 0;
      if (Date.now() - enteredAt > 800) { try { TASK.exitTaskMode(); } catch (e) {} }
    }
    // 离开随身听 → 播放不中断，交给右下角悬浮球继续控制（照搬主站 switchView 的口径）。
    // 只有「从没起播过」才会真正收掉随身听上下文（listenLeave 内部判断）。
    if (cur !== 'listen') { try { if (typeof TASK !== 'undefined' && TASK.listenLeave) TASK.listenLeave(); } catch (e) {} }
    // 离开攻词页：会话态（当前输入/本轮批次）清掉，下次从账本现算重新开始；事件都在 events[] 里不丢。
    if (cur !== 'gongci' && window.APP3 && window.APP3.gongciResetSession) {
      try { window.APP3.gongciResetSession(); } catch (e) {}
    }
    // 离开随身听路由：单词卡悬浮层全部收视觉（不写 prefs，回来按 prefs 恢复；播放本身不中断）
    if (cur !== 'listen') { try { hideListenCards(); } catch (e) {} }
    if (cur !== 'home') _hlArticle = null;
    document.querySelectorAll('.sidenav .nav-item').forEach(b =>
      b.classList.toggle('on', b.dataset.route === cur));
    // 「我的」那一行不是 .nav-item：选中态、文案、aria 语义由它自己按 cur + 断点管。
    updateMeCard();
    const view = document.getElementById('appView');
    /* 登录门禁（2026-09-30）：学习数据 / 单词本需登录。冷启动直链时先等存档会话恢复
       （ensureLogin，5s 封顶），别把"会话还在恢复"误判成未登录；__routeLocked 记着锁的是哪页，
       登录成功那一下（index.html 里 SIGNED_IN 分支）会自动重渲回来。 */
    if ((cur === 'stats' || cur === 'words') && typeof TASK !== 'undefined' && TASK.ensureLogin) {
      let logged = false;
      try { logged = !!(TASK.isLoggedIn && TASK.isLoggedIn()); } catch (e) {}
      if (!logged) {
        view.innerHTML = loadingHtml(cur);
        window.__routeLocked = cur;
        TASK.ensureLogin().then(function (ok) {
          let h = 'home';
          try { h = (location.hash || '#/home').replace(/^#\//, '').split('/')[0]; } catch (e) {}
          if (h !== cur) { window.__routeLocked = ''; return; }
          if (ok) { window.__routeLocked = ''; route(); return; }
          renderLocked(view, cur);
        }).catch(function () {});
        return;
      }
      window.__routeLocked = '';
    }
    if (cur === 'home' && window.APP3 && window.APP3.renderHome) return window.APP3.renderHome(view);
    if (cur === 'home') { view.innerHTML = loadingHtml('home'); return; }
    if (cur === 'gongci' && window.APP3 && window.APP3.renderGongci) return window.APP3.renderGongci(view);
    if (cur === 'gongci') { view.innerHTML = loadingHtml('gongci'); return; }
    if (cur === 'stats' && window.APP3 && window.APP3.renderStats) return window.APP3.renderStats(view);
    if (cur === 'stats') { view.innerHTML = loadingHtml('stats'); return; }
    if (cur === 'words' && window.APP3 && window.APP3.renderWords) return window.APP3.renderWords(view);
    if (cur === 'words') { view.innerHTML = loadingHtml('words'); return; }
    if (cur === 'collocations' && window.APP3 && window.APP3.renderCollocations) return window.APP3.renderCollocations(view);
    if (cur === 'collocations') { view.innerHTML = loadingHtml('collocations'); return; }
    if (cur === 'listen' && window.APP3 && window.APP3.renderListen) return window.APP3.renderListen(view);
    if (cur === 'listen') { view.innerHTML = loadingHtml('listen'); return; }
    if (cur === 'me') return renderMe(view);
    /* 故事脉络（2026-10-10）：纯静态内容页，不依赖 dataReady / 登录 —— 冷启动直链也直接画。 */
    if (cur === 'story') return renderStory(view);
    // cur 只可能是 ROUTES 成员，这里只作兜底：回首页。
    return window.APP3.renderHome(view);
  }
  document.addEventListener('click', (e) => {
    // 左下角用户卡：PC 未登录 → 统一登录弹窗，已登录 → 开/关浮窗；手机端 → 一律切到 #/me 那一页。
    const me = e.target.closest('#meCard');
    if (me) { meOpen(); return; }
    /* 故事脉络二级页（2026-10-10）：「返回首页」走显式路由（不是 history.back —— 深链进来时
       背后没有上一页）；每站那颗「去读这一篇」与首页卡片同一个 openArticle 出口。 */
    const stBack = e.target.closest('.sy-back');
    if (stBack) { location.hash = '#/home'; return; }
    const stRead = e.target.closest('.sy-read');
    if (stRead && stRead.dataset.a != null) { openArticle(Number(stRead.dataset.a)); return; }
    // 单词本：展开 / 重学 / 播放 / 加载更多（M3，都是每次重渲的节点，走事件代理）。
    const wrel = e.target.closest('.wd-relearn');
    if (wrel) { try { if (TASK.relearn) TASK.relearn(wrel.dataset.relearn); } catch (err) {} window.APP3.route(); return; }
    const wplay = e.target.closest('.wd-play');
    if (wplay) { playSentence(Number(wplay.dataset.a), Number(wplay.dataset.gi)); return; }
    const wrow = e.target.closest('.wb-row');
    if (wrow) { toggleWordRow(wrow); try { if (typeof window.recentRecord === 'function') window.recentRecord(wrow.dataset.w, 'words'); } catch (er) {} return; }
    const wloc = e.target.closest('.wd-locate');
    if (wloc) { locateFromWords(wloc.getAttribute('data-locate-word') || wloc.dataset.locateWord); return; }
    const wrev = e.target.closest('.wd-review-add');
    if (wrev) {
      const w = wrev.getAttribute('data-review-add');
      lrwMark(w, { due: lrwToday(), mastered: false });
      wrev.textContent = '已加入复习';
      try { if (typeof showAbToast === 'function') showAbToast('已把「' + w + '」加入复习队列'); } catch (er) {}
      return;
    }
    const wmas = e.target.closest('.wd-mastered');
    if (wmas) {
      const w = wmas.getAttribute('data-word-mastered');
      lrwMark(w, { mastered: true });
      wmas.textContent = '已标记掌握';
      try { if (typeof showAbToast === 'function') showAbToast('已标记「' + w + '」已掌握，不再出现在复习里'); } catch (er) {}
      return;
    }
    const wm = e.target.closest('.wb-more');
    if (wm) { appendWordsBatch(wm); return; }
    // 随身听卡片（M4，每次重渲的节点，走事件代理）
    // 2026-09-25：◀/▶ 改为句级（listenSentenceStep，与文章内 ←/→、播放条同一套 step 语义）；
    // ③ 未展开态移除 循环/AB/倍速/书签（只在展开态的全功能播放条里提供）；② 新增停止。
    const lsPlay = e.target.closest('.ls-play');
    if (lsPlay) { TASK.listenToggle(); return; }
    const lsPrev = e.target.closest('.ls-prev');
    if (lsPrev) { TASK.listenSentenceStep(-1); return; }
    const lsNext = e.target.closest('.ls-next');
    if (lsNext) { TASK.listenSentenceStep(1); return; }
    const lsStop = e.target.closest('.ls-stop');
    if (lsStop) { TASK.listenStop(); return; }
    // 随身听范围切换（2026-09-28 用户加）：全部文章 ↔ 仅今日任务（循环）
    const lsRate = e.target.closest('.ls-speed');
    if (lsRate) {
      try {
        const ctxR = (typeof TASK !== 'undefined' && TASK.listenState) ? TASK.listenState() : null;
        const curR = (ctxR && Number(ctxR.rate)) ? Number(ctxR.rate) : 1;
        const optsR = [0.8, 1, 1.2, 1.5, 2];
        let ni = 0, best = 99;
        optsR.forEach((v, i) => { const diff = Math.abs(v - curR); if (diff < best) { best = diff; ni = i; } });
        const nextR = optsR[(ni + 1) % optsR.length];
        if (typeof pickRate === 'function') pickRate(nextR);
        else if (typeof setRate === 'function') setRate(nextR);
        updateListenCard();
      } catch (err) {}
      return;
    }
    const lsSrc = e.target.closest('.ls-src');
    if (lsSrc && !lsSrc.classList.contains('ls-jump')) { try { TASK.listenSetSrc(TASK.listenSrc === 'today' ? 'all' : 'today'); } catch (err) {} return; }
    // 快速跳转（2026-10-12 用户：随身听一级页支持跳某章某句，与任务模式交互一致 ——
    // 复用同一个 jumpPop 弹窗；落点在 jumpGo 里按「随身听上下文」分叉）。
    // 两个入口：控制条 .ls-jump 按钮 + 信息行 .ls-info（「今日第 1 / 432 句」那块，用户指定）。
    const lsJump = e.target.closest('.ls-jump, .ls-info');
    if (lsJump) { try { if (typeof toggleJumpPop === 'function') toggleJumpPop(true); } catch (err) {} return; }
    const lsExp = e.target.closest('.ls-expand, .ls-cover');
    if (lsExp) { TASK.listenExpand(); return; }
    const b = e.target.closest('.nav-item');
    if (b) {
      /* 点一级导航就是离开任务模式。这一层必须写在点击处而不是只靠 hashchange：
         任务模式在 #/home 上建立，再点「首页」hash 不变 → 不触发 hashchange → route 根本不跑。
         （route 里那层管的是切到别的页 / 浏览器后退；两层合起来才盖全。） */
      if (typeof TASK !== 'undefined' && TASK.active) { try { TASK.exitTaskMode(); } catch (e) {} }
      location.hash = '#/' + b.dataset.route;
      return;
    }
    // 卡片是 renderHome 每次重渲的，所以走事件代理而不是逐张绑。
    const card = e.target.closest('.art-card');
    if (card && card.dataset.a != null) openArticle(Number(card.dataset.a));
  });
  // 随身听位置条（M4 §7.2）：<input type=range> 松手才 seek（change，不是 input）
  // —— 拖动途中每条 input 都 playFrom 会把 TTS 反复 cancel 掉。
  document.addEventListener('change', (e) => {
    const sk = e.target && e.target.closest ? e.target.closest('.ls-seek') : null;
    if (sk && typeof TASK !== 'undefined' && TASK.listenSeek) TASK.listenSeek(Number(sk.value) - 1);
  });
  // W5-4：卡片不再是 role=button 的 div —— 打开正文交给内部的真按钮 .a-open，
  // Enter/Space 由浏览器原生派发 click，这里不再需要自己补键盘激活。

  /* ---- 3.0 首页：六张文章卡片（M1 Task 3） ----
     ROOT2 是 TASK IIFE 的内部状态，外壳读不到，只能经 TASK.state() / TASK.sentWordsOf 拿。
     熟练度 = 通读完成度（2026-10-10 ② 下线用户拍板「只看通读」，原 §9.2 三项融合公式退役）。 */
  function rel(ts) {                       // 相对时间，复用影子跟读口径
    if (!ts) return '还没学过';
    const d = Math.floor((Date.now() - ts) / 864e5);
    return d <= 0 ? '今天' : d === 1 ? '昨天' : d + ' 天前';
  }
  // 当前阶段的文案（§3.3）。2026-10-10 ② 下线后文章只剩三态：没碰过 / 通读中 / 已通读。
  // 2026-09-24 用户：圈号 ①/② 全部去掉 —— 阶段靠文字读，别只剩一个圈。
  const ART_STAGE_LABEL = { todo: '未开始', reading: '通读中', done: '已通读' };
  function articleStat(a) {
    const st = (typeof TASK !== 'undefined' && TASK.state()) || window.ShadowPlan.emptyState();
    const wordsOf = (typeof TASK !== 'undefined' && TASK.sentWordsOf) || function () { return []; };
    const scope = window.ShadowPlan.articleScope(SECTIONS, a);
    const total = scope.size;
    let ever = 0;
    const words = new Set();   // 该篇出现过的**不同目标词**（去重）—— 卡片「目标词 N 个」的 N
    scope.forEach((i) => {
      const s = st.sents[i]; if (s && s.lastReadAt > 0) ever++;
      wordsOf(i).forEach((w) => words.add(w));
    });
    /* 当前阶段（2026-10-10 ② 下线）：只看通读 —— 碰都没碰 = 未开始；碰过没读满 = 通读中；
       读满 = 已通读。原来的「可答题/做题中/熟练」三档随 ② 一起退役。 */
    let stage;
    if (ever === 0) stage = 'todo';
    else if (ever < total) stage = 'reading';
    else stage = 'done';
    let lastAt = 0; scope.forEach((i) => { const s = st.sents[i]; if (s && s.lastReadAt > lastAt) lastAt = s.lastReadAt; });
    /* §7.5：首页卡片「最近学习」也读随身听的最近收听（max(精读 lastReadAt, 收听 last)）。
       听不改 everRead/progress（§7.6），只让「最近」真实反映你刚听过。 */
    const llast = (typeof TASK !== 'undefined' && TASK.listenLast) ? TASK.listenLast(a) : 0;
    if (llast > lastAt) lastAt = llast;
    /* 展示口径（2026-09-26 用户「卡片上的进度对不上」）：卡片/数据页的百分比用
       **通读完成度**（碰过的句数 ÷ 本篇句数）—— 与任务条「本篇 N/M」、正文里读了几句
       是同一个可核对的数。2026-10-10 ② 下线、熟练度只看通读后，progress 与 readPct
       从此是同一个数（原 §9.2 融合公式退役）。
       同时带上「今天在这篇」的任务量（卡片要显示今日任务进度）。 */
    const readPct = total ? Math.round(Math.min(ever / total, 1) * 100) : 0;
    const td = (typeof TASK !== 'undefined' && TASK.todayOfArticle) ? TASK.todayOfArticle(a) : { planned: 0, done: 0 };
    /* W8：`ever` 读的是 `lastReadAt > 0`（这辈子碰过这句，不是"今天读没读"），与任务条 ① 的
       分子同源；通读完成度定义在"有没有碰过"上，改成"今天读过"会让跨天后卡片退回未读。保留 lifetime。 */
    // `total` = 句数（进度分母）；`wordTotal` = 该篇出现过的不同目标词数（卡片「目标词 N 个」）
    // `ever` = 这一篇里读过的句数 —— 横幅「还剩 N 句」与卡片进度共用这一份派生，别各算各的。
    return { progress: readPct, readPct, todayPlanned: td.planned, todayDone: td.done,
             stage, total, lastAt, wordTotal: words.size, ever };
  }
  function renderHome(view) {
    // 数据未就绪时先占位：initApp 拉完数据会再调一次 route()（见 index.html）。
    if (typeof dataReady === 'undefined' || !dataReady) {
      view.innerHTML = loadingHtml('home');
      return;
    }
    const cards = SECTIONS.map((s, a) => {
      const x = articleStat(a);
      // W5-4：卡片是容器；内部只放真按钮（.a-open 打开正文），不再互相嵌套。
      return `<article class="art-card" data-a="${a}" data-stage="${x.stage}">
        <button class="a-open" data-a="${a}" type="button" aria-label="进入《${esc(s.title)}》任务模式">
          <span class="a-head"><span class="a-title">${esc(s.title)}</span>
            <span class="a-stage">${ART_STAGE_LABEL[x.stage] || '未开始'}</span></span>
          <span class="a-en">${esc((TIT_EN[s.title] || '').replace(/^\s*·\s*/, ''))}</span>
          <span class="a-bar"><i style="width:${x.readPct}%"></i></span>
          <span class="a-meta"><span class="a-pct">${x.readPct}%</span>
            <span>目标词 ${x.wordTotal} 个</span>
            <span>${rel(x.lastAt)}</span></span>
          ${x.todayPlanned > 0 ? `<span class="a-today" title="今天这篇排到的句数">今天 ${x.todayDone}/${x.todayPlanned} 句</span>` : ''}
        </button>
      </article>`;
    }).join('');
    const gcT = gcTodayInfo();
    const gcDone = gcIsDone(gcT);
    const gcDen = gcT ? (gcT.screenDen != null ? gcT.screenDen : Math.max(0, gcT.totalWords - gcT.skippedCount)) : 0;
    const gcRateTxt = (gcT && gcT.trueRate != null) ? (' · 真认识率 ' + Math.round(gcT.trueRate * 100) + '%') : '';
    let gcSub = '默认认义验证，不要求拼写；不认识的才学，每张卡都能跳过 / 不学';
    let gcBtnTxt = '开始攻词';
    if (gcT && gcT.paused) {
      gcSub = `暂停中 · 至 ${gcT.pauseUntilDay}（到期复习整体顺延）`;
      gcBtnTxt = '查看暂停';
    } else if (gcDone) {
      gcSub = (gcT && gcT.totalWords + gcT.reviewDone > 0 ? '今日已收工，明天再来复习' : '先刷句再攻词效果更好');
      gcBtnTxt = gcT && gcT.totalWords > 0 ? '查看完成页' : '去刷句 / 查看攻词';
      gcSub += gcRateTxt;
    } else if (gcT) {
      gcSub = gcT.sentencesDone === 0 ? '今天还没刷句；先刷句再攻词效果更好' : `今日已读 ${gcT.sentencesDone} 句，今日遇到 ${gcT.totalWords} 词`;
    }
    const gcDueN = gcT ? gcDueCount(gcT) : 0;
    const gcDueTxt = gcT && gcT.paused ? '' : (gcDone ? '今天到期的词已清完' : `今天到期 ${gcDueN} 词，预计 ${gcEstMinutes(gcDueN)} 分钟`);
    const gcEntry = `<section class="gc-entry" id="gcEntry" aria-label="攻词模式入口"${gcT ? ` data-gc-entry-done="${gcDone ? '1' : '0'}"` : ''}>
      <div class="gc-e-main">
        <div class="gc-e-title"><i class="ri-sword-line" aria-hidden="true"></i>攻词模式</div>
        <div class="gc-e-sub">${esc(gcSub)}</div>
        <div class="gc-e-nums">
          <span class="gc-pill" data-gc-home-review>今日复习 ${gcT ? gcT.reviewDone : 0}/${gcT ? gcT.reviewTotal : 0}${gcT && gcT.reviewDeferred > 0 ? ' · 顺延 ' + gcT.reviewDeferred : ''}</span>
          <span class="gc-pill" data-gc-home-screen>测一测 ${gcT ? gcT.screenTestedCount : 0}/${gcDen}${gcT && gcT.skippedCount > 0 ? ' · 跳过 ' + gcT.skippedCount : ''}${gcT && gcT.lowValueCount > 0 ? ' · 低价值 ' + gcT.lowValueCount : ''}</span>
          ${gcT && gcT.totalWords > 0 ? `<span class="gc-pill" data-gc-home-total title="今天读到的句子里的目标词（含重复出现的同一词只计一次）">今日遇到 ${gcT.totalWords} 词</span>` : ''}
        </div>
        ${gcDueTxt ? `<div class="gc-e-due" data-gc-home-due>${esc(gcDueTxt)}</div>` : ''}
      </div>
      <button class="gc-e-go" id="gcOpen" type="button"><i class="ri-sword-line" aria-hidden="true"></i>${esc(gcBtnTxt)}</button>
    </section>`;
    let chSum = 0, chUniq = 0;
    try {
      const cs = (typeof CHAPTERS !== 'undefined' && Array.isArray(CHAPTERS)) ? CHAPTERS : [];
      const uset = new Set();
      cs.forEach((c) => { (c.words || []).forEach((w) => { chSum++; uset.add(String(w).toLowerCase()); }); });
      chUniq = uset.size;
    } catch (e) {}
    const vocabN = (typeof VOCAB !== 'undefined' && VOCAB) ? Object.keys(VOCAB).length : chUniq;
    view.innerHTML = `<h1 class="pg-title">首页</h1><div class="home-banner" id="homeBanner"></div>${gcEntry}<div class="art-grid">${cards}</div>
      <p class="home-scope-note wb-hint">口径：六章目标词合计 ${chSum} 次标注（同一词跨章 / 重复出现都计入）· 去重后 ${chUniq} 个唯一词（与单词本、词库「全部词库」的 ${vocabN} 个同一批词）。章卡「今天 X/Y 句」为该篇今日分配，合计 = 今日总计划。</p>
      <div class="home-story-entry-wrap"><a class="home-story-entry" href="#/story"><i class="ri-route-line" aria-hidden="true"></i>故事脉络：六篇故事线一览 →</a></div>`;
    const gcOpenBtn = document.getElementById('gcOpen');
    if (gcOpenBtn) gcOpenBtn.addEventListener('click', () => { location.hash = '#/gongci'; });
    // 整张攻词卡片都可点（不再只认右下角那颗按钮；点标题/说明/胶囊同样进攻词）。
    const gcEntryEl = document.getElementById('gcEntry');
    if (gcEntryEl) gcEntryEl.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('#gcOpen')) return;
      location.hash = '#/gongci';
    });
    // ⚠️ renderBanner 由 Task 4 定义；只跑 Task 3 时它还不存在 —— 必须守卫。
    if (window.APP3.renderBanner) window.APP3.renderBanner(document.getElementById('homeBanner'));
    // §5.4：数据页点了文章小卡 → 回首页把对应卡片高亮一下（不新开屏）。
    // 一次性提示：套上就清掉 _hlArticle，别让后续重渲（如进出任务模式时 exitTaskMode 会再调 route）
    // 又把同一张卡片套回来（评审 Minor：残留高亮）。
    if (_hlArticle != null) {
      const hl = _hlArticle; _hlArticle = null;
      const card = view.querySelector('.art-card[data-a="' + hl + '"]');
      if (card) { card.classList.add('hl'); try { card.scrollIntoView({ block: 'center' }); } catch (e) {} }
    }
  }
  window.APP3 = Object.assign(window.APP3 || {}, { renderHome, articleStat });

  /* ===================== 攻词模式（v3 / v3.1，2026-12-16） =====================
     定位：刷句/记忆模式的「提取验证层」，不是独立背词工具。
     - 今日词表 = 今天实际读完句子（contact 事件句号集合）里的全部目标词，去重按原形；
     - 全量测一测（逐个 / 批量 20 词，可上一步撤销，认识词 10% 随机挖空抽查）；
     - 不认识的学一学（美式音标/释义/词伙辨析 + 今日全部原句）→ 原句实际词形挖空；
     - 到期复习 1→2→4→7→15→30 天→保温，每日封顶 30 超量顺延，与今日词重叠只做一次；
     - 事件全部追加进同一本 events[]，所有数字一律 ShadowPlan.gongciToday / gongciTiers 现算。
     红线：此页面独立于通读，绝不在通读/刷句过程中弹任何题。 */
  const GC_DAY_BOUNDARY = 4;
  let _gcWordsCache = null;
  let _gcZhFlatCache = null;
  let _gcWordSentIndex = null;

  function gcWords() {
    if (_gcWordsCache) return _gcWordsCache;
    const vocab = (typeof VOCAB !== 'undefined' && VOCAB) ? VOCAB : {};
    const hasVocab = Object.keys(vocab).length > 0;
    const out = [], seen = {};
    const push = (raw) => {
      const k = String(raw == null ? '' : raw).trim().toLowerCase();
      if (!k || seen[k]) return;
      if (hasVocab && !vocab[k]) return;
      seen[k] = 1; out.push(k);
    };
    const chapters = (typeof CHAPTERS !== 'undefined' && Array.isArray(CHAPTERS)) ? CHAPTERS : [];
    const order = ['校园与文化', '衣食住行', '地球与生命', '历史与发明', '身体与时间', '社会与规则'];
    if (chapters.length) {
      const byTitle = {};
      chapters.forEach((c) => { if (c) byTitle[String(c.title || c.name || '')] = c; });
      order.forEach((title) => { const c = byTitle[title]; if (c && Array.isArray(c.words)) c.words.forEach(push); });
      chapters.forEach((c) => { if (c && Array.isArray(c.words)) c.words.forEach(push); });
    }
    Object.keys(vocab).forEach(push);
    _gcWordsCache = out;
    return out;
  }
  function gcInfo(w) {
    const vocab = (typeof VOCAB !== 'undefined' && VOCAB) ? VOCAB : {};
    return vocab[String(w || '').toLowerCase()] || {};
  }
  function gcTierOf(w) {
    try {
      if (typeof WORD_TIERS !== 'undefined' && WORD_TIERS && WORD_TIERS[String(w || '').toLowerCase()]) {
        return WORD_TIERS[String(w || '').toLowerCase()];
      }
    } catch (e) {}
    return 'rec';
  }
  function gcTierLabel(t) {
    return t === 'prod' ? '产出词' : (t === 'low' ? '低价值词' : '认读词');
  }
  function gcTierBadge(w) {
    const t = gcTierOf(w);
    return `<span class="gc-tier gc-tier-${t}" data-gc-tier="${t}" title="词汇价值档位：${gcTierLabel(t)}">${gcTierLabel(t)}</span>`;
  }
  /* 低价值层开关：默认关（默认不学低价值词）；开启后低价值词按普通词进今日/复习队列。 */
  function gcIncludeLowEnabled() {
    try { return localStorage.getItem('ielts.gc.includeLow') === '1'; } catch (e) { return false; }
  }
  /* 拼写练习开关：默认关；只有开启时且仅对「产出词」出现打字题。 */
  function gcSpellingEnabled() {
    try { return localStorage.getItem('ielts.gc.spelling') === '1'; } catch (e) { return false; }
  }
  function gcUseTypingFor(w) {
    return gcSpellingEnabled() && gcTierOf(w) === 'prod';
  }
  function gcUsPhon(info) {
    try { if (typeof window.accentPhon === 'function') return window.accentPhon(info) || ''; } catch (e) {}
    const p = info && (info.us || info.p);
    return p ? '/' + String(p).replace(/^\//, '').replace(/\/$/, '') + '/' : '';
  }
  function gcAccentLabel() {
    try { return typeof window.accentName === 'function' ? window.accentName() : '美式'; } catch (e) { return '美式'; }
  }
  function gcWordsOfSent(s) {
    try {
      if (typeof TASK !== 'undefined' && TASK.sentWordsOf) return TASK.sentWordsOf(s) || [];
    } catch (e) {}
    const raw = (typeof SENT_RAW !== 'undefined' && SENT_RAW[s]) || '';
    const out = [];
    const rx = /\[\[([^\]:]+):/g;
    let m;
    while ((m = rx.exec(raw))) out.push(String(m[1]).toLowerCase());
    return out;
  }
  function gcZhFlat() {
    if (_gcZhFlatCache) return _gcZhFlatCache;
    const out = [];
    if (typeof SECTIONS !== 'undefined' && Array.isArray(SECTIONS)) {
      SECTIONS.forEach((sec) => {
        const paras = (sec && sec.paragraphs) || [];
        const zh = (sec && sec.sentZh) || [];
        for (let pi = 0; pi < paras.length; pi++) {
          for (let ti = 0; ti < paras[pi].length; ti++) out.push((zh[pi] && zh[pi][ti]) || '');
        }
      });
    }
    _gcZhFlatCache = out;
    return out;
  }
  function gcZhOfSent(s) {
    const arr = gcZhFlat();
    return (s >= 0 && s < arr.length) ? arr[s] : '';
  }
  function gcWordSentIndexMap() {
    if (_gcWordSentIndex) return _gcWordSentIndex;
    const map = {};
    if (typeof SENT_RAW !== 'undefined' && Array.isArray(SENT_RAW)) {
      for (let s = 0; s < SENT_RAW.length; s++) {
        const raw = SENT_RAW[s] || '';
        const rx = /\[\[([^\]:]+):/g;
        let m;
        while ((m = rx.exec(raw))) {
          const w = String(m[1]).trim().toLowerCase();
          if (!map[w]) map[w] = [];
          if (map[w].indexOf(s) < 0) map[w].push(s);
        }
      }
    }
    _gcWordSentIndex = map;
    return map;
  }
  function gcTodaySentencesFor(w, today) {
    const key = String(w || '').toLowerCase();
    const out = [];
    try {
      const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
      const map = (st && st.daySentIds && today && st.daySentIds[today.day]) || {};
      const ids = Object.keys(map).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
      for (const s of ids) {
        if (gcWordsOfSent(s).indexOf(key) >= 0) {
          const raw = (typeof SENT_RAW !== 'undefined' && SENT_RAW[s]) || '';
          out.push({ s: s, raw: raw, clean: window.ShadowPlan.gongciCleanSentence(raw), zh: gcZhOfSent(s) });
        }
      }
    } catch (e) {}
    return out;
  }
  function gcFindAnySentenceFor(w) {
    const arr = gcWordSentIndexMap()[String(w || '').toLowerCase()];
    return (arr && arr.length) ? arr[0] : null;
  }
  function gcChapterOfSent(gi) {
    try {
      let n = 0;
      for (let a = 0; a < SECTIONS.length; a++) {
        let c = 0;
        const paras = SECTIONS[a].paragraphs || [];
        for (let p = 0; p < paras.length; p++) c += paras[p].length;
        if (gi < n + c) return a;
        n += c;
      }
    } catch (e) {}
    return 0;
  }
  function gcContextSense(w, gi) {
    try {
      if (gi == null || typeof contextSenseOf !== 'function') return '';
      return contextSenseOf(String(w || '').toLowerCase(), gcChapterOfSent(gi)) || '';
    } catch (e) { return ''; }
  }
  /* 目标词所在段 ±1 的词（优先做干扰项：同场景、同词性，比整章随机词更贴近语境） */
  function gcNearWordsForSentence(ch, gi) {
    try {
      const sec = SECTIONS[ch];
      if (!sec || gi == null) return [];
      let start = 0;
      for (let a = 0; a < ch; a++) {
        const ps = (SECTIONS[a] && SECTIONS[a].paragraphs) || [];
        for (let p = 0; p < ps.length; p++) start += ps[p].length;
      }
      let local = Number(gi) - start;
      if (!Number.isFinite(local) || local < 0) return [];
      const paras = sec.paragraphs || [];
      let pi = -1, acc = 0;
      for (let p = 0; p < paras.length; p++) {
        if (local < acc + paras[p].length) { pi = p; break; }
        acc += paras[p].length;
      }
      if (pi < 0) return [];
      const out = [], seen = {};
      for (let p = Math.max(0, pi - 1); p <= Math.min(paras.length - 1, pi + 1); p++) {
        for (let t = 0; t < paras[p].length; t++) {
          const raw = paras[p][t] || '';
          const rx = /\[\[([^\]:]+):/g;
          let m;
          while ((m = rx.exec(raw))) {
            const k = String(m[1] || '').trim().toLowerCase();
            if (k && !seen[k]) { seen[k] = 1; out.push(k); }
          }
        }
      }
      return out;
    } catch (e) { return []; }
  }
  function gcRelatedWordsForChapter(ch) {
    try {
      const sec = SECTIONS[ch];
      if (!sec) return [];
      const out = [], seen = {};
      const push = (w) => { const k = String(w || '').trim().toLowerCase(); if (k && !seen[k]) { seen[k] = 1; out.push(k); } };
      const cs = (typeof CHAPTERS !== 'undefined' && Array.isArray(CHAPTERS)) ? CHAPTERS : [];
      const c = cs.find((x) => x && x.title === sec.title);
      if (c && Array.isArray(c.words)) c.words.forEach(push);
      /* 同章正文里实际标出来的目标词也纳入（词表分章与课文偶尔不同步时兜底；仍属同一语境）。 */
      const paras = sec.paragraphs || [];
      for (let pi = 0; pi < paras.length; pi++) {
        for (let ti = 0; ti < paras[pi].length; ti++) {
          const raw = paras[pi][ti] || '';
          const rx = /\[\[([^\]:]+):/g;
          let m;
          while ((m = rx.exec(raw))) push(m[1]);
        }
      }
      return out;
    } catch (e) { return []; }
  }
  /* 最近查过 → 次日复习队列（localStorage ielts-lookup-review-v1：{word:{due:'YYYY-MM-DD'}}） */
  function lrwToday() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function lrwRead() { try { return JSON.parse(localStorage.getItem('ielts-lookup-review-v1') || '{}') || {}; } catch (e) { return {}; } }
  function lrwWrite(o) { try { localStorage.setItem('ielts-lookup-review-v1', JSON.stringify(o || {})); } catch (e) {} }
  function lrwMark(w, patch) {
    w = String(w || '').toLowerCase().trim();
    if (!w) return;
    const rq = lrwRead();
    rq[w] = Object.assign(rq[w] || { added: Date.now() }, patch || {});
    lrwWrite(rq);
  }
  function gcLookupReviewDue() {
    try {
      const rq = JSON.parse(localStorage.getItem('ielts-lookup-review-v1') || '{}') || {};
      const now = new Date();
      const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
      const out = [];
      Object.keys(rq).forEach((w) => {
        const ent = rq[w];
        if (!ent || ent.mastered) return;
        if (!ent.due || ent.due <= today) out.push(w);
      });
      return out;
    } catch (e) { return []; }
  }
  function gcTodayInfo() {
    try {
      const SP = window.ShadowPlan;
      if (!SP || typeof SP.gongciToday !== 'function') return null;
      const st = (typeof TASK !== 'undefined' && TASK.state) ? (TASK.state() || SP.emptyState()) : SP.emptyState();
      return SP.gongciToday(st, { now: Date.now(), boundaryHour: GC_DAY_BOUNDARY,
        wordsOf: gcWordsOfSent, allWords: gcWords(), tierOf: gcTierOf, includeLow: gcIncludeLowEnabled(),
        extraReview: gcLookupReviewDue() });
    } catch (e) { return null; }
  }
  function gcIsDone(t) {
    if (!t || t.paused) return false;
    return t.reviewDue === 0 && t.screenPending.length === 0 && t.learnQueue.length === 0;
  }
  /* 今天到期 / 预计分钟（2026-12-18）：到期 = 待复习 + 待测一测 + 待学；预计每词约 30 秒。 */
  function gcDueCount(t) {
    if (!t) return 0;
    return (t.reviewDue || 0) + ((t.screenPending && t.screenPending.length) || 0) + ((t.learnQueue && t.learnQueue.length) || 0);
  }
  function gcEstMinutes(n) { return n > 0 ? Math.max(1, Math.ceil(n * 0.5)) : 0; }
  let _gcEntered = false;
  function gcFmtDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    const y = new Date().getFullYear();
    return (d.getFullYear() !== y ? d.getFullYear() + '年' : '') + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function gcSpeak(text, cb) {
    const s = String(text == null ? '' : text).trim();
    if (!s) { if (typeof cb === 'function') cb(); return; }
    try { if (typeof speakAside === 'function') speakAside(s, 'us', cb); else if (typeof cb === 'function') cb(); }
    catch (e) { if (typeof cb === 'function') cb(); }
  }
  /* 学一学自动朗读：进入词卡 / 切词 / 切原句时，自动「先读单词，再读当前原句」。
     开关记忆在 localStorage；手动点喇叭会取消未播完的自动队列，避免两句叠着读。 */
  function gcAutoReadEnabled() {
    try { return localStorage.getItem('ielts.gc.autoread') !== '0'; } catch (e) { return true; }
  }
  let _gcAuto = { token: 0, timer: null, fallback: null, key: '', lastWord: '' };
  function gcAutoCancel() {
    _gcAuto.token++;
    if (_gcAuto.timer) { clearTimeout(_gcAuto.timer); _gcAuto.timer = null; }
    if (_gcAuto.fallback) { clearTimeout(_gcAuto.fallback); _gcAuto.fallback = null; }
  }
  function gcAutoStillOnLearn() {
    try {
      if (!window.APP3 || typeof window.APP3.current !== 'function' || window.APP3.current() !== 'gongci') return false;
      const page = document.querySelector('.gc-page');
      return !!(page && page.getAttribute('data-gc-phase') === 'learn');
    } catch (e) { return false; }
  }
  function gcAutoPlayLearn(word, sentence, speakWord) {
    if (!speakWord && !sentence) return;
    gcAutoCancel();
    const tok = _gcAuto.token;
    const saySentence = () => {
      if (tok !== _gcAuto.token) return;
      if (!gcAutoReadEnabled() || !gcAutoStillOnLearn()) return;
      if (!sentence || sentence.toLowerCase() === String(word || '').toLowerCase()) return;
      _gcAuto.timer = setTimeout(() => {
        _gcAuto.timer = null;
        if (tok !== _gcAuto.token) return;
        if (!gcAutoReadEnabled() || !gcAutoStillOnLearn()) return;
        gcSpeak(sentence);
      }, 280);
    };
    if (speakWord && word) {
      let done = false;
      const onWordDone = () => {
        if (done) return; done = true;
        if (_gcAuto.fallback) { clearTimeout(_gcAuto.fallback); _gcAuto.fallback = null; }
        if (tok !== _gcAuto.token) return;
        saySentence();
      };
      // 兜底：部分浏览器朗读结束回调不触发时，按词长估算后仍尝试接读原句。
      _gcAuto.fallback = setTimeout(onWordDone, Math.max(1500, String(word).length * 170 + 700));
      gcSpeak(word, onWordDone);
    } else {
      saySentence();
    }
  }
  function gcMaybeAutoLearn(today) {
    if (!gcAutoReadEnabled() || !gcAutoStillOnLearn()) return;
    const w = _gc.studyBatch && _gc.studyBatch[_gc.studyIdx];
    if (!w) return;
    const info = gcInfo(w);
    const list = gcTodaySentencesFor(w, today);
    let sentKey = '', sentText = '';
    if (list.length) {
      const idx = Math.max(0, Math.min(_gc.learnSentIdx || 0, list.length - 1));
      const it = list[idx];
      sentKey = 's' + it.s; sentText = it.clean || '';
    } else if (info && info.ex) {
      sentKey = 'ex'; sentText = info.ex;
    }
    const key = w + '|' + sentKey;
    if (key === _gcAuto.key) return;
    const sameWord = _gcAuto.lastWord === w;
    _gcAuto.key = key; _gcAuto.lastWord = w;
    gcAutoPlayLearn(w, sentText, !sameWord);
  }
  function gcAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function gcGuideDismissed() {
    try { return localStorage.getItem('ielts.gc.guide.v4') === '1'; } catch (e) { return false; }
  }
  function gcGuideHtml(phase) {
    if (gcGuideDismissed()) return '';
    if (phase === 'finish' || phase === 'paused' || phase === 'empty') return '';
    return `<section class="gc-guide" aria-label="攻词怎么用">
      <div class="gc-guide-head">
        <span class="gc-guide-title"><i class="ri-lightbulb-flash-line" aria-hidden="true"></i>三步用法</span>
        <button type="button" class="gc-guide-close" data-gc-guide-close aria-label="关闭用法引导">知道了</button>
      </div>
      <ol>
        <li>先刷句，再来攻今天读过的词；默认只考「认义」，不需要打字拼写。</li>
        <li>低价值词默认跳过、不占复习名额，可在右上角「低价值词」单独打开；拼写练习默认关（只对产出词、可跳过、拼错不罚）。</li>
        <li>任何一张卡卡住都可以点「跳过」或「不学这个词」；答对隔 1 / 2 / 4 / 7 / 15 / 30 天复习。</li>
      </ol>
    </section>`;
  }

  function gcFreshSession() {
    return {
      phase: 'auto', // auto | review | screen | spot | learn | cloze | weekly | finish
      workWord: '', currentWord: '', // spotWord etc
      input: '', feedback: null, closeHint: false,
      screenMode: '', screenSource: 'today',
      screenStack: [],
      screenCurrent: '',
      screenReveal: null,
      spotQueue: [], spotWord: '', spotFrom: '', spotSource: '',
      batchPage: 0, batchUnknown: {},
      historyWords: null, historyStats: null, historyResult: null,
      studyBatch: null, studyIdx: 0, learnSentIdx: 0,
      clozeList: null, clozePos: 0,
      weeklyList: null, weeklyPos: 0, weeklyCorrect: 0, weeklyResult: null,
      pauseOpen: false, pauseDays: 5,
      skipNote: '', deferNote: '', undoExcluded: '', excludedOpen: false,
      batchExclude: {}, emptyHint: false,
    };
  }
  let _gc = gcFreshSession();
  let _gcRevealTimer = null;
  function gcScreenRevealCancel() {
    if (_gcRevealTimer) { clearTimeout(_gcRevealTimer); _gcRevealTimer = null; }
    _gc.screenReveal = null;
  }
  function gcScreenRevealDone() {
    if (!_gc.screenReveal) return;
    if (_gcRevealTimer) { clearTimeout(_gcRevealTimer); _gcRevealTimer = null; }
    _gc.screenReveal = null;
    _gc.screenCurrent = '';
    let here = true;
    try {
      if (window.APP3 && typeof window.APP3.current === 'function' && window.APP3.current() !== 'gongci') here = false;
    } catch (e) {}
    if (here) gcRerender();
  }
  function gcResetSession() { gcScreenRevealCancel(); _gc = gcFreshSession(); _gcEntered = false; }
  function gcRerender() {
    const view = document.getElementById('appView');
    if (view) renderGongci(view);
  }
  function gcBlankHtml(text) {
    return String(text || '').split('______')
      .map((x) => esc(x)).join('<span class="gc-blank" aria-label="空格">______</span>');
  }
  function gcNoteHtml(info) {
    let html = '';
    if (info && info.note) {
      const nt = String(info.note);
      const m = nt.match(/^(同义词|词伙|辨析)[:：]/);
      const label = m ? m[1] : '补充';
      const body = m ? nt.slice(m[0].length) : nt;
      html += `<div class="gc-note"><span class="gc-note-label">${esc(label)}</span>${esc(body)}</div>`;
    }
    if (info && info.cmp && typeof renderCompareTable === 'function') {
      try {
        const tbl = renderCompareTable(info.cmp);
        if (tbl) {
          const title = info.cmp.title ? `<p class="gc-cmp-title">${esc(String(info.cmp.title))}</p>` : '';
          html += `<div class="gc-cmp"><span class="gc-note-label">辨析</span>${title}${tbl}</div>`;
        }
      } catch (e) {}
    }
    return html;
  }
  function gcVoiceBtn(extra) {
    const acc = gcAccentLabel();
    return `<button type="button" class="gc-speak" data-gc-speak="${extra || 'word'}" aria-label="朗读发音（${esc(acc)}）" title="按当前口音朗读（${esc(acc)}）"><i class="ri-volume-up-line" aria-hidden="true"></i></button>`;
  }

  function gcExcludedListHtml(today) {
    const list = (today && today.excludedWords) || [];
    if (!list.length) return '';
    return `<details class="gc-excluded-list" data-gc-excluded-list open>
      <summary>已排除 ${list.length} 词（点开可撤销）</summary>
      <div class="gc-excluded-items">${list.map((w) => `<span class="gc-excluded-item">${esc(w)}<button type="button" class="gc-linkbtn" data-gc-include="${esc(w)}">重新加入</button></span>`).join('')}</div>
    </details>`;
  }
  function gcUndoBarHtml() {
    if (!_gc.undoExcluded) return '';
    return `<div class="gc-undo-bar" data-gc-undo-exclude role="status">已将 <b>${esc(_gc.undoExcluded)}</b> 移出攻词（不再出现）<button type="button" class="gc-linkbtn" data-gc-include="${esc(_gc.undoExcluded)}">撤销</button></div>`;
  }
  function gcHeaderHtml(today) {
    const reviewTxt = today.paused
      ? `暂停中 · 剩 ${today.pauseLeftDays} 天`
      : `今日复习 ${today.reviewDone}/${today.reviewTotal}` + (today.reviewDeferred > 0 ? ` · 顺延 ${today.reviewDeferred}` : '') + ((today.reviewSkippedCount || 0) > 0 ? ` · 跳过 ${today.reviewSkippedCount}` : '');
    const screenTxt = `测一测 ${today.screenTestedCount}/${today.screenDen}` + (today.skippedCount > 0 ? ` · 跳过 ${today.skippedCount}` : '')
      + ((today.lowValueCount || 0) > 0 ? ` · 低价值 ${today.lowValueCount}` : '');
    const spellOn = gcSpellingEnabled();
    const lowOn = gcIncludeLowEnabled();
    const pauseEditor = _gc.pauseOpen && !today.paused ? `<div class="gc-pause-editor" data-gc-pause-editor>
        <span>暂停天数</span>
        <button type="button" class="gc-tbtn" data-gc-pause-delta="-1" aria-label="减少暂停天数">−</button>
        <b data-gc-pause-days>${_gc.pauseDays}</b>
        <button type="button" class="gc-tbtn" data-gc-pause-delta="1" aria-label="增加暂停天数">＋</button>
        <button type="button" class="gc-primary" data-gc-pause-confirm>确认暂停 ${_gc.pauseDays} 天</button>
        <button type="button" class="gc-ghost" data-gc-pause-cancel>取消</button>
      </div>` : '';
    const excludedCount = (today.excludedWords || []).length;
    const excludedPanel = _gc.excludedOpen ? `<div class="gc-excluded-panel" data-gc-excluded-panel>${excludedCount ? gcExcludedListHtml(today) : '<p class="gc-hint-soft">还没有排除的词。在任何卡片点「不学这个词」会永久移出攻词，可在这里撤销。</p>'}</div>` : '';
    return `<div class="gc-topline">
      <h1 class="pg-title">攻词</h1>
      <div class="gc-progress" data-gc-progress>
        <span class="gc-pill" data-gc-stat="review">${esc(reviewTxt)}</span>
        <span class="gc-pill" data-gc-stat="screen">${esc(screenTxt)}</span>
      </div>
    </div>
    <div class="gc-subline">
      <span data-gc-stat="today">今日读完 ${today.sentencesDone} 句 · 今日遇到 ${today.totalWords} 词${today.excludedCount ? ` · 已排除 ${today.excludedCount}` : ''}${today.totalWords > 0 ? ` · <b data-gc-due>今天到期 ${gcDueCount(today)} 词，预计 ${gcEstMinutes(gcDueCount(today))} 分钟</b>` : ''}</span>
      <span class="gc-subline-act">
        <button type="button" class="gc-linkbtn gc-spell-toggle${spellOn ? ' on' : ''}" data-gc-spelling-toggle aria-pressed="${spellOn}" title="默认关：只考认义；开启后仅产出词出现拼写题，可跳过，拼错不罚">拼写练习 ${spellOn ? '开' : '关'}</button>
        <button type="button" class="gc-linkbtn gc-low-toggle${lowOn ? ' on' : ''}" data-gc-include-low-toggle aria-pressed="${lowOn}" title="默认关：低价值词（过时实物/罕见术语等）不进复习与学一学；开启后纳入日常队列，不影响已学进度">低价值词 ${lowOn ? '开' : '关'}</button>
        <button type="button" class="gc-linkbtn" data-gc-excluded-toggle aria-expanded="${_gc.excludedOpen}">已排除 ${excludedCount}</button>
        ${(today.paused || today.totalWords === 0 || gcIsDone(today)) ? '' : '<button type="button" class="gc-linkbtn" data-gc-pause-open><i class="ri-pause-circle-line" aria-hidden="true"></i> 暂停</button>'}
      </span>
    </div>
    ${_gc.undoExcluded ? gcUndoBarHtml() : ''}
    ${excludedPanel}
    ${pauseEditor}`;
  }

  function gcPausedHtml(today) {
    return `<section class="gc-card gc-center gc-paused" data-gc-card="paused">
      <span class="gc-step-tag">攻词暂停中</span>
      <h2 class="gc-finish-title">已暂停至 ${esc(gcFmtDate(today.pauseUntil))}</h2>
      <p class="gc-finish-sub">还剩 ${today.pauseLeftDays} 天恢复 · 到期复习整体顺延，不产生复习债。</p>
      <div class="gc-actions">
        <button type="button" class="gc-primary" data-gc-resume>提前恢复</button>
        <button type="button" class="gc-ghost" data-gc-home>回首页</button>
      </div>
    </section>`;
  }

  function gcScreenPending(today) {
    if (_gc.screenSource === 'history') return (_gc.historyWords || []).slice();
    return today ? today.screenPending.slice() : [];
  }
  function gcScreenBarHtml(today, pending) {
    const mode = _gc.screenMode || (pending.length > 100 ? 'batch' : 'one');
    const isHistory = _gc.screenSource === 'history';
    const hist = _gc.historyStats;
    const histTxt = isHistory && hist ? `历史批次 ${(hist.known + hist.unknown)}/${hist.total}` : '';
    const added = !isHistory && today.screenAdded > 0 ? `<span class="gc-added" data-gc-added>新增 ${today.screenAdded} 词</span>` : '';
    const undoDisabled = (!_gc.screenStack || !_gc.screenStack.length) ? ' disabled' : '';
    const mins = Math.max(1, Math.ceil(pending.length * 2 / 60));
    return `<div class="gc-screen-bar">
      <span class="gc-step-tag">测一测${isHistory ? ' · 历史未验证' : ''}</span>
      <div class="gc-mode-switch" role="group" aria-label="测一测模式">
        <button type="button" class="gc-mode-btn${mode === 'one' ? ' on' : ''}" data-gc-mode="one" aria-pressed="${mode === 'one'}">逐个</button>
        <button type="button" class="gc-mode-btn${mode === 'batch' ? ' on' : ''}" data-gc-mode="batch" aria-pressed="${mode === 'batch'}">批量 20</button>
      </div>
      ${mode === 'one' ? `<button type="button" class="gc-ghost gc-undo" data-gc-undo${undoDisabled}>撤销上一步</button>` : ''}
    </div>
    <div class="gc-screen-meta">
      <span data-gc-pending-count>待测 ${pending.length} 词</span>
      <span>约 ${mins} 分钟</span>
      ${today.skippedCount > 0 ? `<span>跳过 ${today.skippedCount}</span>` : ''}
      ${histTxt ? `<span>${esc(histTxt)}</span>` : ''}
      ${added}
    </div>
    ${pending.length > 100 && mode === 'one' ? '<p class="gc-hint-soft">超过 100 词，推荐切到「批量 20」，一次勾不认识的一键入账。</p>' : ''}`;
  }

  function gcScreenRevealHtml(today) {
    const r = _gc.screenReveal || {};
    const w = r.word || '';
    _gc.currentWord = w;
    const info = gcInfo(w);
    const phon = gcUsPhon(info);
    const label = r.kind === 'known' ? '你点了认识' : '你点了不认识';
    return `<section class="gc-card gc-center gc-reveal-card" data-gc-card="screen-reveal" data-gc-reveal-kind="${r.kind === 'known' ? 'known' : 'unknown'}">
      <div class="gc-screen-bar">
        <span class="gc-step-tag">测一测 · 正确答案</span>
        <button type="button" class="gc-ghost gc-undo" data-gc-undo>撤销上一步</button>
      </div>
      <div class="gc-reveal-kind">${label}</div>
      <div class="gc-word">${esc(w)}</div>
      <div class="gc-phon"><span class="gc-ipa">${esc(phon)}</span>${gcVoiceBtn()}</div>
      <div class="gc-reveal-def" data-gc-reveal-def>${esc(info.m || '暂无释义')}</div>
      <div class="gc-reveal-timer" aria-hidden="true"><i></i></div>
      <button type="button" class="gc-reveal-skip" data-gc-reveal-skip>点击任意处继续</button>
    </section>`;
  }

  function gcScreenOneHtml(today, pending) {
    const w = _gc.screenCurrent && pending.indexOf(_gc.screenCurrent) >= 0 ? _gc.screenCurrent : pending[0];
    _gc.screenCurrent = w;
    _gc.currentWord = w;
    const info = gcInfo(w);
    const phon = gcUsPhon(info);
    return `<section class="gc-card gc-center" data-gc-card="screen" data-gc-screen-mode="one">
      ${gcScreenBarHtml(today, pending)}
      ${gcTierBadge(w)}
      <div class="gc-word">${esc(w)}</div>
      <div class="gc-phon"><span class="gc-ipa">${esc(phon)}</span>${gcVoiceBtn()}</div>
      <div class="gc-choices">
        <button type="button" class="gc-choice gc-no" data-gc-screen="unknown"><i class="ri-close-line" aria-hidden="true"></i>不认识 <kbd>← 键</kbd></button>
        <button type="button" class="gc-choice gc-yes" data-gc-screen="known"><i class="ri-check-line" aria-hidden="true"></i>认识 <kbd>→ 键</kbd></button>
      </div>
      <p class="gc-hint-soft">默认只考认义，不要求拼写；认识的词随机抽 10% 立刻验证，点「不认识」的才进入学一学。</p>
      <div class="gc-exits">
        <button type="button" class="gc-ghost gc-skip-btn" data-gc-skip>跳过</button>
        <button type="button" class="gc-ghost gc-exclude-btn" data-gc-exclude>不学这个词</button>
      </div>
    </section>`;
  }

  function gcScreenBatchHtml(today, pending) {
    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(pending.length / pageSize));
    let page = Math.max(0, Math.min(_gc.batchPage || 0, totalPages - 1));
    _gc.batchPage = page;
    const rowsWords = pending.slice(page * pageSize, page * pageSize + pageSize);
    let checkedCount = 0, excludeCount = 0;
    const rows = rowsWords.map((w) => {
      const info = gcInfo(w);
      const checked = !!_gc.batchUnknown[w];
      const excl = !!_gc.batchExclude[w];
      if (checked) checkedCount++;
      if (excl) excludeCount++;
      return `<div class="gc-b-row${checked ? ' is-unknown' : ''}${excl ? ' is-excluded' : ''}" data-gc-batch-row="${esc(w)}">
        <span class="gc-b-main"><b class="gc-b-word">${esc(w)}</b><span class="gc-b-phon">${esc(gcUsPhon(info))}</span>${gcTierBadge(w)}</span>
        <span class="gc-b-marks">
          <label class="gc-b-mark"><input type="checkbox" class="gc-b-check" data-gc-batch-unknown="${esc(w)}"${checked ? ' checked' : ''} aria-label="标记不认识：${esc(w)}"><span>不认识</span></label>
          <label class="gc-b-mark gc-b-mark-excl"><input type="checkbox" class="gc-b-check" data-gc-batch-exclude="${esc(w)}"${excl ? ' checked' : ''} aria-label="不学这个词：${esc(w)}"><span>不学</span></label>
        </span>
      </div>`;
    }).join('');
    const navHtml = totalPages > 1 ? `<div class="gc-batch-nav">
        <button type="button" class="gc-ghost" data-gc-batch-prev${page <= 0 ? ' disabled' : ''}>上一页</button>
        <span data-gc-batch-page>第 ${page + 1}/${totalPages} 页</span>
        <button type="button" class="gc-ghost" data-gc-batch-next${page >= totalPages - 1 ? ' disabled' : ''}>下一页</button>
      </div>` : '';
    return `<section class="gc-card" data-gc-card="screen" data-gc-screen-mode="batch">
      ${gcScreenBarHtml(today, pending)}
      <p class="gc-hint-soft">默认认识，只勾不认识的；想彻底移出攻词的勾「不学」（可撤销）。提交本页一次入账。</p>
      <div class="gc-batch" role="group" aria-label="批量测一测词表">${rows}</div>
      <div class="gc-batch-foot">
        ${navHtml}
        <div class="gc-batch-submit-line">
          <span class="gc-batch-count" data-gc-batch-count aria-live="polite">已勾 ${checkedCount} 个不认识${excludeCount ? ` · ${excludeCount} 个不学` : ''}</span>
          <button type="button" class="gc-primary" data-gc-batch-submit>提交本页（${rowsWords.length} 词）</button>
        </div>
      </div>
    </section>`;
  }

  function gcLearnSentencesHtml(w, today, info, g) {
    const list = gcTodaySentencesFor(w, today);
    if (list.length) {
      if (g && g.leech && list.length > 1) {
        return `<div class="gc-reinforce-list"><div class="gc-reinforce-title">强化卡 · 今日原句 ${list.length} 句</div>${
          list.map((it) => `<div class="gc-sent-item"><button type="button" class="gc-ex gc-sent-text" data-gc-speak="sent" data-gc-sent-id="${it.s}">${esc(it.clean)}</button>
            <button type="button" class="gc-speak" data-gc-speak="sent" data-gc-sent-id="${it.s}" aria-label="朗读原句"><i class="ri-volume-up-line" aria-hidden="true"></i></button>
            ${it.zh ? `<div class="gc-exzh">${esc(it.zh)}</div>` : ''}
            <button type="button" class="gc-ghost gc-jump-btn" data-gc-jump="${it.s}" data-gc-jump-word="${esc(w)}">看原句</button></div>`).join('')
        }</div>`;
      }
      let idx = Math.max(0, Math.min(_gc.learnSentIdx || 0, list.length - 1));
      _gc.learnSentIdx = idx;
      const it = list[idx];
      return `<div class="gc-sent-block">
        <div class="gc-sent-head"><span>今日原句 ${idx + 1}/${list.length}</span>
          ${list.length > 1 ? `<span class="gc-sent-nav"><button type="button" class="gc-ghost" data-gc-sent-prev aria-label="上一句原句">◀</button><button type="button" class="gc-ghost" data-gc-sent-next aria-label="下一句原句">▶</button></span>` : ''}
        </div>
        <div class="gc-ex-wrap"><button type="button" class="gc-ex gc-sent-text" data-gc-speak="sent" data-gc-sent-id="${it.s}">${esc(it.clean)}</button>
          <button type="button" class="gc-speak" data-gc-speak="sent" data-gc-sent-id="${it.s}" aria-label="朗读原句"><i class="ri-volume-up-line" aria-hidden="true"></i></button></div>
        ${it.zh ? `<div class="gc-exzh">${esc(it.zh)}</div>` : ''}
        <button type="button" class="gc-ghost gc-jump-btn" data-gc-jump="${it.s}" data-gc-jump-word="${esc(w)}">看原句</button>
      </div>`;
    }
    if (info && info.ex) {
      return `<div class="gc-ex-wrap"><button type="button" class="gc-ex" data-gc-speak="ex">${esc(info.ex)}</button>
        <button type="button" class="gc-speak" data-gc-speak="ex" aria-label="朗读例句"><i class="ri-volume-up-line" aria-hidden="true"></i></button></div>
      ${info.exZh ? `<div class="gc-exzh">${esc(info.exZh)}</div>` : ''}`;
    }
    return '';
  }

  function gcLearnHtml(today) {
    const w = _gc.studyBatch[_gc.studyIdx];
    _gc.currentWord = w;
    const info = gcInfo(w);
    const phon = gcUsPhon(info);
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const g = st ? window.ShadowPlan.gongciState(st, w) : null;
    const isLast = _gc.studyIdx >= _gc.studyBatch.length - 1;
    const learnTag = `学一学 · ${_gc.studyIdx + 1}/${_gc.studyBatch.length}`;
    const autoOn = gcAutoReadEnabled();
    const skippedOnce = ((today && today.learnSkipOnce) || []).indexOf(w) >= 0;
    let skipNote = '';
    if (_gc.skipNote) {
      skipNote = `<p class="gc-skip-note" data-gc-learn-skip-note>已将 ${esc(_gc.skipNote)} 移到今日队尾；再跳过一次就顺延到明天。</p>`;
    } else if (skippedOnce) {
      skipNote = '<p class="gc-skip-note" data-gc-learn-skip-note>已移到今日队尾；再跳过一次就顺延到明天。</p>';
    }
    return `<section class="gc-card gc-center" data-gc-card="learn">
      <div class="gc-learn-bar">
        <span class="gc-step-tag">${learnTag}</span>
        <button type="button" class="gc-auto-btn${autoOn ? ' on' : ''}" data-gc-autoread aria-pressed="${autoOn}" aria-label="自动朗读单词和原句">
          <i class="ri-volume-up-line" aria-hidden="true"></i>自动朗读 ${autoOn ? '开' : '关'}
        </button>
      </div>
      ${gcTierBadge(w)}
      <button type="button" class="gc-word-btn gc-word" data-gc-speak="word">${esc(w)}</button>
      <div class="gc-phon"><span class="gc-ipa">${esc(phon)}</span>${gcVoiceBtn()}</div>
      ${info.m ? `<div class="gc-def">${esc(info.m)}</div>` : ''}
      ${g && g.leech ? '<div class="gc-leech">连错 3 次 · 强化卡：2 天后再复习，先看词伙 / 辨析 / 原句多例。</div>' : ''}
      ${gcLearnSentencesHtml(w, today, info, g)}
      ${gcNoteHtml(info)}
      ${skipNote}
      <div class="gc-actions"><button type="button" class="gc-primary" data-gc-learn-next>${isLast ? '开始认义验证' : '下一个'}</button></div>
      <div class="gc-exits">
        <button type="button" class="gc-ghost gc-skip-btn" data-gc-learn-skip>跳过</button>
        <button type="button" class="gc-ghost gc-exclude-btn" data-gc-learn-exclude>不学这个词</button>
      </div>
    </section>`;
  }

  function gcQuestionFor(word, today, phase) {
    const info = gcInfo(word);
    if (!gcUseTypingFor(word)) {
      const arr = gcTodaySentencesFor(word, today);
      let sentenceId = null, source = '', zh = '';
      if (arr.length) {
        sentenceId = arr[0].s; source = arr[0].clean || ''; zh = arr[0].zh || '';
      } else {
        const s = gcFindAnySentenceFor(word);
        if (s != null) {
          const raw = (typeof SENT_RAW !== 'undefined' && SENT_RAW[s]) || '';
          sentenceId = s; source = window.ShadowPlan.gongciCleanSentence(raw); zh = gcZhOfSent(s);
        } else {
          source = info.ex || ''; zh = info.exZh || '';
        }
      }
      const chOf = sentenceId != null ? gcChapterOfSent(sentenceId) : null;
      const ctxSense = gcContextSense(word, sentenceId);
      const mq = window.ShadowPlan.gongciMeaningQuestion(word, info,
        (typeof VOCAB !== 'undefined' && VOCAB) ? VOCAB : {}, {
          zh: zh, day: today ? today.day : '', tierOf: gcTierOf,
          contextSense: ctxSense,
          relatedWords: chOf != null ? gcRelatedWordsForChapter(chOf) : [],
          nearWords: chOf != null ? gcNearWordsForSentence(chOf, sentenceId) : [],
          fallbackRelated: chOf == null || gcRelatedWordsForChapter(chOf).length < 12,
        });
      return Object.assign({}, mq, {
        sentenceId: sentenceId, source: source, zh: zh,
        answerMode: mq.mode === 'meaning' ? 'meaning' : 'self',
        reason: mq.reason || '',
      });
    }
    /* 拼写模式（仅设置开启且仅产出词）：沿用原句实际词形挖空。 */
    let s = arrSentenceIdFor(word, today);
    if (s != null) {
      const raw = (typeof SENT_RAW !== 'undefined' && SENT_RAW[s]) || '';
      const q = window.ShadowPlan.gongciClozeSentence(word, raw, gcZhOfSent(s));
      if (q) {
        return Object.assign({}, q, {
          sentenceId: s, source: q.source || window.ShadowPlan.gongciCleanSentence(raw),
          zh: q.zh || gcZhOfSent(s), form: q.form || word, forms: q.forms || [q.form || word],
          answerMode: 'typing',
        });
      }
    }
    const vq = window.ShadowPlan.gongciCloze(word, info);
    const matched = vq.mode === 'cloze' && vq.matched ? vq.matched : word;
    return {
      mode: vq.mode, text: vq.text, source: vq.source || info.ex || '',
      form: matched, forms: [matched], zh: info.exZh || '', sentenceId: null,
      answerMode: 'typing',
    };
  }
  function arrSentenceIdFor(word, today) {
    const arr = gcTodaySentencesFor(word, today);
    if (arr.length) return arr[0].s;
    return gcFindAnySentenceFor(word);
  }

  function gcCurrentClozeWord() {
    if (_gc.feedback && _gc.feedback.word) return _gc.feedback.word;
    const phase = _gc.phase;
    if (phase === 'review') return _gc.workWord || '';
    if (phase === 'cloze') return (_gc.clozeList && _gc.clozeList[_gc.clozePos]) || '';
    if (phase === 'weekly') return (_gc.weeklyList && _gc.weeklyList[_gc.weeklyPos]) || '';
    if (phase === 'spot') return _gc.spotWord || '';
    return _gc.currentWord || '';
  }

  function gcFeedbackHtml(fb, today, phase) {
    const info = gcInfo(fb.word);
    const phon = gcUsPhon(info);
    const q = fb.question || {};
    const senseTxt = (q && (q.senseFull || (q.sense && q.sense.full))) ? (q.senseFull || q.sense.full) : (info.m || '');
    let nextLabel = '继续';
    if (phase === 'review') nextLabel = (today && today.reviewDue > 0) ? '下一题' : '继续';
    else if (phase === 'cloze') nextLabel = (_gc.clozePos + 1 < (_gc.clozeList ? _gc.clozeList.length : 0)) ? '下一题' : '完成';
    else if (phase === 'weekly') nextLabel = (_gc.weeklyPos + 1 < (_gc.weeklyList ? _gc.weeklyList.length : 0)) ? '下一题' : '完成';
    else if (phase === 'spot') nextLabel = (_gc.spotQueue && _gc.spotQueue.length > 1) ? '继续抽查' : '继续测一测';
    let title = fb.ok ? '答对了' : '正确答案';
    if (fb.spellingMiss) title = '拼写没对上（不记错）';
    else if (phase === 'spot') title = fb.ok ? '抽查通过' : '抽查没通过 · 已记为不认识';
    let extra = '';
    if (fb.spellingMiss) {
      const correctSpell = fb.correctSpelling || q.form || fb.word;
      extra += `<div class="gc-def">正确拼写：<b data-gc-correct-spelling>${esc(correctSpell)}</b>${q.zh ? ` · ${esc(q.zh)}` : ''}</div>`;
      extra += '<div class="gc-fb-note">只提示正确拼法：不记不认识、不罚间隔、不影响真认识率；本词算跳过。</div>';
      if (q.source) {
        extra += `<div class="gc-fb-sent"><button type="button" class="gc-ex" data-gc-speak="sentence">${esc(q.source)}</button></div>`;
      }
    } else if (!fb.ok) {
      extra += `<div class="gc-def">${esc(senseTxt)}</div>`;
      if (q.answerMode === 'typing' && q.form && String(q.form).toLowerCase() !== String(fb.word).toLowerCase()) {
        extra += `<div class="gc-fb-note">原句形式：${esc(q.form)}</div>`;
      }
      const noteTxt = phase === 'weekly'
        ? '周留存复测只作度量，不影响复习间隔'
        : (phase === 'spot' ? '已记为不认识，稍后进入学一学' : '已记下，1 天后再复习');
      extra += `<div class="gc-fb-note">${noteTxt}</div>`;
      if (fb.leech && phase !== 'weekly') {
        extra += `<div class="gc-leech">连错 3 次 · 强化卡：已降频为 2 天后再复习，先看词伙 / 辨析 / 原句。</div>${gcNoteHtml(info)}`;
      }
      if (q.source) {
        extra += `<div class="gc-fb-sent"><button type="button" class="gc-ex" data-gc-speak="sentence">${esc(q.source)}</button></div>`;
      }
    } else {
      extra += `<div class="gc-def">${esc(senseTxt)}</div>`;
      if (phase === 'spot') {
        extra += '<div class="gc-fb-note">抽查通过，计入「已验证认识」；只确认本次认识，不额外跳级推进间隔。</div>';
      } else if (phase === 'weekly') {
        extra += '<div class="gc-fb-note">周留存复测只作度量，不影响复习间隔。</div>';
      } else if (q.source) {
        extra += `<div class="gc-fb-sent"><button type="button" class="gc-ex" data-gc-speak="sentence">${esc(q.source)}</button></div>`;
      }
    }
    const jumpBtn = q.sentenceId != null ? `<button type="button" class="gc-ghost" data-gc-jump="${q.sentenceId}" data-gc-jump-word="${esc(fb.word)}">看原句</button>` : '';
    const appealBtn = (!fb.ok && !fb.spellingMiss && phase !== 'weekly' && phase !== 'spot')
      ? '<button type="button" class="gc-ghost" data-gc-appeal title="手滑点错了？记为认识，但不推进间隔">我其实会</button>' : '';
    return `<div class="gc-feedback ${fb.ok ? 'ok' : 'bad'}" data-gc-feedback="${fb.ok ? 'ok' : 'bad'}${fb.spellingMiss ? ' spelling-miss' : ''}">
      <div class="gc-fb-title">${title}</div>
      <div class="gc-fb-word">${esc(fb.word)} ${gcTierBadge(fb.word)}</div>
      <div class="gc-phon"><span class="gc-ipa">${esc(phon)}</span>${gcVoiceBtn()}</div>
      ${extra}
      <div class="gc-actions">${appealBtn}${jumpBtn}<button type="button" class="gc-primary" data-gc-next>${nextLabel}</button></div>
    </div>`;
  }

  function gcExitButtonsHtml(skipLabel) {
    return `<div class="gc-exits">
      <button type="button" class="gc-ghost gc-skip-btn" data-gc-skip>${esc(skipLabel || '跳过')}</button>
      <button type="button" class="gc-ghost gc-exclude-btn" data-gc-exclude>不学这个词</button>
    </div>`;
  }

  function gcClozeCardHtml(phase, today, word) {
    const q = (_gc.feedback && _gc.feedback.question) || gcQuestionFor(word, today, phase);
    const typing = q.answerMode === 'typing';
    let tag = typing ? '拼写练习' : '认义验证';
    if (phase === 'review') {
      const rn = today && today.reviewTotal > 0 ? ` · ${Math.min(today.reviewDone + 1, today.reviewTotal)}/${today.reviewTotal}` : '';
      tag = (typing ? '复习到期词 · 拼写' : '复习到期词 · 认义') + rn;
    } else if (phase === 'weekly') {
      const wn = _gc.weeklyList && _gc.weeklyList.length ? ` · ${Math.min(_gc.weeklyPos + 1, _gc.weeklyList.length)}/${_gc.weeklyList.length}` : '';
      tag = (typing ? '周留存复测 · 拼写' : '周留存复测 · 认义') + wn;
    } else if (phase === 'spot') tag = (typing ? '抽查 · 拼写（10%）' : '抽查 · 认义（10%）');
    else if (phase === 'cloze' && _gc.clozeList && _gc.clozeList.length) {
      tag = (typing ? '拼写练习' : '认义验证') + ` · ${Math.min(_gc.clozePos + 1, _gc.clozeList.length)}/${_gc.clozeList.length}`;
    }
    let body;
    if (_gc.feedback) {
      body = gcFeedbackHtml(_gc.feedback, today, phase);
    } else if (q.answerMode === 'meaning') {
      const opts = (q.options || []).map((op, i) =>
        `<button type="button" class="gc-option" data-gc-meaning-opt="${i}">${esc(op.text)}</button>`).join('');
      body = `<p class="gc-hint-soft">${phase === 'spot' ? '抽查：' : ''}选一个最贴合原句的意思（不要求拼写）</p>
        <div class="gc-quiz-vocab">${gcTierBadge(word)}<div class="gc-word">${esc(word)}</div>
          <div class="gc-phon"><span class="gc-ipa">${esc(gcUsPhon(gcInfo(word)))}</span>${gcVoiceBtn()}</div></div>
        ${q.source ? `<p class="gc-quiz-sent" data-gc-quiz-sent>${esc(q.source)}</p>` : ''}
        <div class="gc-options" role="group" aria-label="选择正确释义">${opts}</div>
        ${gcExitButtonsHtml('跳过')}`;
    } else if (q.answerMode === 'self') {
      body = `<p class="gc-hint-soft">选项不足，已降级为看原句自评：认识 / 不认识（不要求拼写）</p>
        <div class="gc-quiz-vocab">${gcTierBadge(word)}<div class="gc-word">${esc(word)}</div>
          <div class="gc-phon"><span class="gc-ipa">${esc(gcUsPhon(gcInfo(word)))}</span>${gcVoiceBtn()}</div></div>
        ${q.source ? `<p class="gc-quiz-sent" data-gc-quiz-sent>${esc(q.source)}</p>` : ''}
        <div class="gc-choices">
          <button type="button" class="gc-choice gc-no" data-gc-self="unknown"><i class="ri-close-line" aria-hidden="true"></i>不认识</button>
          <button type="button" class="gc-choice gc-yes" data-gc-self="known"><i class="ri-check-line" aria-hidden="true"></i>认识</button>
        </div>
        ${gcExitButtonsHtml('跳过')}`;
    } else {
      let qHtml = '';
      if (q.mode === 'cloze') {
        qHtml = `<p class="gc-cloze-sent">${gcBlankHtml(q.text)}</p>${q.zh ? `<p class="gc-cloze-zh">${esc(q.zh)}</p>` : ''}`;
      } else {
        qHtml = `<p class="gc-cloze-meaning">${esc(q.text)}</p><p class="gc-cloze-zh">中文释义 → 输入英文</p>`;
      }
      const quizVocab = `<div class="gc-quiz-vocab">${gcTierBadge(word)}${phase === 'spot' ? `<div class="gc-word">${esc(word)}</div><div class="gc-phon"><span class="gc-ipa">${esc(gcUsPhon(gcInfo(word)))}</span>${gcVoiceBtn()}</div>` : ''}</div>`;
      body = `${quizVocab}${phase === 'spot' ? '<p class="gc-hint-soft">抽查拼写：只对产出词且你已打开拼写练习；拼错只提示正确拼法，不记不认识、不罚间隔。</p>' : ''}${qHtml}
        <form id="gcForm" class="gc-form" autocomplete="off">
          <input id="gcInput" class="gc-input" type="text" name="answer" value="${gcAttr(_gc.input || '')}"
            placeholder="输入英文" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="输入英文答案">
          <button class="gc-primary" type="submit">提交</button>
          <p id="gcCloseHint" class="gc-hint"${_gc.closeHint ? '' : ' hidden'}>拼写差一点，再试一次</p>
          <p id="gcEmptyHint" class="gc-hint" data-gc-empty-hint${_gc.emptyHint ? '' : ' hidden'}>请先输入拼写再提交；不知道可以直接点「跳过拼写」（不记错）</p>
        </form>
        ${gcExitButtonsHtml('跳过拼写')}`;
    }
    return `<section class="gc-card" data-gc-card="${phase}" data-gc-answer-mode="${esc(q.answerMode || 'meaning')}">
      <span class="gc-step-tag">${tag}</span>
      ${body}
    </section>`;
  }

  function gcLegacyNoteHtml() {
    try {
      const evs = (typeof TASK !== 'undefined' && TASK.events) ? TASK.events() : [];
      const audit = window.ShadowPlan.gongciLegacyAudit(evs);
      if (!audit || !audit.corrected || !audit.corrected.length) return '';
      const list = audit.corrected.slice(0, 12).join('、') + (audit.corrected.length > 12 ? '…' : '');
      return `<div class="gc-legacy-note" data-gc-legacy-note>已自动纠偏历史拼写误判 <b>${audit.corrected.length}</b> 词：${esc(list)}（原事件保留，已转为待认义复测，不再污染真认识率和薄弱队列）。</div>`;
    } catch (e) { return ''; }
  }
  function gcLowRemovedList(today) {
    const seen = {}, out = [];
    (today.lowValueAutoRemoved || []).concat(today.lowValueWords || []).forEach((w) => {
      if (!seen[w]) { seen[w] = 1; out.push(w); }
    });
    return out;
  }
  function gcRetireLow() {
    const today = gcTodayInfo();
    if (!today) return;
    const list = (today.lowValueAutoRemoved || []).slice();
    if (!list.length) return;
    try {
      if (typeof TASK !== 'undefined' && TASK.gongciPushMany) {
        TASK.gongciPushMany(list.map((w) => ({ type: 'gongci_exclude', w: w, kind: 'low-retire' })));
      }
    } catch (e) {}
    if (list.length) _gc.undoExcluded = list[0];
    gcRerender();
  }
  function gcLowRemovedHtml(today) {
    const lowRemoved = gcLowRemovedList(today);
    const lowAuto = today.lowValueAutoRemoved || [];
    return lowRemoved.length
      ? `<div class="gc-low-removed" data-gc-low-removed>低价值词已默认跳过、不进学一学与明日复习、不占复习名额：<b>${esc(lowRemoved.join('、'))}</b>${lowAuto.length ? ` <button type="button" class="gc-ghost" data-gc-retire-low>一键退役已学低价值词（${lowAuto.length}）</button>` : ''}</div>`
      : '';
  }

  function gcFinishHtml(today) {
    const rateTxt = today.trueRate == null ? '—' : Math.round(today.trueRate * 100) + '%';
    const skipBreak = `已验证 ${today.skippedKnown.length} · 保温中 ${today.skippedBaowen.length} · 到期顺延 ${today.skippedDeferred.length} · 手动跳过 ${today.skippedUser.length}`;
    const nextTxt = today.dueTomorrow > 0 ? ('明天（' + today.dueTomorrow + ' 个）') : gcFmtDate(today.nextDue);
    let weeklyHtml = '';
    let weeklyList = [];
    try {
      const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
      if (st && window.ShadowPlan && window.ShadowPlan.gongciWeekly) {
        weeklyList = window.ShadowPlan.gongciWeekly(st, { now: Date.now(), boundaryHour: GC_DAY_BOUNDARY, tierOf: gcTierOf, includeLow: gcIncludeLowEnabled() });
      }
    } catch (e) {}
    if (_gc.weeklyResult) {
      weeklyHtml += `<div class="gc-weekly-result">本周周测：答对 ${_gc.weeklyResult.correct}/${_gc.weeklyResult.total}（只作留存度量，不影响复习间隔）</div>`;
    }
    if (weeklyList.length) {
      weeklyHtml += `<button type="button" class="gc-ghost" data-gc-weekly>周留存复测（${weeklyList.length} 词）</button>`;
    }
    let histHtml = '';
    if (_gc.historyResult) {
      histHtml += `<div class="gc-history-result">上一批历史词：测 ${_gc.historyResult.total} · 认识 ${_gc.historyResult.known}</div>`;
    }
    if (today.historyUnverifiedCount > 0) {
      histHtml += `<button type="button" class="gc-ghost" data-gc-history>测历史未验证词（每批 20 · 还有 ${today.historyUnverifiedCount} 个）</button>`;
    }
    const lowRemovedHtml = gcLowRemovedHtml(today);
    const skipIncompleteWords = today.skippedIncomplete || [];
    const skipIncompleteHtml = `<div class="gc-skip-incomplete" data-gc-skipped-incomplete>跳过 ${skipIncompleteWords.length} 个，未完成${skipIncompleteWords.length ? `：${esc(skipIncompleteWords.join('、'))}（明天会再出现）` : ''}</div>`;
    const deferred = [
      today.reviewDeferred > 0 ? `<div class="gc-deferred">还有 ${today.reviewDeferred} 个到期词顺延到明天（每日复习封顶 30）。</div>` : '',
      today.learnDeferred > 0 ? `<div class="gc-deferred">还有 ${today.learnDeferred} 个不认识 / 跳过顺延到明天（今日学上限 40）。</div>` : '',
    ].join('');
    const excludedHtml = gcExcludedListHtml(today);
    const conquered = (today.screenKnownCount || 0) + (today.learnDone || 0);
    const tomorrowDue = today.dueTomorrow || 0;
    const allClear = gcIsDone(today);
    return `<section class="gc-card gc-center gc-finish" data-gc-card="finish">
      <div class="gc-finish-badge" aria-hidden="true"><i class="ri-check-double-line"></i></div>
      <h2 class="gc-finish-title">今天完成了</h2>
      <p class="gc-finish-sub" data-gc-finish-summary><b>今天攻下 ${conquered} 词</b> · <b>明天复习 ${tomorrowDue} 词</b></p>
      ${allClear ? '<p class="gc-finish-clear" data-gc-clear>今天到期的词已全部清完 ✓</p>' : ''}
      <div class="gc-finish-hero">
        <span class="gc-hero-label">真认识率（认义）</span>
        <b class="gc-hero-rate" data-gc-sum="rate">${rateTxt}</b>
        <span class="gc-hero-sub">${today.screenTestedCount > 0 ? `实测 ${today.screenTestedCount} 词里认识 ${today.screenKnownCount} 个（分母只算实测认义词，不含低价值/已排除/跳过）` : '今天还没有实测词'}</span>
      </div>
      <div class="gc-summary">
        <div class="gc-sum-item"><b data-gc-sum="sentences">${today.sentencesDone}</b><span>今日刷句</span></div>
        <div class="gc-sum-item"><b data-gc-sum="total">${today.totalWords}</b><span>今日遇到词</span></div>
        <div class="gc-sum-item"><b data-gc-sum="conquered">${conquered}</b><span>今天攻下</span></div>
        <div class="gc-sum-item"><b data-gc-sum="due-tomorrow" data-gc-sum-tomorrow>${tomorrowDue}</b><span>明天复习</span></div>
        <div class="gc-sum-item"><b data-gc-sum="tested">${today.screenTestedCount}</b><span>实测数</span></div>
        <div class="gc-sum-item"><b data-gc-sum="skipped">${today.skippedCount}</b><span>跳过数</span></div>
        <div class="gc-sum-item"><b data-gc-sum="low">${today.lowValueCount}</b><span>低价值数</span></div>
        <div class="gc-sum-item"><b data-gc-sum="excluded">${today.excludedCount}</b><span>已排除数</span></div>
      </div>
      <div class="gc-finish-breakdown" data-gc-breakdown>
        <span>今日遇到 ${today.totalWords} 词（含重复出现的同一词只计一次）= 实测 <b data-gc-bd="tested">${today.screenTestedCount}</b> + 跳过 <b data-gc-bd="skipped">${today.skippedCount}</b> + 低价值 <b data-gc-bd="low">${today.lowValueCount}</b> + 已排除 <b data-gc-bd="excluded">${today.excludedCount}</b></span>
        <span class="gc-breakdown-detail">实测构成：认识 <b data-gc-bd="known">${today.screenKnownCount}</b> · 不认识 <b data-gc-bd="unknown">${today.screenUnknownCount}</b></span>
        <span class="gc-breakdown-detail">跳过构成：${skipBreak}</span>
        ${skipIncompleteHtml}
        <span>真认识率分母只算实测认义 ${today.screenTestedCount} 词（不含低价值、已排除、跳过）</span>
      </div>
      ${lowRemovedHtml}
      ${deferred}
      ${gcLegacyNoteHtml()}
      <div class="gc-nextdue">下次复习：<b data-gc-nextdue>${esc(nextTxt)}</b></div>
      ${gcExcludedListHtml(today)}
      ${weeklyHtml || histHtml ? `<div class="gc-extra-actions">${weeklyHtml}${histHtml}</div>` : ''}
      <div class="gc-finish-actions">
        <div class="gc-finish-main-actions">
          <button type="button" class="gc-primary" data-gc-home>回首页</button>
          <button type="button" class="gc-ghost" data-gc-brush>去刷句</button>
        </div>
        <div class="gc-finish-export-actions">
          <button type="button" class="gc-ghost" data-gc-export="csv"><i class="ri-download-2-line" aria-hidden="true"></i>导出 CSV</button>
          <button type="button" class="gc-ghost" data-gc-export="anki"><i class="ri-download-2-line" aria-hidden="true"></i>导出 Anki</button>
        </div>
      </div>
    </section>`;
  }

  function gcEmptyHtml(today) {
    let histHtml = '';
    if (_gc.historyResult) histHtml += `<div class="gc-history-result">上一批历史词：测 ${_gc.historyResult.total} · 认识 ${_gc.historyResult.known}</div>`;
    if (today.historyUnverifiedCount > 0) {
      histHtml += `<button type="button" class="gc-ghost" data-gc-history>测历史未验证词（每批 20 · 共 ${today.historyUnverifiedCount} 个）</button>`;
    }
    return `<section class="gc-card gc-center gc-finish" data-gc-card="empty">
      <div class="gc-finish-badge" aria-hidden="true"><i class="ri-book-open-line"></i></div>
      <h2 class="gc-finish-title">今天还没有读到句子</h2>
      <p class="gc-finish-sub">先刷句再攻词效果更好。当前可先处理到期复习或历史未验证词，不阻拦你。</p>
      ${gcLegacyNoteHtml()}
      ${gcLowRemovedHtml(today)}
      ${gcExcludedListHtml(today)}
      ${histHtml}
      <div class="gc-actions gc-finish-actions">
        <button type="button" class="gc-primary" data-gc-brush>去刷句</button>
        <button type="button" class="gc-ghost" data-gc-home>回首页</button>
      </div>
    </section>`;
  }

  function gcRenderFinish(today) {
    if (!today.totalWords && today.reviewDone === 0 && today.reviewAllDue === 0 && !today.sentencesDone && today.correct === 0) {
      return gcEmptyHtml(today);
    }
    return gcFinishHtml(today);
  }

  function gcResolvePhase(today) {
    let phase = _gc.phase;
    if (phase === 'screen' && _gc.screenSource === 'history') {
      if ((!_gc.historyWords || !_gc.historyWords.length) && !_gc.spotQueue.length && !_gc.feedback) {
        if (_gc.historyStats) _gc.historyResult = { total: _gc.historyStats.total, known: _gc.historyStats.known, unknown: _gc.historyStats.unknown };
        _gc.screenSource = 'today'; _gc.historyWords = null;
        phase = 'auto';
      }
    }
    if (phase === 'review' && !_gc.feedback && today.reviewDue === 0) phase = 'auto';
    if (phase === 'cloze' && !_gc.feedback && (!_gc.clozeList || _gc.clozePos >= _gc.clozeList.length)) phase = 'auto';
    if (phase === 'weekly' && !_gc.feedback && (!_gc.weeklyList || _gc.weeklyPos >= _gc.weeklyList.length)) phase = 'auto';
    if (phase === 'learn' && (!_gc.studyBatch || _gc.studyIdx >= _gc.studyBatch.length)) phase = 'auto';
    if (phase === 'spot' && !_gc.feedback && !_gc.spotWord && (!_gc.spotQueue || !_gc.spotQueue.length)) phase = 'auto';
    if ((phase === 'screen' || phase === 'auto') && _gc.screenSource === 'history' &&
        _gc.historyWords && _gc.historyWords.length && !_gc.feedback) {
      phase = 'screen';
      _gc.phase = 'screen';
      return phase;
    }
    if (phase === 'screen' && !gcScreenPending(today).length) phase = 'auto';
    if (phase === 'finish') {
      if (today.reviewDue > 0 || today.screenPending.length > 0 || today.learnQueue.length > 0) phase = 'auto';
    }
    if (phase === 'auto') {
      if (today.reviewDue > 0) {
        phase = 'review'; _gc.feedback = null; _gc.input = ''; _gc.closeHint = false;
      } else if (today.screenPending.length > 0) {
        phase = 'screen';
        if (_gc.screenSource !== 'history' || !(_gc.historyWords && _gc.historyWords.length)) _gc.screenSource = 'today';
        if (!_gc.screenMode) _gc.screenMode = today.screenPending.length > 100 ? 'batch' : 'one';
        _gc.screenCurrent = '';
      } else if (today.learnQueue.length > 0) {
        phase = 'learn';
        _gc.studyBatch = today.learnQueue.slice(); _gc.studyIdx = 0; _gc.learnSentIdx = 0;
        _gc.feedback = null; _gc.input = ''; _gc.closeHint = false;
      } else {
        phase = 'finish';
      }
    }
    if (phase === 'screen') {
      const pending = gcScreenPending(today);
      if (!_gc.screenMode) _gc.screenMode = pending.length > 100 ? 'batch' : 'one';
    }
    _gc.phase = phase;
    return phase;
  }

  function renderGongci(view) {
    if (typeof dataReady === 'undefined' || !dataReady) { view.innerHTML = loadingHtml('gongci'); return; }
    if (!window.ShadowPlan || typeof window.ShadowPlan.gongciToday !== 'function' ||
        typeof window.ShadowPlan.gongciCheckWord !== 'function' || typeof window.ShadowPlan.gongciTiers !== 'function') {
      view.innerHTML = '<div class="st-empty-start"><h1>攻词模式还没加载完整</h1>'
        + '<p>页面脚本混到了旧缓存，点一下重新加载即可。</p>'
        + '<button class="st-open-me" type="button" data-gc-reload>重新加载</button></div>';
      const rb = view.querySelector('[data-gc-reload]');
      if (rb) rb.addEventListener('click', () => location.reload());
      return;
    }
    const today = gcTodayInfo();
    if (!today) { view.innerHTML = loadingHtml('gongci'); return; }
    if (today.paused) {
      gcAutoCancel(); gcScreenRevealCancel();
      view.innerHTML = `<div class="gc-page" data-gc-phase="paused">${gcHeaderHtml(today)}${gcPausedHtml(today)}</div>`;
      gcBindEvents(view, 'paused', today);
      return;
    }
    /* 2026-12-18：进页先给确认屏，禁止进页即答题 / 方向键误触直接提交。今日无到期词时直接进正常态（空态/完成页）。 */
    if (!_gcEntered && today.totalWords === 0 && gcDueCount(today) === 0) _gcEntered = true;
    if (!_gcEntered) {
      const dueN = gcDueCount(today);
      const estM = gcEstMinutes(dueN);
      const dueBreak = `待复习 ${today.reviewDue || 0} · 待测一测 ${(today.screenPending || []).length} · 待学 ${(today.learnQueue || []).length}`;
      view.innerHTML = `<div class="gc-page" data-gc-phase="confirm">${gcHeaderHtml(today)}<section class="gc-card gc-center gc-confirm" data-gc-card="confirm">
        <div class="gc-finish-badge" aria-hidden="true"><i class="ri-sword-line"></i></div>
        <h2 class="gc-finish-title">开始今日攻词（共 ${dueN} 词）</h2>
        <p class="gc-finish-sub">今天到期 ${dueN} 词，预计 ${estM} 分钟</p>
        <p class="gc-hint-soft" data-gc-confirm-break>${esc(dueBreak)}</p>
        <div class="gc-actions">
          <button type="button" class="gc-primary" data-gc-start>开始今日攻词（共 ${dueN} 词）</button>
          <button type="button" class="gc-ghost" data-gc-home>先回首页</button>
        </div>
      </section></div>`;
      gcBindEvents(view, 'confirm', today);
      return;
    }
    if (_gc.screenReveal) {
      const card = gcScreenRevealHtml(today);
      const src = _gc.screenReveal.source || _gc.screenSource || 'today';
      view.innerHTML = `<div class="gc-page" data-gc-phase="screen" data-gc-screen-source="${esc(src)}" data-gc-reveal="1">${gcHeaderHtml(today)}${card}</div>`;
      gcBindEvents(view, 'screen', today);
      return;
    }
    const phase = gcResolvePhase(today);
    if (phase !== 'learn') gcAutoCancel();
    let card = '';
    if (phase === 'review') {
      const word = (_gc.feedback && _gc.feedback.word) || today.reviewQueue[0] || '';
      if (!word) { _gc.phase = 'auto'; renderGongci(view); return; }
      _gc.workWord = word; _gc.currentWord = word;
      card = gcClozeCardHtml('review', today, word);
    } else if (phase === 'screen') {
      const pending = gcScreenPending(today);
      if (!pending.length) { _gc.phase = 'auto'; renderGongci(view); return; }
      const mode = _gc.screenMode || (pending.length > 100 ? 'batch' : 'one');
      _gc.screenMode = mode;
      card = mode === 'batch' ? gcScreenBatchHtml(today, pending) : gcScreenOneHtml(today, pending);
    } else if (phase === 'spot') {
      const word = (_gc.feedback && _gc.feedback.word) || _gc.spotWord || (_gc.spotQueue && _gc.spotQueue[0]) || '';
      if (!word) { _gc.phase = 'auto'; renderGongci(view); return; }
      _gc.spotWord = word; _gc.currentWord = word;
      card = gcClozeCardHtml('spot', today, word);
    } else if (phase === 'learn') {
      if (!_gc.studyBatch || !_gc.studyBatch.length) { _gc.phase = 'auto'; renderGongci(view); return; }
      card = gcLearnHtml(today);
    } else if (phase === 'cloze') {
      const word = (_gc.feedback && _gc.feedback.word) || (_gc.clozeList && _gc.clozeList[_gc.clozePos]) || '';
      if (!word) { _gc.phase = 'auto'; renderGongci(view); return; }
      _gc.currentWord = word;
      card = gcClozeCardHtml('cloze', today, word);
    } else if (phase === 'weekly') {
      const word = (_gc.feedback && _gc.feedback.word) || (_gc.weeklyList && _gc.weeklyList[_gc.weeklyPos]) || '';
      if (!word) { _gc.phase = 'auto'; renderGongci(view); return; }
      _gc.currentWord = word;
      card = gcClozeCardHtml('weekly', today, word);
    } else if (phase === 'finish') {
      card = gcRenderFinish(today);
    }
    view.innerHTML = `<div class="gc-page" data-gc-phase="${phase}" data-gc-screen-source="${esc(_gc.screenSource || 'today')}">${gcHeaderHtml(today)}${gcGuideHtml(phase)}${card}</div>`;
    gcBindEvents(view, phase, today);
    if (phase === 'learn') gcMaybeAutoLearn(today);
  }

  function gcSubmit() {
    const phase = _gc.phase;
    const word = gcCurrentClozeWord();
    if (!word) return;
    const inputEl = document.getElementById('gcInput');
    const raw = inputEl ? inputEl.value : (_gc.input || '');
    if (!String(raw || '').trim()) {
      _gc.emptyHint = true; _gc.closeHint = false; _gc.input = '';
      gcRerender();
      return;
    }
    const q = gcQuestionFor(word, gcTodayInfo(), phase);
    const res = window.ShadowPlan.gongciCheckWord(word, q.forms || q.form || word, raw);
    if (res.empty) { _gc.emptyHint = true; gcRerender(); return; }
    if (!res.ok && res.close && !_gc.closeHint) {
      _gc.input = raw; _gc.closeHint = true; _gc.emptyHint = false; gcRerender(); return;
    }
    _gc.emptyHint = false;
    if (!res.ok) {
      gcRecordTypingMiss(phase, word, q, raw);
      return;
    }
    const ok = true;
    let leech = false;
    try {
      if (typeof TASK !== 'undefined' && TASK.gongciPush) {
        if (phase === 'spot') {
          TASK.gongciPush('screen_known', word, { kind: 'spot_pass', mode: 'typing' });
          if (_gc.spotSource === 'history') gcRemoveHistoryWord(word, true);
        } else {
          const kind = phase === 'review' ? 'review' : (phase === 'weekly' ? 'weekly' : 'learn');
          TASK.gongciPush('cloze_correct', word, { kind: kind, mode: 'typing' });
        }
      }
      if (typeof TASK !== 'undefined' && TASK.state) {
        const st = TASK.state();
        const g = st && window.ShadowPlan.gongciState ? window.ShadowPlan.gongciState(st, word) : null;
        leech = !!(g && g.leech);
      }
    } catch (e) {}
    if (phase === 'weekly') _gc.weeklyCorrect += 1;
    _gc.input = '';
    _gc.feedback = { ok: ok, word: word, question: q, phase: phase, leech: leech };
    gcRerender();
  }

  /* 拼写没对上：不记不认识、不罚间隔、不影响真认识率；只按「跳过」语义记一条 gongci_skip 方便流转。 */
  function gcRecordTypingMiss(phase, word, q, raw) {
    const kind = phase === 'review' ? 'review' : (phase === 'weekly' ? 'weekly' : (phase === 'spot' ? 'spot' : 'cloze'));
    try {
      if (typeof TASK !== 'undefined' && TASK.gongciPush) {
        TASK.gongciPush('gongci_skip', word, { kind: kind, spelling: 1, mode: 'typing' });
      }
    } catch (e) {}
    if (phase === 'spot' && _gc.spotSource === 'history') gcDropHistoryWord(word);
    _gc.input = raw || '';
    _gc.closeHint = false; _gc.emptyHint = false;
    _gc.feedback = { ok: false, spellingMiss: true, word: word, question: q, phase: phase,
                     correctSpelling: q.form || word };
    try { gcSpeak(q.form || word); } catch (e) {}
    gcRerender();
  }

  function gcMeaningAnswer(correct) {
    const phase = _gc.phase;
    const word = gcCurrentClozeWord();
    if (!word) return;
    const q = gcQuestionFor(word, gcTodayInfo(), phase);
    const mode = q.answerMode === 'self' ? 'self' : 'meaning';
    let leech = false;
    try {
      if (typeof TASK !== 'undefined' && TASK.gongciPush) {
        if (phase === 'spot') {
          TASK.gongciPush(correct ? 'screen_known' : 'screen_unknown', word,
            { kind: correct ? 'spot_pass' : 'spot_fail', mode: mode });
          if (_gc.spotSource === 'history') gcRemoveHistoryWord(word, correct);
        } else {
          const kind = phase === 'review' ? 'review' : (phase === 'weekly' ? 'weekly' : 'learn');
          TASK.gongciPush(correct ? 'cloze_correct' : 'cloze_wrong', word,
            { kind: kind, mode: mode });
        }
      }
      if (typeof TASK !== 'undefined' && TASK.state) {
        const st = TASK.state();
        const g = st && window.ShadowPlan.gongciState ? window.ShadowPlan.gongciState(st, word) : null;
        leech = !!(g && g.leech);
      }
    } catch (e) {}
    if (phase === 'review') {
      /* 「最近查过」队列：答对即从待复习里移除；答错顺延到明天（与攻词 1 天后复习一致） */
      try {
        const rq = lrwRead();
        if (rq[word]) {
          if (correct) delete rq[word];
          else {
            const d = new Date(); d.setDate(d.getDate() + 1);
            rq[word] = Object.assign({}, rq[word], {
              due: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
              wrong: (rq[word].wrong || 0) + 1,
            });
          }
          lrwWrite(rq);
        }
      } catch (e) {}
    }
    if (phase === 'weekly' && correct) _gc.weeklyCorrect += 1;
    _gc.input = '';
    _gc.feedback = { ok: !!correct, word: word, question: q, phase: phase, leech: leech };
    if (!correct) { try { gcSpeak(q.source || word); } catch (e) {} }
    gcRerender();
  }
  function gcMeaningOption(idx) {
    const phase = _gc.phase;
    const word = gcCurrentClozeWord();
    if (!word) return;
    const q = gcQuestionFor(word, gcTodayInfo(), phase);
    if (q.answerMode !== 'meaning') return;
    const pick = Number(idx);
    gcMeaningAnswer(pick === q.answerIndex);
  }
  function gcSelfAnswer(kind) {
    gcMeaningAnswer(kind === 'known');
  }

  function gcNextAfterFeedback() {
    if (!_gc.feedback) return;
    const fb = _gc.feedback;
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
    gcAdvanceAfter(fb.phase, fb.word);
    gcRerender();
  }
  function gcAppeal() {
    const fb = _gc.feedback;
    if (!fb) return;
    try { if (typeof TASK !== 'undefined' && TASK.gongciPush) TASK.gongciPush('cloze_appeal', fb.word); } catch (e) {}
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
    gcAdvanceAfter(fb.phase, fb.word);
    gcRerender();
  }
  function gcAdvanceAfter(phase, word) {
    if (phase === 'review') {
      _gc.workWord = '';
      _gc.phase = 'auto';
      return;
    }
    if (phase === 'cloze') {
      _gc.clozePos++;
      if (!_gc.clozeList || _gc.clozePos >= _gc.clozeList.length) {
        _gc.phase = 'auto'; _gc.clozeList = null; _gc.clozePos = 0;
      }
      return;
    }
    if (phase === 'weekly') {
      _gc.weeklyPos++;
      if (!_gc.weeklyList || _gc.weeklyPos >= _gc.weeklyList.length) {
        _gc.weeklyResult = { total: _gc.weeklyList ? _gc.weeklyList.length : 0, correct: _gc.weeklyCorrect };
        _gc.phase = 'auto'; _gc.weeklyList = null; _gc.weeklyPos = 0;
      }
      return;
    }
    if (phase === 'spot') {
      if (_gc.spotQueue && _gc.spotQueue.length && _gc.spotQueue[0] === word) _gc.spotQueue.shift();
      else if (_gc.spotQueue && _gc.spotQueue.length) {
        const i = _gc.spotQueue.indexOf(word); if (i >= 0) _gc.spotQueue.splice(i, 1);
      }
      _gc.spotWord = _gc.spotQueue && _gc.spotQueue.length ? _gc.spotQueue[0] : '';
      if (_gc.spotQueue && _gc.spotQueue.length) {
        _gc.phase = 'spot';
      } else {
        _gc.phase = 'auto';
        _gc.spotFrom = '';
        if (_gc.spotSource === 'history') _gc.spotSource = '';
        if (_gc.screenSource === 'history' && (!_gc.historyWords || !_gc.historyWords.length)) {
          gcEndHistoryBatch();
        }
      }
      return;
    }
  }

  function gcSkipCurrent(phase) {
    const word = (_gc.feedback && _gc.feedback.word) || gcCurrentClozeWord();
    if (!word) return;
    const kind = phase === 'review' ? 'review' : (phase === 'weekly' ? 'weekly' : (phase === 'spot' ? 'spot' : 'cloze'));
    try { if (typeof TASK !== 'undefined' && TASK.gongciSkip) TASK.gongciSkip(word, kind); } catch (e) {}
    if (phase === 'spot' && _gc.spotSource === 'history') gcDropHistoryWord(word);
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
    gcAdvanceAfter(phase, word);
    gcRerender();
  }
  function gcExcludeCurrent(phase) {
    const word = (_gc.feedback && _gc.feedback.word) || gcCurrentClozeWord();
    if (!word) return;
    try { if (typeof TASK !== 'undefined' && TASK.gongciExclude) TASK.gongciExclude(word, phase); } catch (e) {}
    _gc.undoExcluded = word;
    if (phase === 'spot' && _gc.spotSource === 'history') gcDropHistoryWord(word);
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
    gcAdvanceAfter(phase, word);
    gcRerender();
  }
  function gcIncludeWord(w) {
    const word = String(w || '').trim().toLowerCase();
    if (!word) return;
    try { if (typeof TASK !== 'undefined' && TASK.gongciInclude) TASK.gongciInclude(word); } catch (e) {}
    if (_gc.undoExcluded === word) _gc.undoExcluded = '';
    _gc.screenCurrent = '';
    _gc.workWord = '';
    gcRerender();
  }

  function gcCurrentScreenPending() {
    const t = gcTodayInfo();
    return gcScreenPending(t);
  }
  function gcScreenAnswer(kind) {
    const t = gcTodayInfo();
    if (!t) return;
    const src = _gc.screenSource || 'today';
    const pending = gcScreenPending(t);
    if (!pending.length) { _gc.phase = 'auto'; gcRerender(); return; }
    const w = pending[0];
    if (kind === 'known' && window.ShadowPlan.gongciSpotSelected(w, t.day)) {
      _gc.spotQueue = [w]; _gc.spotWord = w; _gc.spotFrom = 'one'; _gc.spotSource = src;
      _gc.phase = 'spot'; _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
      gcRerender();
      return;
    }
    try {
      if (typeof TASK !== 'undefined' && TASK.gongciPush) {
        TASK.gongciPush(kind === 'known' ? 'screen_known' : 'screen_unknown', w, { kind: 'one' });
      }
    } catch (e) {}
    if (src === 'history') gcRemoveHistoryWord(w, kind === 'known');
    _gc.screenStack.push({ w: w, source: src, kind: kind });
    _gc.screenCurrent = '';
    _gc.phase = 'auto';
    if (src === 'history' && (!_gc.historyWords || !_gc.historyWords.length)) gcEndHistoryBatch();
    // 逐个模式：认识 / 不认识都先闪一下正确答案（词 + 音标 + 释义），1 秒后自动进入下一步；
    // 点击任意处或按任意键跳过。10% 抽查直接进认义题（答完看正确答案）。
    _gc.screenReveal = { word: w, kind: kind, source: src };
    if (_gcRevealTimer) clearTimeout(_gcRevealTimer);
    _gcRevealTimer = setTimeout(() => { _gcRevealTimer = null; gcScreenRevealDone(); }, 1000);
    gcRerender();
  }

  function gcScreenSkip() {
    const t = gcTodayInfo();
    if (!t) return;
    const src = _gc.screenSource || 'today';
    const pending = gcScreenPending(t);
    if (!pending.length) { _gc.phase = 'auto'; gcRerender(); return; }
    const w = pending[0];
    try { if (typeof TASK !== 'undefined' && TASK.gongciSkip) TASK.gongciSkip(w, 'screen'); } catch (e) {}
    if (src === 'history') gcDropHistoryWord(w);
    _gc.screenCurrent = ''; _gc.phase = 'auto'; _gc.feedback = null; _gc.input = '';
    _gc.closeHint = false; _gc.emptyHint = false;
    if (src === 'history' && (!_gc.historyWords || !_gc.historyWords.length)) gcEndHistoryBatch();
    gcRerender();
  }
  function gcScreenExclude() {
    const t = gcTodayInfo();
    if (!t) return;
    const src = _gc.screenSource || 'today';
    const pending = gcScreenPending(t);
    if (!pending.length) { _gc.phase = 'auto'; gcRerender(); return; }
    const w = pending[0];
    try { if (typeof TASK !== 'undefined' && TASK.gongciExclude) TASK.gongciExclude(w, 'screen'); } catch (e) {}
    _gc.undoExcluded = w;
    if (src === 'history') gcDropHistoryWord(w);
    _gc.screenCurrent = ''; _gc.phase = 'auto'; _gc.feedback = null; _gc.input = '';
    _gc.closeHint = false; _gc.emptyHint = false;
    if (src === 'history' && (!_gc.historyWords || !_gc.historyWords.length)) gcEndHistoryBatch();
    gcRerender();
  }

  function gcUndo() {
    if (!_gc.screenStack || !_gc.screenStack.length) return;
    gcScreenRevealCancel();
    const item = _gc.screenStack.pop();
    try {
      if (typeof TASK !== 'undefined' && TASK.gongciPush) TASK.gongciPush('screen_undo', item.w, { kind: 'undo' });
    } catch (e) {}
    if (item.source === 'history') {
      if (_gc.historyWords) {
        if (_gc.historyWords.indexOf(item.w) < 0) _gc.historyWords.unshift(item.w);
      }
      if (_gc.historyStats) {
        if (item.kind === 'known') _gc.historyStats.known = Math.max(0, _gc.historyStats.known - 1);
        else _gc.historyStats.unknown = Math.max(0, _gc.historyStats.unknown - 1);
      }
    }
    _gc.screenSource = item.source || 'today';
    _gc.screenCurrent = '';
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
    _gc.phase = 'screen';
    gcRerender();
  }

  function gcRemoveHistoryWord(w, known) {
    if (_gc.screenSource !== 'history' && _gc.spotSource !== 'history') return;
    if (_gc.historyWords) {
      const i = _gc.historyWords.indexOf(w);
      if (i >= 0) _gc.historyWords.splice(i, 1);
    }
    if (_gc.historyStats) {
      if (known === true) _gc.historyStats.known += 1; else if (known === false) _gc.historyStats.unknown += 1;
    }
  }
  /* 跳过/不学/拼写跳过：从历史批次移除，但不计认识/不认识。 */
  function gcDropHistoryWord(w) {
    if (_gc.screenSource !== 'history' && _gc.spotSource !== 'history') return;
    if (_gc.historyWords) {
      const i = _gc.historyWords.indexOf(w);
      if (i >= 0) _gc.historyWords.splice(i, 1);
    }
    if (_gc.historyStats) _gc.historyStats.total = Math.max(0, (_gc.historyStats.total || 0) - 1);
  }
  function gcEndHistoryBatch() {
    if (!_gc.historyStats) { _gc.screenSource = 'today'; _gc.historyWords = null; return; }
    _gc.historyResult = { total: _gc.historyStats.total, known: _gc.historyStats.known, unknown: _gc.historyStats.unknown };
    _gc.screenSource = 'today';
    _gc.historyWords = null;
    _gc.historyStats = null;
    if (_gc.phase === 'screen') _gc.phase = 'auto';
  }

  function gcBatchSubmit(view, today) {
    const src = _gc.screenSource || 'today';
    const pending = gcScreenPending(today);
    if (!pending.length) return;
    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(pending.length / pageSize));
    const page = Math.max(0, Math.min(_gc.batchPage || 0, totalPages - 1));
    const rowsWords = pending.slice(page * pageSize, page * pageSize + pageSize);
    const unknownSet = {};
    view.querySelectorAll('input[data-gc-batch-unknown]:checked').forEach((cb) => {
      unknownSet[cb.getAttribute('data-gc-batch-unknown')] = 1;
    });
    const excludeSet = {};
    view.querySelectorAll('input[data-gc-batch-exclude]:checked').forEach((cb) => {
      excludeSet[cb.getAttribute('data-gc-batch-exclude')] = 1;
    });
    const events = [];
    const sampled = [];
    let knownN = 0, unknownN = 0, excludedN = 0, firstExcluded = '';
    rowsWords.forEach((w) => {
      if (excludeSet[w]) {
        events.push({ type: 'gongci_exclude', w: w, kind: 'batch' });
        excludedN++; if (!firstExcluded) firstExcluded = w;
        if (src === 'history') gcDropHistoryWord(w);
      } else if (unknownSet[w]) {
        events.push({ type: 'screen_unknown', w: w, kind: 'batch' });
        unknownN++;
        if (src === 'history') gcRemoveHistoryWord(w, false);
      } else if (window.ShadowPlan.gongciSpotSelected(w, today.day)) {
        sampled.push(w);
      } else {
        events.push({ type: 'screen_known', w: w, kind: 'batch' });
        knownN++;
        if (src === 'history') gcRemoveHistoryWord(w, true);
      }
    });
    try {
      if (events.length && typeof TASK !== 'undefined' && TASK.gongciPushMany) TASK.gongciPushMany(events);
    } catch (e) {}
    if (excludedN) _gc.undoExcluded = firstExcluded;
    _gc.batchPage = 0;
    _gc.batchUnknown = {};
    _gc.batchExclude = {};
    if (sampled.length) {
      _gc.spotQueue = sampled.slice();
      _gc.spotWord = sampled[0]; _gc.spotFrom = 'batch'; _gc.spotSource = src;
      _gc.phase = 'spot'; _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
    } else {
      _gc.phase = 'auto';
      if (src === 'history' && (!_gc.historyWords || !_gc.historyWords.length)) gcEndHistoryBatch();
    }
    gcRerender();
  }

  function gcGoLearnDone() {
    if (!_gc.studyBatch) return;
    _gc.clozeList = _gc.studyBatch.slice();
    _gc.clozePos = 0;
    _gc.studyBatch = null; _gc.studyIdx = 0; _gc.learnSentIdx = 0;
    _gc.phase = _gc.clozeList.length ? 'cloze' : 'auto';
    if (!_gc.clozeList.length) _gc.clozeList = null;
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
  }
  function gcLearnNext() {
    if (_gc.phase !== 'learn' || !_gc.studyBatch) return;
    _gc.skipNote = '';
    _gc.studyIdx++;
    _gc.learnSentIdx = 0;
    if (_gc.studyIdx >= _gc.studyBatch.length) gcGoLearnDone();
    gcRerender();
  }
  function gcLearnSkip() {
    if (_gc.phase !== 'learn' || !_gc.studyBatch) return;
    const w = _gc.studyBatch[_gc.studyIdx];
    if (!w) return;
    const t = gcTodayInfo();
    const once = ((t && t.learnSkipOnce) || []).indexOf(w) >= 0;
    try { if (typeof TASK !== 'undefined' && TASK.gongciSkip) TASK.gongciSkip(w, 'learn'); } catch (e) {}
    gcAutoCancel(); gcAutoCancel();
    const idx = _gc.studyIdx;
    _gc.studyBatch.splice(idx, 1);
    if (!once) {
      /* 第一次跳过：移到今日队尾一次，并提示再跳过一次就顺延明天 */
      _gc.studyBatch.push(w);
      _gc.skipNote = w;
      _gc.learnSentIdx = 0;
      gcRerender();
      return;
    }
    /* 第二次跳过：顺延到明天，今日队列移除 */
    _gc.skipNote = '';
    _gc.learnSentIdx = 0;
    if (!_gc.studyBatch.length) {
      _gc.studyBatch = null; _gc.studyIdx = 0; _gc.phase = 'auto';
    } else if (idx >= _gc.studyBatch.length) {
      gcGoLearnDone();
    }
    gcRerender();
  }
  function gcLearnExclude() {
    if (_gc.phase !== 'learn' || !_gc.studyBatch) return;
    const w = _gc.studyBatch[_gc.studyIdx];
    if (!w) return;
    try { if (typeof TASK !== 'undefined' && TASK.gongciExclude) TASK.gongciExclude(w, 'learn'); } catch (e) {}
    _gc.undoExcluded = w;
    gcAutoCancel();
    const idx = _gc.studyIdx;
    _gc.studyBatch.splice(idx, 1);
    _gc.skipNote = ''; _gc.learnSentIdx = 0;
    if (!_gc.studyBatch.length) {
      _gc.studyBatch = null; _gc.studyIdx = 0; _gc.phase = 'auto';
    } else if (idx >= _gc.studyBatch.length) {
      gcGoLearnDone();
    }
    gcRerender();
  }

  function gcStartWeekly() {
    try {
      const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
      const list = st ? window.ShadowPlan.gongciWeekly(st, { now: Date.now(), boundaryHour: GC_DAY_BOUNDARY, tierOf: gcTierOf, includeLow: gcIncludeLowEnabled() }) : [];
      if (!list.length) {
        if (typeof showAbToast === 'function') showAbToast('本周暂无需要复测的词');
        return;
      }
      _gc.weeklyList = list.slice();
      _gc.weeklyPos = 0;
      _gc.weeklyCorrect = 0;
      _gc.weeklyResult = null;
      _gc.phase = 'weekly';
      _gc.feedback = null; _gc.input = ''; _gc.closeHint = false;
      gcRerender();
    } catch (e) {}
  }
  function gcStartHistory() {
    const t = gcTodayInfo();
    if (!t || !t.historyUnverified || !t.historyUnverified.length) {
      if (typeof showAbToast === 'function') showAbToast('没有历史未验证词了');
      return;
    }
    const list = t.historyUnverified.slice(0, 20);
    _gc.historyWords = list.slice();
    _gc.historyStats = { total: list.length, known: 0, unknown: 0 };
    _gc.screenSource = 'history';
    _gc.screenMode = 'one';
    _gc.screenStack = [];
    _gc.batchPage = 0;
    _gc.batchUnknown = {};
    _gc.feedback = null; _gc.input = ''; _gc.closeHint = false;
    _gc.phase = 'screen';
    gcRerender();
  }

  function gcExportRows() {
    const st = (typeof TASK !== 'undefined' && TASK.state) ? (TASK.state() || window.ShadowPlan.emptyState()) : window.ShadowPlan.emptyState();
    const gc = (st && st.gongci) || {};
    const words = Object.keys(gc).filter((w) => gc[w] && gc[w].screened && !gc[w].known &&
      !gc[w].excluded && !window.ShadowPlan.gongciIsLowSkipped(st, w, gcTierOf, gcIncludeLowEnabled()));
    words.sort((a, b) => (gc[a].screenedAt || 0) - (gc[b].screenedAt || 0) || (a < b ? -1 : a > b ? 1 : 0));
    return words.map((w) => {
      const info = gcInfo(w);
      return { w: w, us: info.us || info.p || '', m: info.m || '', ex: info.ex || '', exZh: info.exZh || '' };
    });
  }
  function gcExportText(kind) {
    const rows = gcExportRows();
    if (kind === 'anki') {
      return rows.map((r) => {
        const back = [r.us ? '/' + r.us + '/' : '', r.m, r.ex].filter(Boolean).join('<br>');
        return r.w + '\t' + back;
      }).join('\n');
    }
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['word', 'us', 'meaning', 'example', 'example_zh'].join(',');
    const lines = rows.map((r) => [r.w, r.us ? '/' + r.us + '/' : '', r.m, r.ex, r.exZh].map(q).join(','));
    return [head].concat(lines).join('\r\n');
  }
  function gcExportFile(kind) {
    const rows = gcExportRows();
    const text = '\ufeff' + gcExportText(kind);
    try {
      const blob = new Blob([text], { type: kind === 'anki' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = kind === 'anki' ? 'gongci-anki.tsv' : 'gongci-words.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 1000);
      if (typeof showAbToast === 'function') showAbToast('已导出 ' + rows.length + ' 个攻词生词');
    } catch (e) {}
  }

  function gcBindEvents(view, phase, today) {
    const gd = view.querySelector('[data-gc-guide-close]');
    if (gd) gd.addEventListener('click', () => {
      try { localStorage.setItem('ielts.gc.guide.v4', '1'); } catch (e) {}
      gcRerender();
    });
    const spellToggle = view.querySelector('[data-gc-spelling-toggle]');
    if (spellToggle) spellToggle.addEventListener('click', () => {
      try { localStorage.setItem('ielts.gc.spelling', gcSpellingEnabled() ? '0' : '1'); } catch (e) {}
      _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
      gcRerender();
    });
    const lowToggle = view.querySelector('[data-gc-include-low-toggle]');
    if (lowToggle) lowToggle.addEventListener('click', () => {
      try { localStorage.setItem('ielts.gc.includeLow', gcIncludeLowEnabled() ? '0' : '1'); } catch (e) {}
      _gc.feedback = null; _gc.input = ''; _gc.closeHint = false; _gc.emptyHint = false;
      gcRerender();
    });
    const exclToggle = view.querySelector('[data-gc-excluded-toggle]');
    if (exclToggle) exclToggle.addEventListener('click', () => {
      _gc.excludedOpen = !_gc.excludedOpen;
      gcRerender();
    });
    view.querySelectorAll('[data-gc-include]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        gcIncludeWord(btn.getAttribute('data-gc-include'));
      });
    });
    view.querySelectorAll('[data-gc-meaning-opt]').forEach((btn) => {
      btn.addEventListener('click', () => gcMeaningOption(Number(btn.getAttribute('data-gc-meaning-opt'))));
    });
    view.querySelectorAll('[data-gc-self]').forEach((btn) => {
      btn.addEventListener('click', () => gcSelfAnswer(btn.getAttribute('data-gc-self')));
    });
    const genericSkip = view.querySelector('[data-gc-skip]');
    if (genericSkip) genericSkip.addEventListener('click', () => {
      if (phase === 'screen') gcScreenSkip();
      else if (phase === 'review' || phase === 'cloze' || phase === 'spot' || phase === 'weekly') gcSkipCurrent(phase);
    });
    const genericExclude = view.querySelector('[data-gc-exclude]');
    if (genericExclude) genericExclude.addEventListener('click', () => {
      if (phase === 'screen') gcScreenExclude();
      else if (phase === 'review' || phase === 'cloze' || phase === 'spot' || phase === 'weekly') gcExcludeCurrent(phase);
    });
    const learnSkipBtn = view.querySelector('[data-gc-learn-skip]');
    if (learnSkipBtn) learnSkipBtn.addEventListener('click', gcLearnSkip);
    const learnExcludeBtn = view.querySelector('[data-gc-learn-exclude]');
    if (learnExcludeBtn) learnExcludeBtn.addEventListener('click', gcLearnExclude);
    const retireLowBtn = view.querySelector('[data-gc-retire-low]');
    if (retireLowBtn) retireLowBtn.addEventListener('click', gcRetireLow);
    view.querySelectorAll('[data-gc-speak]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        const kind = btn.getAttribute('data-gc-speak');
        let text = '';
        if (kind === 'word') text = (_gc.feedback && _gc.feedback.word) || _gc.currentWord || '';
        else if (kind === 'ex') text = gcInfo(_gc.currentWord).ex || '';
        else if (kind === 'sentence') text = (_gc.feedback && _gc.feedback.question && _gc.feedback.question.source) || '';
        else if (kind === 'sent') {
          const sid = Number(btn.getAttribute('data-gc-sent-id'));
          if (Number.isFinite(sid)) {
            const raw = (typeof SENT_RAW !== 'undefined' && SENT_RAW[sid]) || '';
            text = window.ShadowPlan.gongciCleanSentence(raw);
          }
        }
        if (text) { gcAutoCancel(); gcSpeak(text); }
      });
    });
    view.querySelectorAll('[data-gc-screen]').forEach((btn) => {
      btn.addEventListener('click', () => gcScreenAnswer(btn.getAttribute('data-gc-screen')));
    });
    view.querySelectorAll('[data-gc-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        _gc.screenMode = btn.getAttribute('data-gc-mode');
        _gc.batchPage = 0; _gc.screenCurrent = '';
        gcRerender();
      });
    });
    const undoBtn = view.querySelector('[data-gc-undo]');
    if (undoBtn) undoBtn.addEventListener('click', gcUndo);
    const revealCard = view.querySelector('[data-gc-card="screen-reveal"]');
    if (revealCard) revealCard.addEventListener('click', (e) => {
      const t = e.target;
      if (t && t.closest && t.closest('[data-gc-undo], [data-gc-speak]')) return;
      gcScreenRevealDone();
    });
    const gcRefreshBatchCount = () => {
      const un = view.querySelectorAll('input[data-gc-batch-unknown]:checked').length;
      const ex = view.querySelectorAll('input[data-gc-batch-exclude]:checked').length;
      const cnt = view.querySelector('[data-gc-batch-count]');
      if (cnt) cnt.textContent = `已勾 ${un} 个不认识${ex ? ` · ${ex} 个不学` : ''}`;
    };
    view.querySelectorAll('input[data-gc-batch-unknown]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const w = cb.getAttribute('data-gc-batch-unknown');
        _gc.batchUnknown[w] = cb.checked ? 1 : 0;
        const row = cb.closest('.gc-b-row');
        if (row) row.classList.toggle('is-unknown', cb.checked);
        gcRefreshBatchCount();
      });
    });
    view.querySelectorAll('input[data-gc-batch-exclude]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const w = cb.getAttribute('data-gc-batch-exclude');
        _gc.batchExclude[w] = cb.checked ? 1 : 0;
        const row = cb.closest('.gc-b-row');
        if (row) row.classList.toggle('is-excluded', cb.checked);
        if (cb.checked) {
          const un = view.querySelector(`input[data-gc-batch-unknown][data-gc-batch-unknown="${w}"]`);
          if (un && un.checked) { un.checked = false; _gc.batchUnknown[w] = 0; if (row) row.classList.remove('is-unknown'); }
        }
        gcRefreshBatchCount();
      });
    });
    const submitBatch = view.querySelector('[data-gc-batch-submit]');
    if (submitBatch) submitBatch.addEventListener('click', () => gcBatchSubmit(view, today));
    const bPrev = view.querySelector('[data-gc-batch-prev]');
    if (bPrev) bPrev.addEventListener('click', () => { _gc.batchPage = Math.max(0, (_gc.batchPage || 0) - 1); gcRerender(); });
    const bNext = view.querySelector('[data-gc-batch-next]');
    if (bNext) bNext.addEventListener('click', () => { _gc.batchPage = (_gc.batchPage || 0) + 1; gcRerender(); });
    const learnNext = view.querySelector('[data-gc-learn-next]');
    if (learnNext) learnNext.addEventListener('click', gcLearnNext);
    const autoBtn = view.querySelector('[data-gc-autoread]');
    if (autoBtn) autoBtn.addEventListener('click', () => {
      const next = !gcAutoReadEnabled();
      try { localStorage.setItem('ielts.gc.autoread', next ? '1' : '0'); } catch (e) {}
      gcAutoCancel();
      _gcAuto.key = ''; _gcAuto.lastWord = '';
      gcRerender();
    });
    const sPrev = view.querySelector('[data-gc-sent-prev]');
    if (sPrev) sPrev.addEventListener('click', () => { _gc.learnSentIdx = Math.max(0, (_gc.learnSentIdx || 0) - 1); gcRerender(); });
    const sNext = view.querySelector('[data-gc-sent-next]');
    if (sNext) sNext.addEventListener('click', () => { _gc.learnSentIdx = (_gc.learnSentIdx || 0) + 1; gcRerender(); });
    const form = document.getElementById('gcForm');
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); gcSubmit(); });
    const nextBtn = view.querySelector('[data-gc-next]');
    if (nextBtn) nextBtn.addEventListener('click', gcNextAfterFeedback);
    const appealBtn = view.querySelector('[data-gc-appeal]');
    if (appealBtn) appealBtn.addEventListener('click', gcAppeal);
    view.querySelectorAll('[data-gc-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = Number(btn.getAttribute('data-gc-jump'));
        const w = btn.getAttribute('data-gc-jump-word') || (_gc.feedback && _gc.feedback.word) || _gc.currentWord || '';
        gcAutoCancel();
        if (window.TASK && typeof TASK.gcJump === 'function') TASK.gcJump(w, s);
      });
    });
    const pauseOpen = view.querySelector('[data-gc-pause-open]');
    if (pauseOpen) pauseOpen.addEventListener('click', () => { gcScreenRevealCancel(); _gc.pauseOpen = !_gc.pauseOpen; gcRerender(); });
    const pCancel = view.querySelector('[data-gc-pause-cancel]');
    if (pCancel) pCancel.addEventListener('click', () => { _gc.pauseOpen = false; gcRerender(); });
    view.querySelectorAll('[data-gc-pause-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = Number(btn.getAttribute('data-gc-pause-delta')) || 0;
        _gc.pauseDays = Math.max(1, Math.min(60, (_gc.pauseDays || 5) + d));
        gcRerender();
      });
    });
    const pConfirm = view.querySelector('[data-gc-pause-confirm]');
    if (pConfirm) pConfirm.addEventListener('click', () => {
      try { if (typeof TASK !== 'undefined' && TASK.gongciPause) TASK.gongciPause(_gc.pauseDays); } catch (e) {}
      _gc.pauseOpen = false; _gc.phase = 'auto'; _gc.feedback = null; _gc.input = ''; _gc.closeHint = false;
      gcRerender();
    });
    const resumeBtn = view.querySelector('[data-gc-resume]');
    if (resumeBtn) resumeBtn.addEventListener('click', () => {
      try { if (typeof TASK !== 'undefined' && TASK.gongciResume) TASK.gongciResume(); } catch (e) {}
      _gcEntered = true; _gc.phase = 'auto'; gcRerender();
    });
    const startBtn = view.querySelector('[data-gc-start]');
    if (startBtn) startBtn.addEventListener('click', () => { _gcEntered = true; _gc.phase = 'auto'; _gc.feedback = null; _gc.input = ''; gcRerender(); });
    const weeklyBtn = view.querySelector('[data-gc-weekly]');
    if (weeklyBtn) weeklyBtn.addEventListener('click', gcStartWeekly);
    const histBtn = view.querySelector('[data-gc-history]');
    if (histBtn) histBtn.addEventListener('click', gcStartHistory);
    const homeBtn = view.querySelector('[data-gc-home]');
    if (homeBtn) homeBtn.addEventListener('click', () => { location.hash = '#/home'; });
    const brushBtn = view.querySelector('[data-gc-brush]');
    if (brushBtn) brushBtn.addEventListener('click', () => { location.hash = '#/home'; });
    view.querySelectorAll('[data-gc-export]').forEach((btn) => {
      btn.addEventListener('click', () => gcExportFile(btn.getAttribute('data-gc-export')));
    });
    if ((phase === 'cloze' || phase === 'review' || phase === 'spot' || phase === 'weekly') && !_gc.feedback) {
      const inp = document.getElementById('gcInput');
      if (inp) {
        try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (e2) {} }
        if (_gc.closeHint) { try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }
      }
    }
  }

  /* 键盘：测一测逐个模式 ← 不认识 / → 认识；挖空反馈态 Enter 继续；输入框 Enter 走 form submit。
     捕获阶段先截住，避免主站全局键盘（任务模式翻句）抢键。 */
  document.addEventListener('keydown', (e) => {
    try {
      if (!window.APP3 || !window.APP3.current || window.APP3.current() !== 'gongci') return;
      const page = document.querySelector('.gc-page');
      if (!page) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const phaseAttr = page.getAttribute('data-gc-phase');
      if (phaseAttr === 'confirm' && !inField) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault(); e.stopPropagation();
        }
        return;
      }
      if (_gc.screenReveal) {
        if (!inField && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
          e.preventDefault(); e.stopPropagation();
          gcScreenRevealDone();
        }
        return;
      }
      if (phaseAttr === 'screen' && !inField) {
        const t = gcTodayInfo();
        const pending = gcScreenPending(t);
        const mode = _gc.screenMode || (pending.length > 100 ? 'batch' : 'one');
        if (mode === 'one' && pending.length) {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault(); e.stopPropagation();
            gcScreenAnswer(e.key === 'ArrowLeft' ? 'unknown' : 'known');
            return;
          }
        }
      }
      if (e.key === 'Enter' && _gc.feedback) {
        e.preventDefault(); e.stopPropagation();
        gcNextAfterFeedback();
        return;
      }
      if (e.key === 'Escape' && _gc.pauseOpen) {
        _gc.pauseOpen = false; gcRerender();
      }
    } catch (err) {}
  }, true);

  window.APP3 = Object.assign(window.APP3, {
    renderGongci, gongciResetSession: gcResetSession,
    gongciTodayInfo: gcTodayInfo, gongciExportText: gcExportText,
    gcStartWeekly, gcStartHistory,
  });

  /* ---- 3.0 学习数据页（M2，PRD §5）----
     四问四块（每块标题即问题）+ 随身听（M4 起接真数据，§5.7）+ 待加强。
     所有数字从既有 ROOT2 state 派生（§9.4），不新增存储字段。
     2026-10-10 ② 下线：「单词掌握」块随词状态系统一起删 —— 词的账只看接触（单词本）。 */
  function renderStats(view) {
    if (typeof dataReady === 'undefined' || !dataReady) { view.innerHTML = loadingHtml('stats'); return; }
    const hasPlan = !!(typeof TASK !== 'undefined' && TASK.hasPlan);
    if (!hasPlan) {
      // §5.2（2026-09-24 用户改口径）：一句话 + 一个按钮，点了打开「我的」浮窗；不内嵌计划表单。
      view.innerHTML = `<div class="st-empty-start">
        <h1>开始你的学习计划</h1>
        <p>学习数据会在你建立计划后出现在这里。「每天有多少分钟」在「我的」里。</p>
        <button class="st-open-me" type="button">打开「我的」</button>
      </div>`;
      return;
    }
    const ov = statsOverview();
    const ls = statsListen();
    const tips = statsTips();
    /* §5（2026-09-24 用户加）：一块「今天」——今日读了几句 / 今日学习时长 / 今天还剩多少。
       数字全部经 TASK.todayProgress() 取（与任务条辅行同一份派生），界面不自己数账。 */
    const tp = (typeof TASK !== 'undefined' && TASK.todayProgress)
      ? TASK.todayProgress() : { done: 0, planned: 0, left: 0, minutes: 0 };
    let gcStatus = null, gcValues = null;
    try {
      const stT = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
      const SP = window.ShadowPlan;
      if (stT && SP && typeof SP.gongciStatus === 'function') {
        gcStatus = SP.gongciStatus(stT, gcWords(), { tierOf: gcTierOf });
        gcValues = SP.gongciValueTiers(gcWords(), { tierOf: gcTierOf });
      }
    } catch (e) {}
    view.innerHTML = `<div class="stats-page">
      <h1 class="pg-title">学习数据</h1>
      <section class="st-block" data-block="today" aria-labelledby="stH0">
        <h2 id="stH0">今天</h2>
        <div class="st-nums" data-cols="3">
          <div class="st-num" data-k="today-sent"><b>${tp.done}</b><span>今日已读句数</span></div>
          <div class="st-num" data-k="today-min"><b>${tp.minutes}</b><span>今日学习时长（分钟）</span></div>
          <div class="st-num" data-k="today-left"><b>${tp.left}</b><span>今天还剩句数</span></div>
        </div>
        <p class="st-scope-note">口径：句数=今天接触过的不同句（去重）；时长=今天真实阅读用时（不足 1 分钟按 1 分钟计，读了几句就不会是 0）；「还剩」=今日计划已排句数−已读；首页横幅、章卡、阅读页与本页共用同一份派生。</p>
      </section>
      ${gcStatus && gcValues ? `<section class="st-block" data-block="gongci" aria-labelledby="stHGc" data-gc-status-total="${gcStatus.total}" data-gc-value-total="${gcValues.total}">
        <h2 id="stHGc">攻词：词的价值分档（产出 / 认读 / 低价值）</h2>
        <div class="st-nums" data-cols="3" data-gc-value-tiers>
          <div class="st-num" data-k="gc-prod"><b>${gcValues.prod}</b><span>产出词</span></div>
          <div class="st-num" data-k="gc-rec"><b>${gcValues.rec}</b><span>认读词</span></div>
          <div class="st-num" data-k="gc-low"><b>${gcValues.low}</b><span>低价值词</span></div>
        </div>
        <p class="st-gc-note">价值三档互斥，合计 ${gcValues.prod + gcValues.rec + gcValues.low} 词（= ${gcValues.total}）。</p>
        <h2 id="stHGcState">攻词：学习状态五类（互斥）</h2>
        <div class="st-nums" data-cols="5" data-gc-status>
          <div class="st-num" data-k="gc-excluded"><b>${gcStatus.excluded}</b><span>已排除（不学）</span></div>
          <div class="st-num" data-k="gc-weak"><b>${gcStatus.weak}</b><span>薄弱</span></div>
          <div class="st-num" data-k="gc-verified"><b>${gcStatus.verified}</b><span>已验证认识</span></div>
          <div class="st-num" data-k="gc-passed"><b>${gcStatus.passed}</b><span>已过完未验证</span></div>
          <div class="st-num" data-k="gc-untouched"><b>${gcStatus.untouched}</b><span>未接触</span></div>
        </div>
        <p class="st-gc-note">状态五类互斥，优先级：已排除 &gt; 薄弱 &gt; 已验证认识 &gt; 已过完未验证 &gt; 未接触，合计 ${gcStatus.excluded + gcStatus.weak + gcStatus.verified + gcStatus.passed + gcStatus.untouched} 词（= ${gcStatus.total}）。</p>
      </section>` : ''}
      <section class="st-block" data-block="overview" aria-labelledby="stH1">
        <h2 id="stH1">我最近学得怎么样？</h2>
        <div class="st-nums" data-cols="5">
          <div class="st-num" data-k="days"><b>${ov.days}</b><span>累计学习天数</span></div>
          <div class="st-num" data-k="minutes"><b>${ov.minutes}</b><span>累计学习时长（分钟）</span></div>
          <div class="st-num" data-k="streak"><b>${ov.streak}</b><span>连续学习天数</span></div>
          <div class="st-num" data-k="arts"><b>${ov.arts}</b><span>完成文章数</span></div>
          <div class="st-num" data-k="acts"><b>${ov.acts}</b><span>总学习次数</span></div>
        </div>
      </section>
      <section class="st-block" data-block="articles" aria-labelledby="stH2">
        <h2 id="stH2">我的文章掌握到了什么程度？</h2>
        <div class="st-arts">${SECTIONS.map((s, a) => {
          const x = articleStat(a);
          return `<button class="st-art" data-a="${a}" type="button" aria-label="《${esc(s.title)}》通读完成度 ${x.readPct}%，回首页看这张卡片">
            <span class="sa-head"><span class="sa-title">${esc(s.title)}</span><span class="sa-pct">${x.readPct}%</span></span>
            <span class="sa-bar"><i style="width:${x.readPct}%"></i></span>
            <span class="sa-meta">${ART_STAGE_LABEL[x.stage] || '未开始'}</span>
          </button>`;
        }).join('')}</div>
      </section>
      <section class="st-block" data-block="trend" aria-labelledby="stH4">
        <h2 id="stH4">我的学习是否持续？</h2>
        ${renderStatsTrend()}
      </section>
      <section class="st-block" data-block="listen" aria-labelledby="stH5">
        <h2 id="stH5">随身听</h2>
        <div class="st-nums" data-cols="3">
          <div class="st-num" data-k="listen-sents"><b>${ls.sents}</b><span>累计收听句数（含重复）</span></div>
          <div class="st-num" data-k="listen-min"><b>${ls.minutes}</b><span>累计收听时长（分钟）</span></div>
          <div class="st-num" data-k="listen-last"><b>${ls.lastAt ? rel(ls.lastAt) : '—'}</b><span>最近收听</span></div>
        </div>
        <ul class="st-listen-arts" aria-label="各篇收听情况">${SECTIONS.map((s, a) => {
          const n = ls.byArticle[a] || 0, at = ls.last[a] || 0;
          return `<li class="st-la" data-a="${a}"><span class="sla-t">《${esc(s.title)}》</span>
            <span class="sla-n">累计收听 ${n} 句（含重复）</span><span class="sla-at">${at ? rel(at) : '还没听过'}</span></li>`;
        }).join('')}</ul>
        <button class="st-go" type="button" data-go="listen">去随身听</button>
      </section>
      <section class="st-block" data-block="focus" aria-labelledby="stH6">
        <h2 id="stH6">哪些内容还需要加强？</h2>
        <ul class="st-tips">${tips.map((t) => `<li class="st-tip" data-tip="${t.kind}"${t.a != null ? ` data-a="${t.a}"` : ''}>
          <span class="tip-text">${t.text}</span>
          <button class="tip-go" type="button">${t.go}</button></li>`).join('')}</ul>
      </section>
    </div>`;
  }
  window.APP3 = Object.assign(window.APP3, { renderStats });
  /* §5.3 学习总览：累计天数 / 累计时长 / 连续天数 / 完成文章数 / 总学习次数。
     全部从日账与 articleStat 现算，不落盘。 */
  function statsOverview() {
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const daily = (st && st.daily) || {};
    const keys = Object.keys(daily);
    let minutes = 0, acts = 0;
    /* 累计学习时长 = 真实用时（TASK.readMsByDay 出口，2026-09-25 链路排查：以前按计划分钟数
       累加，计划 15 实读 3 也算 15，是假数）。有真实账的天用真实值，没有的旧天回退计划分钟数
       （不然升级后老用户的累计会一夜清零，看着像丢数据）。 */
    const real = (typeof TASK !== 'undefined' && TASK.readMsByDay) ? TASK.readMsByDay() : {};
    keys.forEach((k) => {
      const d = daily[k] || {};
      const realDay = real[k];
      minutes += (realDay != null && realDay > 0) ? Math.max(1, Math.round(realDay / 60000)) : (d.minutes || 0);
      acts += (d.sentDone || 0) + (d.quizDone || 0);
    });
    const ts = (typeof TASK !== 'undefined' && TASK.todayStats) ? TASK.todayStats() : { streak: 0 };
    let arts = 0;
    for (let a = 0; a < SECTIONS.length; a++) { if (articleStat(a).stage === 'done') arts++; }
    return { days: keys.length, minutes: minutes, streak: ts.streak, arts: arts, acts: acts };
  }
  window.APP3 = Object.assign(window.APP3, { statsOverview });
  /* §5.5 单词掌握块已删（2026-10-10 ② 下线「连状态系统一起删」）：原四格都建立在已退役的
     五态模型上；词的账只看接触，出口收敛到单词本（#/words）。 */
  /* §5.7 随身听块：真数据（收听句数 / 收听时长 / 最近收听），与 TASK.listenStat 同源。
     不显示「收听掌握度」这类伪造指标 —— 听得多 ≠ 会，掌握看 §5.5 词状态。 */
  function statsListen() {
    const s = (typeof TASK !== 'undefined' && TASK.listenStat)
      ? TASK.listenStat() : { totalSents: 0, totalMs: 0, byArticle: {}, last: {} };
    let lastAt = 0;
    Object.keys(s.last || {}).forEach((a) => { if (s.last[a] > lastAt) lastAt = s.last[a]; });
    return { sents: s.totalSents, minutes: Math.round(s.totalMs / 60000), lastAt: lastAt,
             byArticle: s.byArticle || {}, last: s.last || {} };
  }
  window.APP3 = Object.assign(window.APP3, { statsListen });
  /* §5.6 学习趋势：近 14 天（含今天）的日账。柱 = 每日学习次数，线 = 每日分钟数。
     不引图表库 —— 14 个点手绘够了。 */
  function statsDays() {
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const cfg = (typeof TASK !== 'undefined' && TASK.planConfig) ? TASK.planConfig() : null;
    const b = (cfg && Number.isInteger(cfg.boundary)) ? cfg.boundary : 4;
    const daily = (st && st.daily) || {};
    const out = [];
    for (let k = 13; k >= 0; k--) {
      const key = window.ShadowPlan.dayKey(Date.now() - k * window.ShadowPlan.DAY_MS, b);
      const d = daily[key] || {};
      let m = d.minutes || 0;
      try {
        const real = (typeof TASK !== 'undefined' && TASK.readMsByDay) ? TASK.readMsByDay() : {};
        const rms = real[key] || 0;
        if (rms > 0) m = Math.max(1, Math.round(rms / 60000));
      } catch (e) {}
      out.push({ key: key, sentDone: d.sentDone || 0, quizDone: d.quizDone || 0, minutes: m });
    }
    return out;
  }
  function renderStatsTrend() {
    const days = statsDays();
    const maxAct = Math.max(1, days.reduce((m, d) => Math.max(m, d.sentDone + d.quizDone), 0));
    const maxMin = Math.max(1, days.reduce((m, d) => Math.max(m, d.minutes), 0));
    const bars = days.map((d) => {
      const v = d.sentDone + d.quizDone;
      const h = v ? Math.max(4, Math.round(v / maxAct * 100)) : 0;
      return `<span class="tr-bar${v ? ' has' : ''}" style="height:${h}%" data-day="${d.key}" title="${d.key}：${v} 次"></span>`;
    }).join('');
    const W = 280, H = 60, n = days.length;
    const pt = (i) => ({ x: Math.round(i / (n - 1) * W), y: Math.round(H - days[i].minutes / maxMin * H) });
    const pts = days.map((_, i) => { const p = pt(i); return p.x + ',' + p.y; }).join(' ');
    /* 两个端点用 CSS 圆点，不用 SVG <circle>：SVG 走 preserveAspectRatio="none" 横向拉伸
       去对齐柱状图宽度，<circle> 在宽屏会被拉成椭圆（评审 Minor）。圆点 top% = 端点 y/H。 */
    const dot = (i) => `<span class="tr-dot" style="left:${i === 0 ? 0 : 100}%;top:${Math.round(pt(i).y / H * 100)}%"></span>`;
    const label = '近 14 天学习趋势：' + days.map((d) => `${d.key.slice(5)} 学 ${d.sentDone + d.quizDone} 次、${d.minutes} 分钟`).join('；');
    return `<div class="tr-wrap" role="img" aria-label="${esc(label)}">
      <div class="tr-bars">${bars}</div>
      <div class="tr-linewrap">
        <svg class="tr-line" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
          <polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
        </svg>${dot(0)}${dot(n - 1)}
      </div>
      <div class="tr-legend"><span>柱 = 每日学习次数</span><span>线 = 每日学习时长</span></div>
    </div>`;
  }
  window.APP3 = Object.assign(window.APP3, { statsDays });
  /* §5.8「待加强」：2–3 条具体可点的建议（行动导向，不是数据堆砌）。
     A 已开始但没读完 / C 久没学；不足 2 条时补「没开始的篇目」/「单词本」。
     2026-10-10 ② 下线：原 B 一条（词的到期提醒）随词状态系统删；「去答题」改口随 ② 删。 */
  function statsTips() {
    const tips = [];
    const now = Date.now();
    for (let a = 0; a < SECTIONS.length; a++) {
      const x = articleStat(a);
      if (x.ever > 0 && x.ever < x.total) {
        tips.push({ kind: 'continue', a: a, text: `《${esc(SECTIONS[a].title)}》还差 ${x.total - x.ever} 句读完`, go: '继续' });
        break;
      }
    }
    let stale = null;
    for (let a = 0; a < SECTIONS.length; a++) {
      const x = articleStat(a);
      if (x.lastAt > 0) {
        const d = Math.floor((now - x.lastAt) / 864e5);
        if (d >= 2 && (!stale || x.lastAt < stale.lastAt)) stale = { a: a, days: d, lastAt: x.lastAt };
      }
    }
    if (stale) tips.push({ kind: 'stale', a: stale.a, text: `已经 ${stale.days} 天没学《${esc(SECTIONS[stale.a].title)}》了`, go: '回去看看' });
    if (tips.length < 2) {
      let firstNew = -1, nNew = 0;
      for (let a = 0; a < SECTIONS.length; a++) { if (articleStat(a).ever === 0) { nNew++; if (firstNew < 0) firstNew = a; } }
      if (nNew > 0) tips.push({ kind: 'start', a: firstNew, text: `还有 ${nNew} 篇没开始`, go: '去首页' });
      if (tips.length < 2) tips.push({ kind: 'words', text: '去单词本按文章复习单词', go: '看词本' });
    }
    return tips.slice(0, 3);
  }
  window.APP3 = Object.assign(window.APP3, { statsTips });
  // §5.4：数据页点文章小卡 → 回首页并把那张卡片高亮（不新开屏/新浮层，§2.4 护栏）。
  function openHomeHighlight(a) {
    _hlArticle = a;
    if (location.hash === '#/home' || !location.hash) window.APP3.route();
    else location.hash = '#/home';
  }
  window.APP3 = Object.assign(window.APP3, { openHomeHighlight });

  // §6.5：词详情 → 回首页 → 进该篇任务模式 → 定位该句并播放。
  function playSentence(a, gi) {
    if (typeof TASK === 'undefined' || !TASK.playSentence) return;
    if (location.hash !== '#/home') location.hash = '#/home';
    TASK.playSentence(a, gi);
  }
  window.APP3 = Object.assign(window.APP3, { playSentence });

  /* ---- 3.0 随身听（M4，PRD §7）---- */
  // 该篇「最近收听」时间戳（账住 TASK 的 LS_ARTICLE.listen；Task 1 尚未实现时返回 0）。
  function listenLast(a) {
    return (typeof TASK !== 'undefined' && TASK.listenLast) ? TASK.listenLast(a) : 0;
  }
  // 默认播哪篇：最近在学的那篇（= 首页「最近学习」最大的那篇）；全没动过 → 第 1 篇。
  // 2026-12-08：再加上「随身听位置」的时间戳（prefs.listenPosAt）—— 用户点开某句、没等播完
  // 就退出 app 时，精读 lastReadAt 与收听 last 都不动，只看那两本账会掉回第 1 篇，
  // 位置记忆（TASK.listenPosGet）就永远套不上。
  function listenDefaultArticle() {
    let best = 0, bestAt = -1;
    for (let a = 0; a < SECTIONS.length; a++) {
      const at = articleStat(a).lastAt || 0;   // articleStat 已含收听 last（§7.5）
      if (at > bestAt) { bestAt = at; best = a; }
    }
    try {
      const recent = (typeof TASK !== 'undefined' && TASK.listenRecentArticle) ? TASK.listenRecentArticle() : null;
      if (recent && recent.a >= 0 && recent.a < SECTIONS.length && recent.at > bestAt) return recent.a;
    } catch (e) {}
    return best;
  }
  // 篇内本地下标 → 段号 → 「卷」号（复用单词本的 volNo，同一判据）。
  function listenVolNo(a, idxLocal) {
    const paras = (SECTIONS[a] && SECTIONS[a].paragraphs) || [];
    let n = 0, pi = 0;
    for (let p = 0; p < paras.length; p++) {
      if (idxLocal < n + paras[p].length) { pi = p; break; }
      n += paras[p].length;
    }
    return (typeof volNo === 'function') ? volNo(a, pi) : 1;
  }
  function renderListen(view) {
    if (typeof dataReady === 'undefined' || !dataReady) { view.innerHTML = loadingHtml('listen'); return; }
    const ctx = (typeof TASK !== 'undefined' && TASK.listenState) ? TASK.listenState() : null;
    const a = (ctx && ctx.a != null) ? ctx.a : listenDefaultArticle();
    if (typeof TASK !== 'undefined' && TASK.listenOpen) TASK.listenOpen(a);
    view.innerHTML = `<div class="listen-page">
      <h1 class="pg-title">随身听</h1>
      <div class="ls-card">
        <button class="ls-cover" type="button" aria-label="展开《${esc(SECTIONS[a].title)}》全文阅读">
          <span class="ls-disc" aria-hidden="true"><i class="ri-headphone-line"></i></span>
          <span class="ls-art">《${esc(SECTIONS[a].title)}》</span>
          <span class="ls-vol">第 ${listenVolNo(a, 0)} 卷</span>
          <span class="ls-now">—</span>
        </button>
        <div class="ls-main">
          <div class="ls-controls" role="group" aria-label="随身听播放控制">
            <button class="ls-prev" type="button" aria-label="上一句" title="上一句"><i class="ri-play-reverse-fill" aria-hidden="true"></i><span>上一句</span></button>
            <button class="ls-play" type="button" aria-label="播放"><i class="ri-play-fill" aria-hidden="true"></i><span>播放</span></button>
            <button class="ls-stop" type="button" aria-label="停止播放" title="停止（记住当前位置，下次继续）"><i class="ri-stop-fill" aria-hidden="true"></i><span>停止</span></button>
            <button class="ls-next" type="button" aria-label="下一句" title="下一句"><span>下一句</span><i class="ri-play-fill" aria-hidden="true"></i></button>
            <button class="ls-src" type="button" aria-label="随身听范围" title="切换：全部文章 / 仅今日任务（循环）"><i class="ri-calendar-check-line" aria-hidden="true"></i><span>全部</span></button>
            <button class="ls-src ls-jump" type="button" aria-label="快速跳转" title="跳转到某篇某句（与任务模式同一弹窗）"><i class="ri-navigation-line" aria-hidden="true"></i><span>跳转</span></button>
            <button class="ls-src ls-speed" type="button" aria-label="播放语速" title="点击切换语速（0.8x / 1.0x / 1.2x / 1.5x / 2.0x）"><i class="ri-speed-line" aria-hidden="true"></i><span class="ls-speed-t">1.0×</span></button>
          </div>
          <input class="ls-seek" type="range" min="1" max="1" value="1" step="1" aria-label="句级位置条">
          <!-- 信息行 = 第二个快速跳转入口（2026-10-12 用户：这一块也要能跳「某章某句」）：
               原 <p> 升级为按钮，与 .ls-jump / #abTitle 打开同一个 #jumpPop。尾部小图标明示可点；
               不写死 aria-label —— 可见文本（「今日第 1 / 4 句 …」）本身是可访问名，读屏顺带把位置报出来。
               范围语义（全部/今日任务）不在这一层 —— 落点统一由 TASK.listenJumpTo 按当前范围分发。 -->
          <button class="ls-info" type="button" title="点按快速跳转到某篇某句（与任务模式同一弹窗）"><span class="ls-info-t">—</span><i class="ri-navigation-line" aria-hidden="true"></i></button>
          <button class="ls-expand" type="button" aria-label="展开全文阅读"><i class="ri-book-open-line" aria-hidden="true"></i><span>展开全文阅读</span></button>
        </div>
      </div>
    </div>`;
    updateListenCard();
    // 本句单词卡悬浮层：建一次（body 级， guarded）；按持久化恢复打开态；
    // 迷你条观察播放卡（滚出 95% 视口出现）。无词时 FAB 保持 hidden，恢复打开会被拒。
    try {
      ensureListenCards();
      const pref = (typeof TASK !== 'undefined' && TASK.listenCardsPref) ? TASK.listenCardsPref() : {};
      if (_lcObs) { try { _lcObs.disconnect(); } catch (e) {} _lcObs = null; }
      const lcard = view.querySelector('.ls-card');
      const mini = document.getElementById('lcMini');
      if (lcard && mini && 'IntersectionObserver' in window) {
        _lcObs = new IntersectionObserver((es) => {
          if (cur !== 'listen' || !es[0]) return;
          const show = !es[0].isIntersecting;
          mini.classList.toggle('show', show);
          try { mini.setAttribute('aria-hidden', String(!(show || lcDrawerOpen()))); } catch (e) {}
        }, { threshold: 0.05 });
        _lcObs.observe(lcard);
      }
      if (pref && pref.open) setLcDrawer(true, { save: false, focus: false });
      // 悬浮层刚建好：显式刷一遍（此前的 updateListenCard 调用发生在其之前，直接返回了）
      try { refreshListenCards(); } catch (e) {}
    } catch (e) {}
  }
  // 就地刷新卡片（paint() 每次状态变化都调）：只改文本/属性，不重建 DOM，别抢焦点。
  function updateListenCard() {
    if (cur !== 'listen') { try { hideListenCards(); } catch (e) {} return; }
    const card = document.querySelector('.ls-card');
    if (!card) return;
    const ctx = (typeof TASK !== 'undefined' && TASK.listenState) ? TASK.listenState() : null;
    if (!ctx) return;
    const a = ctx.a != null ? ctx.a : 0;
    const total = Math.max(1, ctx.total || 0);
    const at = ctx.idx >= 0 ? ctx.idx : 0;
    // 仅今日任务态：位置条按当日列表走（第 k/N 句 · 循环），篇内 ◀/▶ 不禁用（播完自动循环，不断链）
    const todayMode = ctx.src === 'today' && (ctx.todayTotal || 0) > 0;
    const src = card.querySelector('.ls-src');
    if (src) {
      src.classList.toggle('on', todayMode);
      src.innerHTML = todayMode
        ? '<i class="ri-calendar-check-line" aria-hidden="true"></i><span>今日任务</span>'
        : '<i class="ri-calendar-check-line" aria-hidden="true"></i><span>全部</span>';
      src.setAttribute('aria-label', todayMode ? '随身听范围：仅今日任务（点按切回全部）' : '随身听范围：全部文章（点按切到仅今日任务）');
    }
    const now = card.querySelector('.ls-now');
    if (now) now.textContent = ctx.idx >= 0 ? ctx.text : ('开始听《' + SECTIONS[a].title + '》');
    const play = card.querySelector('.ls-play');
    if (play) {
      play.innerHTML = ctx.playing
        ? '<i class="ri-pause-fill" aria-hidden="true"></i><span>暂停</span>'
        : '<i class="ri-play-fill" aria-hidden="true"></i><span>播放</span>';
      play.setAttribute('aria-label', ctx.playing ? '暂停' : '播放');
    }
    // 句级 ◀/▶ 的禁用态：与主站播放条一致（首句 ◀ 禁用 / 末句 ▶ 禁用；未起播 idx=-1 时 ◀ 禁用）
    const rateEl = card.querySelector('.ls-speed-t');
    if (rateEl) rateEl.textContent = (Math.round((Number(ctx.rate) || 1) * 10) / 10).toFixed(1) + '×';
    const prev = card.querySelector('.ls-prev'), next = card.querySelector('.ls-next');
    if (prev) prev.disabled = todayMode ? ctx.todayTotal <= 1 : at <= 0;
    if (next) next.disabled = todayMode ? ctx.todayTotal <= 1 : at >= total - 1;
    const seek = card.querySelector('.ls-seek');
    if (seek) { seek.max = String(todayMode ? ctx.todayTotal : total); seek.value = String(todayMode ? ctx.todayPos + 1 : at + 1); }
    const info = card.querySelector('.ls-info-t');
    if (info) info.textContent = todayMode
      ? `今日${posOf(ctx.todayPos + 1, ctx.todayTotal)} · 播完自动循环`
      : `${posOf(at + 1, total)} · 还剩 ${Math.max(0, total - at - 1)} 句`;
    const art = card.querySelector('.ls-art');
    if (art) art.textContent = `《${SECTIONS[a].title}》`;
    const vol = card.querySelector('.ls-vol');
    if (vol) vol.textContent = `第 ${listenVolNo(a, at)} 卷`;
    // 本句单词卡联动（paint 每次状态变化都到这里；refresh 内部按 key 差分，无变化不碰 DOM）
    try { refreshListenCards(); } catch (e) {}
  }

  /* ---- 随身听 · 本句单词卡悬浮层（2026-10-04 方案 B，2026-10-07 上下反转：抽屉顶挂）----
     卡片 HTML 由 TASK.listenCards() 组装（读 wordsOfSent/VOCAB），这里只管挂载/显隐/联动。
     刷新入口是 updateListenCard（paint 每次状态变化都调，见末尾追加）；离开路由/展开全屏时收起。
     动效与 z 序照 demo：scrim(70) < 迷你条(75) < 抽屉(80)。桌面 TabBar 在左侧栏（不挡抽屉）；
     移动端 TabBar(z=300) 抽屉一开就整条滑出视口（CSS 里 body.dw-open .sidenav），
     --tabbar-h 同时归零，迷你条落屏底、抽屉收回报高。 */
  var _lcObs = null, _lcLast = '', _lcOff = true, _lcTouchOn = false, _lcSwapSeq = 0;
  function listenCardsEls() {
    return {
      fab: document.getElementById('lcFab'),
      badge: document.getElementById('lcFabN'),
      scrim: document.getElementById('lcScrim'),
      drawer: document.getElementById('lcDrawer'),
      grid: document.getElementById('lcGrid'),
      title: document.getElementById('lcTitle'),
      words: document.getElementById('lcWords'),
      mini: document.getElementById('lcMini'),
      sent: document.getElementById('lcSent'),
      rows: document.getElementById('lcRows'),
    };
  }
  function ensureListenCards() {
    if (document.getElementById('lcDrawer')) return;
    document.body.insertAdjacentHTML('beforeend',
      '<button id="lcFab" type="button" aria-label="本句单词卡" hidden><i class="ri-bank-card-line" aria-hidden="true"></i>本句单词卡 <span class="fab-n" id="lcFabN">0</span></button>' +
      '<div id="lcScrim" class="scrim"></div>' +
      '<div id="lcMini" aria-hidden="true">' +
        '<div class="mb-bar">' +
          '<button type="button" class="mb-prev" aria-label="上一句"><i class="ri-play-reverse-fill" aria-hidden="true"></i></button>' +
          '<button type="button" class="mb-play" aria-label="播放"><i class="ri-play-fill" aria-hidden="true"></i></button>' +
          '<button type="button" class="mb-next" aria-label="下一句"><i class="ri-play-fill" aria-hidden="true"></i></button>' +
        '</div>' +
        '<div class="mb-roll" id="lcSent"><div class="mb-rows" id="lcRows"></div></div>' +
      '</div>' +
      '<section id="lcDrawer" role="dialog" aria-modal="true" aria-label="本句单词卡">' +
        '<div class="dw-head"><h2 id="lcTitle">本句单词卡</h2>' +
        '<span class="r-badge fav-badge" id="lcWords" title="本句目标词数"></span>' +
        '<button class="ls-collapse" type="button" id="lcClose" aria-label="收起" title="收起（播放继续）"><i class="ri-arrow-down-s-line" aria-hidden="true"></i><span>收起</span></button></div>' +
        '<div class="dw-body lc-grid" id="lcGrid"></div>' +
      '</section>');
    wireListenCardsOnce();
  }
  function lcDrawerOpen() { const d = document.getElementById('lcDrawer'); return !!(d && d.classList.contains('open')); }
  function setLcDrawer(open, opts) {
    const o = opts || {};
    const E = listenCardsEls();
    if (!E.drawer) return;
    if (open) {
      // 无可渲染的卡：不出空抽屉（FAB 本来就是 hidden 的，这里是持久化恢复路径的兜底）
      let n = -1;
      try { n = (TASK.listenCards().count) || 0; } catch (e) { n = -1; }
      if (n <= 0) return;
    }
    document.body.classList.toggle('dw-open', open);
    E.drawer.classList.toggle('open', open);
    if (E.scrim) E.scrim.classList.toggle('on', open);
    if (E.mini) E.mini.setAttribute('aria-hidden', open ? 'false' : String(!E.mini.classList.contains('show')));
    if (o.save !== false) { try { TASK.listenCardsPrefSet({ open: open }); } catch (e) {} }
    if (open) {
      if (o.focus !== false) { const c = document.getElementById('lcClose'); if (c) { try { c.focus({ preventScroll: true }); } catch (e) {} } }
    } else if (o.focus !== false) {
      const f = document.getElementById('lcFab');
      if (f && !f.hidden) { try { f.focus({ preventScroll: true }); } catch (e) {} }
    }
    _lcLast = '';   // 开合切显隐：下一次刷新强制走一遍（徽标/句文/标题同步）
    // 抽屉与迷你条现在是一条边贴在一起的（底挂）：开合会改迷你条的高度（移动端 dw-open 时
    // 底栏归零、自己补 safe-area），--lc-mini-h 必须当场重量一次，否则抽屉底边停在旧高度上，
    // 要么压住三颗切句键、要么跟字幕之间漏一条缝。
    try { positionListenMini(); } catch (e) {}
    try { refreshListenCards(); } catch (e) {}
  }
  function hideListenCards() {
    if (_lcOff) return;
    _lcOff = true;
    _lcLast = '';
    const E = listenCardsEls();
    if (E.fab) E.fab.hidden = true;
    if (E.mini) { E.mini.classList.remove('show'); E.mini.setAttribute('aria-hidden', 'true'); }
    if (E.drawer && E.drawer.classList.contains('open')) {
      document.body.classList.remove('dw-open');
      E.drawer.classList.remove('open');
      if (E.scrim) E.scrim.classList.remove('on');
    }
    if (_lcObs) { try { _lcObs.disconnect(); } catch (e) {} _lcObs = null; }
  }
  /* ---- 字幕滚动窗：整表一次渲（TASK.listenRoll），切句只挪高亮 + rAF 平滑滚到当前句居中。
     缓动与全站统一 var(--ease-move)；reduced-motion / 换篇 / 切 today 直接落位。 ---- */
  var _lcRollSig = '', _lcRollCurG = -1, _lcRollRaf = 0;
  function lcEase(t) {
    const x1 = .22, y1 = .61, x2 = .36, y2 = 1;
    let u = t;
    for (let i = 0; i < 5; i++) {
      const x = 3 * u * (1 - u) * (1 - u) * x1 + 3 * u * u * (1 - u) * x2 + u * u * u - t;
      const dx = 3 * (1 - u) * (1 - u) * x1 + 6 * u * (1 - u) * (x2 - x1) + 3 * u * u * (1 - x2);
      if (Math.abs(dx) < 1e-6) break;
      u -= x / dx;
    }
    u = Math.max(0, Math.min(1, u));
    return 3 * u * (1 - u) * (1 - u) * y1 + 3 * u * u * (1 - u) * y2 + u * u * u;
  }
  function lcRowCenter(row, roll) {
    const wr = row.getBoundingClientRect(), rr = roll.getBoundingClientRect();
    return wr.top - rr.top + roll.scrollTop + wr.height / 2;
  }
  function lcScrollToCur(instant) {
    const roll = document.getElementById('lcSent');
    const row = roll && roll.querySelector('.mb-row.cur');
    if (!roll || !row) return;
    /* 窄屏的三键排是浮在字幕窗下沿的玻璃（单词从它底下穿过去），所以「居中」要按
       露出来的那条带算，不能按整窗算 —— 否则当前句的下半截永远压在玻璃键底下。
       顶边那条 mask 渐隐带同样不算进净带：字落进去就是淡的（2026-10-07 用户截图
       「当前句太靠上看不清」，实测 4 行长句被裁掉 16px 又叠在渐隐里）。
       带宽取自 CSS 的 --lc-fade-top，样式和滚动只有一个口径。 */
    const bar = roll.parentNode.querySelector('.mb-bar');
    let occ = 0;
    if (bar && getComputedStyle(bar).position === 'absolute') {
      const br = bar.getBoundingClientRect(), rr = roll.getBoundingClientRect();
      // 只有「压在窗口下沿」的按键排才需要纵向避让；桌面那三颗是浮在右端、纵向居中的，
      // 按底部遮挡算会把字幕整个顶到窗口上半截去。
      if (br.top > rr.top + rr.height / 2) occ = Math.max(0, rr.bottom - br.top);
    }
    const fadeTop = parseFloat(getComputedStyle(roll).getPropertyValue('--lc-fade-top')) || 0;
    const max = Math.max(0, roll.scrollHeight - roll.clientHeight);
    const target = Math.max(0, Math.min(max,
      lcRowCenter(row, roll) - (roll.clientHeight - occ + fadeTop) / 2));
    if (_lcRollRaf) { cancelAnimationFrame(_lcRollRaf); _lcRollRaf = 0; }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = roll.scrollTop, dy = target - from;
    if (instant || reduce || Math.abs(dy) < 1) { roll.scrollTop = target; return; }
    const t0 = performance.now(), D = 320;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / D);
      roll.scrollTop = from + dy * lcEase(p);
      _lcRollRaf = p < 1 ? requestAnimationFrame(step) : 0;
    };
    _lcRollRaf = requestAnimationFrame(step);
  }
  function lcSyncRoll(st) {
    const E = listenCardsEls();
    if (!E.rows || st.g == null) return;
    const sig = [st.a, st.src, st.todayTotal].join('|');
    let row = (sig === _lcRollSig) ? E.rows.querySelector('.mb-row[data-g="' + st.g + '"]') : null;
    if (!row) {
      // 换篇 / 切 today / 首进：整表重渲并瞬移居中（重建必跳帧，所以只在签名变化时做）
      _lcRollSig = sig; _lcRollCurG = st.g;
      let roll = null;
      try { roll = TASK.listenRoll(); } catch (e) { return; }
      E.rows.innerHTML = roll ? roll.html : '';
      row = E.rows.querySelector('.mb-row[data-g="' + st.g + '"]');
      lcScrollToCur(true);
      return;
    }
    if (st.g !== _lcRollCurG) {
      const old = E.rows.querySelector('.mb-row.cur');
      if (old) { old.classList.remove('cur'); const os = old.querySelector('.sent'); if (os) os.classList.remove('playing'); }
      row.classList.add('cur');
      const ns = row.querySelector('.sent');
      if (ns) ns.classList.add('playing');
      _lcRollCurG = st.g;
    }
    lcScrollToCur(false);
  }
  const LC_EMPTY_HTML = '<div class="lc-empty"><i class="ri-music-2-line" aria-hidden="true"></i><span>本句无目标词，继续听</span></div>';
  function refreshListenCards() {
    const E = listenCardsEls();
    if (!E.drawer) return;
    // 离开随身听路由 / 展开全屏：悬浮层全部收起（只收视觉，不写 prefs；回来按 prefs 恢复）
    if (cur !== 'listen') { hideListenCards(); return; }
    let st = null;
    try { st = TASK.listenState(); } catch (e) { return; }
    if (!st || st.expanded) { hideListenCards(); return; }
    _lcOff = false;
    let cards = null;
    try { cards = TASK.listenCards(); } catch (e) { return; }
    if (!cards) return;
    const open = lcDrawerOpen();
    // FAB：无目标词隐藏（关着时不给开空抽屉的入口；开着时抽屉内显占位，见下）。
    const fabHidden = cards.count <= 0;
    if (E.fab.hidden !== fabHidden) E.fab.hidden = fabHidden;
    if (E.badge && E.badge.textContent !== String(cards.count)) E.badge.textContent = String(cards.count);
    // 持久化恢复补位：boot / 回路由 / 退全屏时若恰逢无词句，setLcDrawer(true) 会被拒开，
    // 抽屉从此一直关着。pref.open 此时仍是 true（手动关会写成 false），等有词句就补开。
    if (!open && cards.count > 0) {
      let wantOpen = false;
      try { wantOpen = !!(TASK.listenCardsPref() && TASK.listenCardsPref().open); } catch (e) {}
      if (wantOpen) { setLcDrawer(true, { save: false, focus: false }); return; }
    }
    // 无目标词句：抽屉若开着不再自动收起（收起只由用户操作 / 离路由 / 全屏触发），
    // 内部改显占位；播到有词句会自动刷新卡片。
    // key 含篇号：today 模式跨篇同局部句号+同词数时不漏刷（a 变了卡必变）
    const key = [st.a, st.idx, st.playing, cards.count, open ? 1 : 0].join('|');
    if (key === _lcLast) return;
    _lcLast = key;
    // 迷你条播放态（显隐由 CSS：抽屉开强制，平时走 IO；这里只同步内容，不抢焦点）
    const mbPlay = E.mini.querySelector('.mb-play');
    if (mbPlay) {
      const g = st.playing ? '<i class="ri-pause-fill" aria-hidden="true"></i>' : '<i class="ri-play-fill" aria-hidden="true"></i>';
      if (mbPlay.innerHTML !== g) mbPlay.innerHTML = g;
      mbPlay.setAttribute('aria-label', st.playing ? '暂停' : '播放');
    }
    // 迷你条 ◀/▶ 禁用态与播放卡同口径（首句 ◀ 禁 / 末句 ▶ 禁；今日循环态不禁用）
    const todayMode = st.src === 'today' && (st.todayTotal || 0) > 0;
    const at = st.idx >= 0 ? st.idx : 0, total = Math.max(1, st.total || 0);
    const mbPrev = E.mini.querySelector('.mb-prev'), mbNext = E.mini.querySelector('.mb-next');
    if (mbPrev) mbPrev.disabled = todayMode ? st.todayTotal <= 1 : at <= 0;
    if (mbNext) mbNext.disabled = todayMode ? st.todayTotal <= 1 : at >= total - 1;
    // 抽屉标题（2026-10-07 用户第三次改）：「第 xx / xxx 句」+ 目标词数量胶囊，两截各写各的；
    // 句号与 ◀/▶ 禁用判断同源（同一个 at/total），迷你条那颗 .mb-pos 角标本轮整颗拆掉 ——
    // 用户：「这是重复信息」。
    const titleTxt = posOf(at + 1, total);
    const empty = cards.count <= 0;
    const wordsTxt = `本句目标词 ${cards.count}`;
    if (E.title && E.title.textContent !== titleTxt) E.title.textContent = titleTxt;
    if (E.words && E.words.textContent !== wordsTxt) E.words.textContent = wordsTxt;
    lcSyncRoll(st);
    // 抽屉开着：淡入刷新卡片 + 回顶（约 170ms）。渲染的是调度那一刻的快照，
    // 令牌只让最后一次调度生效 —— 旧实现在超时里重读实时状态，任何提前 return
    // 都会把 .swap（透明态）和旧卡永久卡死（表现为卡片概率不显示/切句不更新）。
    // 内容没变（如 播放/暂停 翻转 key）不触发 fade，避免无意义闪烁。
    if (open && E.grid) {
      const bodyHtml = empty ? LC_EMPTY_HTML : cards.html;
      if (!E.grid.innerHTML) {
        E.grid.innerHTML = bodyHtml;
        E.grid._lcHtml = bodyHtml;
        E.grid.scrollTop = 0;
      } else if (E.grid._lcHtml !== bodyHtml) {
        const seq = ++_lcSwapSeq;
        E.grid.classList.add('swap');
        setTimeout(() => {
          if (seq !== _lcSwapSeq) return;   // 已被更新的调度接管，swap 由那次负责清
          const g2 = document.getElementById('lcGrid');
          if (!g2) return;
          g2.innerHTML = bodyHtml;
          g2._lcHtml = bodyHtml;
          g2.scrollTop = 0;
          g2.classList.remove('swap');
        }, 170);
      } else if (E.grid.classList.contains('swap')) {
        /* 屏上这版内容已经就是目标内容，但场上还有一次在飞的换卡调度（它手上抓的是上一句的
           html）—— 只把令牌加一作废它、顺手撤回透明态，绝不能再走一遍 170ms。
           触发路径正是「循环重播」：句 1 播完 completion 先把 idx 推到句 2（排了一次 swap），
           紧接着循环分支把 idx 拉回句 1（内容与屏上相同）—— 旧实现这里 `same` 直接什么都不做，
           令牌没动，170ms 后那次旧调度照样把句 2 的卡糊上来：用户看到的就是
           「重复播放，第二遍显示的是下一句的单词卡」（2026-12-04 报）。 */
        _lcSwapSeq++;
        E.grid.classList.remove('swap');
      }
    }
  }
  function wireListenCardsOnce() {
    const E = listenCardsEls();
    if (!E.drawer || E.drawer._lcWired) return;
    E.drawer._lcWired = true;
    E.fab.addEventListener('click', () => setLcDrawer(true));
    E.scrim.addEventListener('click', () => setLcDrawer(false));
    E.drawer.querySelector('#lcClose').addEventListener('click', () => setLcDrawer(false));
    // 辨析展开（照 demo：.open 翻表 + aria；0fr→1fr 动效在 CSS 侧）
    E.drawer.addEventListener('click', (e) => {
      const t = e.target.closest('.cmp-toggle');
      if (!t) return;
      const box = t.closest('.cmp');
      if (!box) return;
      const open = box.classList.toggle('open');
      t.setAttribute('aria-expanded', String(open));
    });
    const mb = (sel, fn) => { const b = E.mini.querySelector(sel); if (b) b.addEventListener('click', fn); };
    mb('.mb-prev', () => { try { TASK.listenSentenceStep(-1); } catch (e) {} });
    mb('.mb-next', () => { try { TASK.listenSentenceStep(1); } catch (e) {} });
    mb('.mb-play', () => { try { TASK.listenToggle(); } catch (e) {} });
    /* 歌词点选（2026-12-04「类似听歌 app 的滚动字幕」）：听歌 app 的歌词点哪句就唱哪句。
       挂委托在 .mb-rows 上 —— 整表会被 listenRoll 重渲，容器本身不变。
       落点走 TASK.listenJumpTo：它已经处理好「今日任务范围内保持队列 / 范围外切回全部」
       两档（同快速跳转弹窗的一条路），这里不另开分支。 */
    if (E.rows) {
      E.rows.addEventListener('click', (e) => {
        const row = e.target && e.target.closest ? e.target.closest('.mb-row') : null;
        if (!row) return;
        const g = Number(row.getAttribute('data-g'));
        if (!Number.isFinite(g)) return;
        try { TASK.listenJumpTo(g); } catch (err) {}
      });
    }
  }
  // iOS 真机：overflow:hidden 锁不住橡皮筋滚动。抽屉开时，非抽屉内容区的 touchmove 一律吃掉；
  // 抽屉内容区（.dw-body）放行。click 不受影响。
  if (!window.__lcTouchGuard) {
    window.__lcTouchGuard = true;
    document.addEventListener('touchmove', (e) => {
      if (!document.body.classList.contains('dw-open')) return;
      const t = e.target && e.target.closest ? e.target.closest('#lcDrawer .dw-body') : null;
      if (!t) { try { e.preventDefault(); } catch (err) {} }
    }, { passive: false });
  }
  // Esc 不在这里挂监听：抽屉收在最上层由 index.html 的浮层栈（OVERLAY_STACK）统一裁决 ——
  // 以前这里挂一颗、#mePop 再挂一颗，主站内联脚本（注册更早）那颗先跑，
  // 清单里又没有抽屉，于是一次 Esc 把「抽屉 + 全屏收起」两层全收了。
  window.APP3 = Object.assign(window.APP3, { renderListen, updateListenCard });

  /* 登录锁定页（2026-09-30）：未登录打开学习数据/单词本时显示。复用随身听卡片样式，
     主按钮直达「我的」登录浮窗；随身听本身无需登录（见 ls-info 最后一句）。 */
  function renderLocked(view, which) {
    const isWords = which === 'words';
    view.innerHTML = `<div class="listen-page">
      <h1 class="pg-title">${isWords ? '单词本' : '学习数据'}</h1>
      <div class="ls-card">
        <button class="ls-cover" type="button" aria-label="登录后使用">
          <span class="ls-disc" aria-hidden="true"><i class="ri-lock-line" aria-hidden="true"></i></span>
          <span class="ls-art">${isWords ? '登录后使用单词本' : '登录后查看学习数据'}</span>
          <span class="ls-vol">与词汇真经站同一账号</span>
          <span class="ls-now">—</span>
        </button>
        <div class="ls-main">
          <div class="ls-controls" role="group" aria-label="登录">
            <button class="ls-play" type="button" id="lockLoginBtn"><i class="ri-login-box-line" aria-hidden="true"></i><span>去登录</span></button>
          </div>
          <p class="ls-info">无需登录可直接用：随身听（全部文章）、攻词、词伙表、故事脉络。登录后可同步阅读进度、学习数据与单词本。</p>
        </div>
      </div>
    </div>`;
    const b = view.querySelector('#lockLoginBtn');
    if (b) b.addEventListener('click', () => {
      // 2026-09-30：改调统一登录弹窗（不再开 mePop 内嵌表单）。延迟一拍避开点击冒泡期的误关。
      setTimeout(() => { try { openLoginModal(); } catch (e) {} }, 0);
    });
  }
  window.APP3 = Object.assign(window.APP3, { renderLocked });

  /* ---- 3.0 单词本（M3，PRD §6）----
     宇宙 = 文章标记里出现过的全部目标词（真实数据 3245）。索引一次建好、按 SECTIONS 缓存。 */
  function wordIndex() {
    if (_wordIndex && _wordIndexFor === SECTIONS) return _wordIndex;
    const idx = {}, order = [];
    for (let a = 0; a < SECTIONS.length; a++) {
      const scope = window.ShadowPlan.articleScope(SECTIONS, a);
      scope.forEach((gi) => {
        (TASK.sentWordsOf(gi) || []).forEach((w) => {
          let e = idx[w];
          if (!e) { e = idx[w] = { count: 0, sents: [] }; order.push(w); }
          e.count++; e.sents.push(gi);
        });
      });
    }
    _wordIndex = idx; _wordIndexOrder = order; _wordIndexFor = SECTIONS;
    return idx;
  }
  function wordIndexOrder() { wordIndex(); return _wordIndexOrder; }
  // 全局句号 → {a, pi, ti}
  function sentPos(gi) {
    let n = 0;
    for (let a = 0; a < SECTIONS.length; a++) {
      const paras = SECTIONS[a].paragraphs;
      for (let p = 0; p < paras.length; p++) {
        if (gi < n + paras[p].length) return { a: a, pi: p, ti: gi - n };
        n += paras[p].length;
      }
    }
    return { a: 0, pi: 0, ti: 0 };
  }
  // 段所属「卷」号（subheads 非空处 = 每卷第一段；§6.2 的「第 N 卷」）
  function volNo(a, pi) {
    const sh = (SECTIONS[a] && SECTIONS[a].subheads) || [];
    let v = 0;
    for (let k = 0; k <= pi && k < sh.length; k++) if (sh[k]) v++;
    return Math.max(1, v);
  }
  function volStartPara(a, pi) {
    const sh = (SECTIONS[a] && SECTIONS[a].subheads) || [];
    for (let k = Math.min(pi, sh.length - 1); k >= 0; k--) if (sh[k]) return k;
    return 0;
  }
  // 句在「本卷内」的序号（§6.4 的「第 K 句」）
  function sentNoInVol(a, pi, ti) {
    const start = volStartPara(a, pi);
    let n = 0;
    for (let k = start; k < pi; k++) n += SECTIONS[a].paragraphs[k].length;
    return n + ti + 1;
  }
  /* 词的「状态」只剩接触账（2026-10-10 ② 下线「连状态系统一起删」）：见没见过（有没有槽）
     · 接触几次 · 最近一次什么时候。原五态分档与整套筛选退役，页面上不再有档位。 */
  function wordSlot(w, st) {
    return st && st.words ? (st.words[w] || null) : null;
  }
  function wordZh(w) {
    const v = (typeof VOCAB !== 'undefined' && VOCAB && VOCAB[w]) || {};
    const m = String(v.m || '').replace(/^\s*[a-z]+\.\s*/i, '').trim();
    return m ? m.split(/[；;]/)[0].trim() : '';
  }
  let _wq = '', _wCh = 'all', _wStatus = 'all', _wSort = 'default';
  let _wordsFiltered = null, _wordsFilteredFor = null;
  function wordChapters(w) {
    const out = [];
    try {
      const cs = (typeof CHAPTERS !== 'undefined' && Array.isArray(CHAPTERS)) ? CHAPTERS : [];
      cs.forEach((c, i) => { if (c && Array.isArray(c.words) && c.words.indexOf(w) >= 0) out.push(i); });
    } catch (e) {}
    return out;
  }
  function filteredWords(st) {
    const q = _wq.trim();
    const matcher = (typeof window.searchMatch === 'function') ? window.searchMatch : null;
    let list = wordIndexOrder().slice();
    if (_wCh !== 'all') {
      const ci = Number(_wCh);
      list = list.filter((w) => wordChapters(w).indexOf(ci) >= 0);
    }
    if (_wStatus !== 'all') {
      list = list.filter((w) => {
        const slot = wordSlot(w, st);
        const reps = slot ? (slot.reps || 0) : 0;
        if (_wStatus === 'seen') return !!slot && reps > 0;
        if (_wStatus === 'unseen') return !slot || reps === 0;
        if (_wStatus === 'mastered') return reps >= 12;
        return true;
      });
    }
    if (q) {
      const ql = q.toLowerCase();
      list = list.filter((w) => {
        const v = (typeof VOCAB !== 'undefined' && VOCAB && VOCAB[w]) || {};
        const found = matcher ? matcher(q, [w, v.m, v.note, v.ex, v.exZh]) : (w.indexOf(ql) >= 0 || String(v.m || '').indexOf(q) >= 0);
        /* 查中文「马车」→ 同义/近义词（wagon / carriage / cart）也能被搜到：命中释义后附带词条关联 */
        return found;
      });
    }
    if (_wSort === 'reps') {
      list.sort((a, b) => {
        const ra = (wordSlot(a, st) && wordSlot(a, st).reps) || 0;
        const rb = (wordSlot(b, st) && wordSlot(b, st).reps) || 0;
        return (rb - ra) || (a < b ? -1 : a > b ? 1 : 0);
      });
    } else if (_wSort === 'recent') {
      list.sort((a, b) => {
        const aa = (wordSlot(a, st) && wordSlot(a, st).lastContactAt) || 0;
        const bb = (wordSlot(b, st) && wordSlot(b, st).lastContactAt) || 0;
        return (bb - aa) || (a < b ? -1 : a > b ? 1 : 0);
      });
    }
    _wordsFiltered = list;
    return list;
  }
  function rowHtml(w, st) {
    const e = wordIndex()[w];
    const pos = sentPos(e.sents[0]);
    const a = pos.a;
    const s = wordSlot(w, st);
    const pill = s ? `接触 ${s.reps || 0} 次` : '还没见过';
    const relt = (s && s.lastContactAt) ? rel(s.lastContactAt) : '还没学过';
    /* 2026-10-17 用户「卡片等高、排版简约」：原来三条信息压成两行——时间并进 meta 行，
       行高固定 66，整页卡片一样高。2026-12-18：补中文释义。 */
    const meta = `${esc(SECTIONS[a].title)} · 第 ${volNo(a, pos.pi)} 卷 · 出现 ${e.count} 次 · ${relt}`;
    const zh = wordZh(w);
    return `<li class="wb-item">
      <button class="wb-row" type="button" data-w="${esc(w)}" aria-expanded="false">
        <span class="wr-head"><span class="wr-word">${esc(w)}</span><span class="wr-zh">${esc(zh)}</span><span class="wr-pill">${pill}</span></span>
        <span class="wr-meta">${meta}</span>
      </button>
    </li>`;
  }
  function paintWordsList() {
    const view = document.querySelector('.words-page');
    if (!view) return;
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const all = wordIndexOrder();
    const list = filteredWords(st);
    const shown = Math.min(_wordsShown, list.length);
    const listEl = view.querySelector('.wb-list');
    if (listEl) listEl.innerHTML = list.slice(0, shown).map((w) => rowHtml(w, st)).join('')
      || '<li class="wb-empty wq-empty">没有匹配的词<div class="wq-empty-btns"><button type="button" class="wb-clear">清除搜索/筛选</button></div></li>';
    const clearBtn = view.querySelector('.wb-clear');
    if (clearBtn) clearBtn.onclick = () => {
      _wq = ''; _wCh = 'all'; _wStatus = 'all'; _wSort = 'default'; _wordsShown = W_BATCH;
      const si = document.getElementById('wSearch'); if (si) si.value = '';
      const c = document.getElementById('wCh'); if (c) c.value = 'all';
      const stl = document.getElementById('wSt'); if (stl) stl.value = 'all';
      const so = document.getElementById('wSort'); if (so) so.value = 'default';
      paintWordsList();
    };
    const oldMore = view.querySelector('.wb-more');
    if (oldMore) oldMore.remove();
    if (shown < list.length) {
      const btn = document.createElement('button');
      btn.className = 'wb-more'; btn.type = 'button';
      btn.textContent = `加载更多（还剩 ${list.length - shown} 个）`;
      view.insertBefore(btn, view.querySelector('.wb-foot'));
    }
    const cnt = document.getElementById('wbCount');
    if (cnt) {
      const seenN = all.filter((w) => { const sl = wordSlot(w, st); return sl && (sl.reps || 0) > 0; }).length;
      const filtered = (_wq.trim() || _wCh !== 'all' || _wStatus !== 'all') ? `筛选出 ${list.length} 个 · ` : '';
      cnt.textContent = `${filtered}共 ${all.length} 个唯一目标词 · 已接触 ${seenN} 个`;
    }
    const rw = document.getElementById('wRecent');
    if (rw && typeof window.recentChipsHtml === 'function') rw.innerHTML = window.recentChipsHtml();
    const rwChips = view.querySelectorAll('#wRecent .recent-chip');
    rwChips.forEach((ch) => { ch.addEventListener('click', () => {
      const w = ch.getAttribute('data-recent') || '';
      _wq = w; _wordsShown = W_BATCH;
      const si = document.getElementById('wSearch'); if (si) si.value = w;
      paintWordsList();
    }); });
  }
  function renderWords(view) {
    if (typeof dataReady === 'undefined' || !dataReady) { view.innerHTML = loadingHtml('words'); return; }
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const chapters = (typeof CHAPTERS !== 'undefined' && Array.isArray(CHAPTERS)) ? CHAPTERS : [];
    const chOpts = '<option value="all">全部章节</option>' + chapters.map((c, i) => `<option value="${i}">${esc(c.title || c.name || '')}</option>`).join('');
    view.innerHTML = `<div class="words-page">
      <h1 class="pg-title">单词本</h1>
      <p class="wb-hint wb-scope">我的接触记录：与词库「全部词库」是同一批词（同一份目标词表）。词库=课文词表，单词本=我的接触记录（见过几次、最近什么时候）；搜索支持英文、中文、部分拼写与模糊匹配。</p>
      <div class="wb-tools">
        <input class="cl-search wb-search" id="wSearch" type="search" enterkeyhint="search" placeholder="搜英文或中文，如 马车 / wag / 污染" aria-label="搜索单词本" autocomplete="off" value="${esc(_wq)}">
        <div class="wb-filters">
          <span class="wb-sel-wrap"><select id="wCh" class="wb-sel" aria-label="按章节筛选">${chOpts}</select></span>
          <span class="wb-sel-wrap"><select id="wSt" class="wb-sel" aria-label="按接触状态筛选">
            <option value="all">全部状态</option><option value="seen">已接触</option><option value="unseen">未接触</option><option value="mastered">已进保温</option>
          </select></span>
          <span class="wb-sel-wrap"><select id="wSort" class="wb-sel" aria-label="排序">
            <option value="default">按出现顺序</option><option value="reps">按接触次数（多→少）</option><option value="recent">按最近接触（新→旧）</option>
          </select></span>
        </div>
      </div>
      <div id="wRecent" class="recent-wrap"></div>
      <p class="wb-hint" id="wbCount"></p>
      <ul class="wb-list" aria-label="单词列表"></ul>
      <p class="wb-foot wb-hint">点词行看原文语境、去原文定位，也能把词加入复习或标记已掌握。这里不是背单词的入口，是查「我到底会没会」的地方。</p>
    </div>`;
    const chSel = document.getElementById('wCh'); if (chSel) chSel.value = _wCh;
    const stSel = document.getElementById('wSt'); if (stSel) stSel.value = _wStatus;
    const soSel = document.getElementById('wSort'); if (soSel) soSel.value = _wSort;
    let t = null;
    const si = document.getElementById('wSearch');
    if (si) si.addEventListener('input', (e) => {
      const v = e.target.value;
      clearTimeout(t);
      t = setTimeout(() => {
        _wq = v; _wordsShown = W_BATCH;
        try {
          if (v.trim() && typeof window.recentRecord === 'function') {
            const stNow = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
            const hits = filteredWords(stNow);
            if (hits.length && hits.length <= 3) hits.forEach((w) => window.recentRecord(w, 'words-search'));
          }
        } catch (er) {}
        paintWordsList();
      }, 120);
    });
    if (chSel) chSel.addEventListener('change', () => { _wCh = chSel.value; _wordsShown = W_BATCH; paintWordsList(); });
    if (stSel) stSel.addEventListener('change', () => { _wStatus = stSel.value; _wordsShown = W_BATCH; paintWordsList(); });
    if (soSel) soSel.addEventListener('change', () => { _wSort = soSel.value; _wordsShown = W_BATCH; paintWordsList(); });
    paintWordsList();
  }
  /* 2026-10-15 性能：「加载更多」只追加新一批。原来走 window.APP3.route() 整页重渲 ——
     每点一次都把已渲染的几百行重新 map 一遍（O(n²)，点到最后一次要重建 3000+ 行）。
     行点击本来就是 document 级代理（.wb-row），追加不会丢事件；顺带不再把滚动甩回顶部。 */
  function appendWordsBatch(btn) {
    const listEl = document.querySelector('.words-page .wb-list');
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const all = (typeof filteredWords === 'function' ? filteredWords(st) : null) || wordIndexOrder();
    const prev = Math.min(_wordsShown, all.length);
    _wordsShown = Math.min(_wordsShown + W_BATCH, all.length);
    if (listEl) listEl.insertAdjacentHTML('beforeend', all.slice(prev, _wordsShown).map((w) => rowHtml(w, st)).join(''));
    const left = all.length - _wordsShown;
    if (left > 0) btn.textContent = `加载更多（还剩 ${left} 个）`;
    else btn.remove();
  }
  window.APP3 = Object.assign(window.APP3, { renderWords });

  /* ---- 3.0 词伙表（2026-10-17）----
     数据来自 data/collocations.json：3.0 全书 3320 条，能挂到课文目标词的（已覆盖）排前面，
     挂不上的排最后并置灰。懒加载：只有进这一页才拉，不拖慢首屏。 */
  const CL_BATCH = 100;
  let _clShown = CL_BATCH, _clQ = '', _clLoading = false, _clError = '';
  function clListHtml(list) {
    const shown = Math.min(_clShown, list.length);
    let out = '', header = false;
    for (let i = 0; i < shown; i++) {
      const r = list[i];
      if (!r.c && !header) {
        header = true;
        const off = list.reduce((n, x) => n + (x.c ? 0 : 1), 0);
        out += `<li class="cl-sec">未覆盖 · 书里有、六篇课文没用到（${off} 条）</li>`;
      }
      const ws = (r.w || []).slice(0, 2).join(' / ');
      out += `<li class="wb-row cl-row${r.c ? '' : ' off'}">
        <span class="cl-top"><span class="cl-en">${esc(r.e)}</span><span class="cl-zh">${esc(r.z)}</span>${ws ? `<span class="cl-w">${esc(ws)}</span>` : ''}</span></li>`;
    }
    return out || '<li class="cl-sec">没有匹配的词伙</li>';
  }
  function paintCollocList() {
    const ul = document.getElementById('clList');
    if (!ul) return;
    const all = (typeof COLLOCS !== 'undefined' && COLLOCS) || [];
    /* 数据还没回来（或路由重渲时 fetch 仍在飞）：保持「加载中…」，别先画一个「共 0 条」的假口径。
       全量并行下 route() 可能重渲一次，第二次进来时 _clLoading=true，这里必须继续等。 */
    if (!all.length && !_clError) {
      const c0 = document.getElementById('clCount');
      if (c0) c0.textContent = '加载中…';
      return;
    }
    const q = _clQ.trim();
    const ql = q.toLowerCase();
    const matcher = (typeof window.searchMatch === 'function') ? window.searchMatch : null;
    const list = q ? all.filter((r) => {
      const fields = [r.e, r.z, (r.w || []).join(' ')];
      return matcher ? matcher(q, fields) : fields.join(' ').toLowerCase().includes(ql);
    }) : all;
    if (q && list.length && list.length <= 5) {
      try {
        if (typeof window.recentRecord === 'function') {
          const seenC = {};
          list.forEach((r) => {
            const fw = (r.w && r.w[0]) ? String(r.w[0]).trim().toLowerCase() : '';
            if (fw && !seenC[fw] && (typeof VOCAB === 'undefined' || !VOCAB || VOCAB[fw])) { seenC[fw] = 1; window.recentRecord(fw, 'collocations-search'); }
          });
        }
      } catch (er) {}
    }
    ul.innerHTML = clListHtml(list);
    const more = document.getElementById('clMore');
    if (more) {
      const left = list.length - Math.min(_clShown, list.length);
      more.hidden = left <= 0;
      if (left > 0) more.textContent = `加载更多（还剩 ${left} 条）`;
    }
    const cnt = document.getElementById('clCount');
    if (cnt) {
      const cov = all.reduce((n, r) => n + (r.c ? 1 : 0), 0);
      cnt.textContent = _clError ? _clError
        : (q ? `匹配 ${list.length} 条（共 ${all.length} 条）`
             : `共 ${all.length} 条 · 已覆盖 ${cov} 条 · 未覆盖 ${all.length - cov} 条`);
    }
    const jump = document.getElementById('clJump');
    if (jump) {
      const firstOff = all.findIndex((r) => !r.c);
      const usable = !q && firstOff >= 0 && firstOff > 0;
      jump.hidden = !usable;
      if (usable) jump.textContent = `跳到未覆盖（${all.length - firstOff} 条）`;
    }
    const rw = document.getElementById('clRecent');
    if (rw && typeof window.recentChipsHtml === 'function') {
      rw.innerHTML = window.recentChipsHtml();
      rw.querySelectorAll('.recent-chip').forEach((ch) => { ch.onclick = () => {
        const w = ch.getAttribute('data-recent') || '';
        const inp = document.getElementById('clSearch');
        if (inp) inp.value = w;
        _clQ = w; _clShown = CL_BATCH; paintCollocList();
      }; });
    }
  }
  function renderCollocations(view) {
    view.innerHTML = `<div class="words-page cl-page">
      <h1 class="pg-title">词伙表</h1>
      <div class="cl-head">
        <p class="wb-hint" id="clCount">加载中…</p>
        <button class="cl-jump" id="clJump" type="button" hidden></button>
      </div>
      <input class="cl-search" id="clSearch" type="search" enterkeyhint="search"
        placeholder="搜英文或中文，如 pollution / 污染" aria-label="搜索词伙" autocomplete="off" value="${esc(_clQ)}">
      <p class="wb-hint cl-scope">词伙表=全书搭配词典（与词库、单词本同一套搜索：英文 / 中文 / 部分拼写 / 模糊匹配）；点卡片朗读词伙（与词库卡片点按朗读一致），Esc 清空搜索。</p>
      <div id="clRecent" class="recent-wrap"></div>
      <ul class="wb-list" id="clList" aria-label="词伙列表"></ul>
      <button class="wb-more" id="clMore" type="button" hidden>加载更多</button>
      <p class="wb-hint">全部取自《顾家北手把手教你雅思词伙》3.0；置灰的是书里有、六篇课文没用到的搭配。</p>
    </div>`;
    const clInp = document.getElementById('clSearch');
    clInp.addEventListener('input', (e) => {
      _clQ = e.target.value; _clShown = CL_BATCH;
      paintCollocList();
    });
    clInp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        clInp.value = ''; _clQ = ''; _clShown = CL_BATCH; paintCollocList();
      }
    });
    const clListEl = document.getElementById('clList');
    if (clListEl) clListEl.addEventListener('click', (e) => {
      const row = e.target.closest('.cl-row');
      if (!row) return;
      const en = row.querySelector('.cl-en');
      const txt = en ? en.textContent : '';
      if (txt && typeof speakAside === 'function') { try { speakAside(txt); } catch (er) {} }
      const wEl = row.querySelector('.cl-w');
      if (wEl) {
        const firstW = String(wEl.textContent || '').split('/')[0].trim();
        if (firstW) { try { if (typeof window.recentRecord === 'function') window.recentRecord(firstW, 'collocations'); } catch (er) {} }
      }
    });
    document.getElementById('clMore').addEventListener('click', () => {
      _clShown += CL_BATCH; paintCollocList();
    });
    document.getElementById('clJump').addEventListener('click', () => {
      const all = (typeof COLLOCS !== 'undefined' && COLLOCS) || [];
      const firstOff = all.findIndex((r) => !r.c);
      if (firstOff >= 0) { _clShown = firstOff + CL_BATCH; paintCollocList(); }
      const sec = document.querySelector('#clList .cl-sec');
      if (sec) sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });

    if (typeof COLLOCS !== 'undefined' && COLLOCS.length) { paintCollocList(); return; }
    if (_clLoading) { paintCollocList(); return; }
    _clLoading = true;
    fetch('/data/collocations.json?v=' + SHADOW_DATA_VER)
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d) => { COLLOCS = d; _clError = ''; })
      .catch(() => { _clError = '词伙数据加载失败，请检查网络后重试'; })
      .finally(() => { _clLoading = false; paintCollocList(); });
  }
  window.APP3 = Object.assign(window.APP3, { renderCollocations });

  // 原文句里把目标词高亮（其它 [[词:形式]] 只留形式），其余文本转义
  function sentenceHtml(raw, word) {
    const re = /\[\[([^\]:]+):([^\]]+)\]\]/g;
    let out = '', last = 0, m;
    while ((m = re.exec(raw))) {
      out += esc(raw.slice(last, m.index));
      out += (String(m[1]).toLowerCase() === String(word).toLowerCase())
        ? '<b class="wd-hl">' + esc(m[2]) + '</b>' : esc(m[2]);
      last = re.lastIndex;
    }
    return out + esc(raw.slice(last));
  }
  function wordDetailHtml(w) {
    const e = wordIndex()[w];
    const st = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const s = wordSlot(w, st);
    const v = (typeof VOCAB !== 'undefined' && VOCAB[w]) || {};
    let p = '';
    try { if (typeof window.accentPhon === 'function') p = window.accentPhon(v); } catch (er) {}
    if (!p) p = String(v.p || v.us || v.uk || '').replace(/^\//, '').replace(/\/$/, '');
    const gi0 = e ? e.sents[0] : 0;
    const pos0 = sentPos(gi0);
    const a0 = pos0.a;
    const raw0 = (SECTIONS[a0] && SECTIONS[a0].paragraphs[pos0.pi] && SECTIONS[a0].paragraphs[pos0.pi][pos0.ti]) || '';
    const accName = (typeof window.accentName === 'function') ? window.accentName() : '美式';
    /* 学习状态只剩接触账（2026-10-10 ② 下线「连状态系统一起删」）：接触几次 · 进没进保温 ·
       最近一次什么时候。原四步进度条与状态胶囊随五态模型退役。 */
    const baowen = !!s && (s.reps || 0) >= (window.ShadowPlan && ShadowPlan.MASTER_REPS || 12);
    const stat = s
      ? `接触 ${s.reps || 0} 次${baowen ? ' · 已进保温' : ''} · 最近一次 ${s.lastContactAt ? rel(s.lastContactAt) : '—'}`
      : '还没见过这个词';
    const ex = v.ex ? `<div class="wd-block"><h2>📝 例句 / 其他语境</h2>
        <p class="wd-ex">${esc(v.ex)}</p>${v.exZh ? `<p class="wd-exzh">${esc(v.exZh)}</p>` : ''}</div>` : '';
    return `<div class="wb-detail" role="region" aria-label="${esc(w)} 详情">
      <div class="wd-top"><span class="wd-word">${esc(w)}</span>
        <button class="wd-relearn" type="button" data-relearn="${esc(w)}">${s ? '重学' : '学这个词'}</button></div>
      ${p ? `<div class="wd-phon">${p.startsWith('/') ? esc(p) : '/' + esc(p) + '/'} <small class="wd-acc">${esc(accName)}音标</small></div>` : ''}
      <div class="wd-mean">${esc(v.m || '（词库中无此词条）')}</div>
      <div class="wd-block"><h2>📖 原文语境</h2>
        <p class="wd-ctx">${sentenceHtml(raw0, w)}</p>
        <p class="wd-src">—— 《${esc(SECTIONS[a0].title)}》第 ${volNo(a0, pos0.pi)} 卷 · 第 ${sentNoInVol(a0, pos0.pi, pos0.ti)} 句</p>
        <div class="wd-actions">
          <button class="wd-play" type="button" data-a="${a0}" data-gi="${gi0}">▶ 播放这句</button>
          <button class="wd-locate" type="button" data-locate-word="${esc(w)}" title="跳到该词首次出现的原句并高亮">去原文定位</button>
          <button class="wd-review-add" type="button" data-review-add="${esc(w)}" title="把这个词加入今天的攻词复习队列">加入复习</button>
          <button class="wd-mastered" type="button" data-word-mastered="${esc(w)}" title="标记已掌握，不再出现在攻词复习队列">已掌握，不再出现</button>
        </div></div>
      ${ex}
      <div class="wd-block"><h2>学习状态</h2>
        <p class="wd-stat">${stat}</p></div>
    </div>`;
  }
  /* 单词本详情「去原文定位」：先进该篇正文（任务模式）并滚动到词句，再给顶部返回条。 */
  function locateFromWords(w) {
    w = String(w || '').toLowerCase().trim();
    if (!w) return;
    const e = wordIndex()[w];
    if (!e || !e.sents.length) {
      if (typeof showAbToast === 'function') showAbToast('没有在正文里找到「' + w + '」');
      return;
    }
    const gi = e.sents[0];
    const pos = sentPos(gi);
    const a = pos.a;
    const ret = { hash: location.hash || '#/words', y: (window.scrollY || 0), word: w };
    let before = 0;
    for (let i = 0; i < a; i++) { const ps = SECTIONS[i].paragraphs || []; for (let pp = 0; pp < ps.length; pp++) before += ps[pp].length; }
    const localNo = gi - before + 1;
    const title = (SECTIONS[a] && SECTIONS[a].title) || '';
    try { if (typeof window.recentRecord === 'function') window.recentRecord(w, 'words-locate'); } catch (er) {}
    let opened = false;
    try { opened = !!(window.TASK && typeof TASK.gcJump === 'function' && TASK.gcJump(w, gi)); } catch (er) {}
    if (!opened) {
      try {
        if (window.showLocateBar) {
          window.showLocateBar('<span>没能跳到「' + esc(w) + '」所在句子</span><button type="button" id="locGoCh">去《' + esc(title) + '》</button>');
          const b = document.getElementById('locGoCh');
          if (b) b.onclick = () => { try { if (window.TASK && TASK.openArticle) TASK.openArticle(a); } catch (e2) {} if (window.hideLocateBar) window.hideLocateBar(); };
        } else if (typeof showAbToast === 'function') showAbToast('没能跳到「' + w + '」所在句子，请从首页进入文章后再试');
      } catch (er) {}
      return;
    }
    setTimeout(() => {
      try {
        const el = document.querySelector('#art .w[data-w="' + w + '"]');
        if (el) {
          el.classList.add('loc-hit');
          const sent = el.closest('.sent');
          if (sent) sent.classList.add('loc-hit-sent');
          try { el.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (er) {}
          setTimeout(() => { try { el.classList.remove('loc-hit'); if (sent) sent.classList.remove('loc-hit-sent'); } catch (er) {} }, 2000);
        }
      } catch (er) {}
      try {
        if (window.showLocateBar) {
          const bar = window.showLocateBar('<span>已定位到《' + esc(title) + '》第 ' + localNo + ' 句</span><button type="button" id="locReturnBtn">返回刚才位置</button>', 12000);
          const rb = bar.querySelector('#locReturnBtn');
          if (rb) rb.onclick = () => {
            try { if (window.hideLocateBar) window.hideLocateBar(); } catch (er) {}
            try { if (window.TASK && TASK.exitTaskMode) TASK.exitTaskMode(); } catch (er) {}
            const back = () => {
              try {
                if (ret.hash && location.hash !== ret.hash) location.hash = ret.hash;
                window.scrollTo(0, ret.y || 0);
                const row = document.querySelector('.wb-row[data-w="' + w + '"]');
                if (row && row.getAttribute('aria-expanded') !== 'true') { try { toggleWordRow(row); } catch (er) {} }
                window.scrollTo(0, ret.y || 0);
              } catch (er) {}
            };
            requestAnimationFrame(() => { back(); requestAnimationFrame(back); });
          };
        }
      } catch (er) {}
    }, 260);
  }

  function toggleWordRow(row) {
    const item = row.closest('.wb-item');
    if (!item) return;
    const wasOpen = item.classList.contains('open');
    const list = row.closest('.wb-list');
    if (list) list.querySelectorAll('.wb-item.open').forEach((li) => {
      li.classList.remove('open');
      const dd = li.querySelector('.wb-detail'); if (dd) dd.remove();
      const bb = li.querySelector('.wb-row'); if (bb) bb.setAttribute('aria-expanded', 'false');
    });
    if (wasOpen) return;
    item.classList.add('open');
    row.setAttribute('aria-expanded', 'true');
    const wrap = document.createElement('div');
    wrap.innerHTML = wordDetailHtml(row.dataset.w);
    item.appendChild(wrap.firstElementChild);
  }

  // 数据页的点击（按钮是每次重渲的，走事件代理，只绑一次）
  document.addEventListener('click', (e) => {
    /* 这颗键的意图是「去设置」（上面写着「『每天有多少分钟』在『我的』里」），不是「去登录」：
       走 meOpenSettings —— PC 直接开浮窗（未登录也调得了主题），手机端切到 #/me 那一页。
       用 meOpen() 会在未登录时先弹登录窗，把设置挡在门外。 */
    if (e.target.closest('.st-open-me')) { meOpenSettings(); return; }
    const art = e.target.closest('.st-art');
    if (art && art.dataset.a != null) { openHomeHighlight(Number(art.dataset.a)); return; }
    const go = e.target.closest('.st-go, .tip-go');
    if (go) {
      const tip = go.closest('.st-tip');
      const kind = tip ? tip.dataset.tip : go.dataset.go;
      if (kind === 'words') { location.hash = '#/words'; return; }
      if (kind === 'listen') { location.hash = '#/listen'; return; }
      const a = tip && tip.dataset.a != null ? Number(tip.dataset.a)
              : (go.dataset.a != null ? Number(go.dataset.a) : 0);
      openHomeHighlight(a);
    }
  });

  /* ---- 3.0 顶部「今天该做什么」横幅（M1 Task 4，§3.5）----
     四类：没计划 / 有计划没做完 / 有计划做完 / 连续+毕业摘要（后两者叠加）。
     数字一律经 TASK 出口取（todayStats / articleStat），界面不自己数账。 */
  let _bannerEl = null, _setupWired = false;
  // 该继续哪一篇：第一篇「还没通读完」的；六篇全读满返回 -1（W5-7：别假装回第 1 篇还有 1 句）。
  function nextArticle() {
    for (let a = 0; a < SECTIONS.length; a++) { const x = articleStat(a); if (x.ever < x.total) return a; }
    return -1;
  }
  /* 「继续学」该去哪一篇（2026-10-12 用户报障修复）：优先今日信号 —— 刷句模式起点所在篇 /
     今天读得最多的篇（TASK.resumeArticle）；没有今日信号才退回「第一篇未通读完」。
     六篇全完（nextArticle() = -1）维持「去词本」的旧口径，今日信号不抢先（W5-7 的锁）。
     首页横幅与「我的」CTA 都走这一份 —— 别再各自 nextArticle()（入口各算各的正是
     「起点在篇3却跳篇1」这类报障的根源）。 */
  function resumeTarget() {
    const na = nextArticle();
    if (na < 0) return -1;
    const a = (typeof TASK !== 'undefined' && TASK.resumeArticle) ? TASK.resumeArticle() : -1;
    return a >= 0 ? a : na;
  }
  function openSetup() {
    if (typeof TASK === 'undefined' || !TASK.openPanel) return;
    TASK.openPanel();          // 没计划时 openPanel() 渲的就是 v2.0 设置屏（renderSetup 进 #todayPanel）
    const panel = document.getElementById('todayPanel');
    if (!panel) return;
    if (!_setupWired) {
      _setupWired = true;
      // 建完计划后 renderSetup 会把面板换成「今天」视图 —— 关掉它，把横幅改口成「继续学」。
      panel.addEventListener('click', (e) => {
        if (!e.target.closest('.ps-start')) return;
        setTimeout(() => { if (TASK.closePanel) TASK.closePanel(); if (_bannerEl && _bannerEl.isConnected) renderBanner(_bannerEl); }, 0);
      });
    }
  }
  function renderBanner(el) {
    if (!el) return;
    _bannerEl = el;
    const hasPlan = !!(typeof TASK !== 'undefined' && TASK.hasPlan);
    let main, go, sum = '', goWords = false;
    if (!hasPlan) {
      main = '还没有学习计划';
      go = '设置你每天的学习时间';
    } else {
      const s = (typeof TASK !== 'undefined' && TASK.todayStats) ? TASK.todayStats() : { streak: 0, passed: 0, targetWords: 0, planned: 0, done: 0 };
      /* refine3 ⑤：底部续读条删掉后，「今天还剩 N 句 / 今天覆盖 K 词」这两个原本只有它说的数
         改由首页横幅承接（与任务条辅行、数据页「今天」块同源：TASK.todayProgress / todayCoverWords）。 */
      const tp = (typeof TASK !== 'undefined' && TASK.todayProgress) ? TASK.todayProgress() : null;
      const cover = (typeof TASK !== 'undefined' && TASK.todayCoverWords) ? TASK.todayCoverWords() : 0;
      /* 2026-10-12 起「继续学」的目标篇 = resumeTarget()（今日信号优先，见其注释）：
         旧口径直接用 nextArticle()（第一篇未通读完），起点设在篇3也会跳篇1。 */
      const nextA0 = resumeTarget();
      /* 上次学习位置（2026-09-26 用户：记住的学习位置要在首页顶部的卡片里显示）：
         存档位置属于「继续学」的那一篇时，主行报「上次读到第 X 句」，今天还剩句数并入辅行。 */
      const lastPos = (nextA0 >= 0 && typeof TASK !== 'undefined' && TASK.savedPosForArticle)
        ? TASK.savedPosForArticle(nextA0) : -1;
      const leftToday = tp ? tp.left : 0;
      /* W5-2：刚建计划当天 streak=0，写「连续 0 天」像中断，改口「今天开始」；有天数才报连续。 */
      sum = (s.streak > 0 ? `连续 ${s.streak} 天` : '今天开始') +
            (lastPos >= 0 ? ` · 今天还剩 ${leftToday} 句` : '') +
            ` · 今天覆盖 ${cover} 词 · 累计过完 ${s.passed} / ${s.targetWords} 词`;
      const nextA = nextA0;   // 同一份目标篇（2026-10-12 合并：原来这里又调了一次 nextArticle()）
      if (s.planned > 0 && s.done >= s.planned) {
        const extra = s.done - s.planned;
        main = extra > 0 ? `今天的量读完了 · 多读了 ${extra} 句` : '今天的量读完了';
      } else if (nextA < 0) {
        /* W5-7：六篇都读完了，别再返回第 1 篇说「继续学《地球与生命》· 还剩 1 句」这种假话。 */
        main = '六篇都读完了 · 去单词本复习一下';
        goWords = true;
      } else {
        /* T4：文章名与「还剩」必须读同一篇。以前名字取 nextArticle()、句数取全局 todayStats，
           于是会写「继续学《第一篇》· 还剩 [全局] 句」。改成这一篇自己还没读过的句数
           （total - ever），与卡片进度同一个派生量。 */
        const x = articleStat(nextA);
        /* 「还剩」用**今天**这本题的剩量（tp.left），不是文章未读总量 —— 续读条删掉后，
           用户需要一眼看到「今天还要读几句」（与任务条辅行、数据页今天块同一个数）；
           文章级未读（x.total - x.ever）留给卡片进度条。tp 取不到时退回文章口径。
           2026-09-26 用户：有记忆位置时报位置（还剩句数已挪到辅行）。 */
        main = lastPos >= 0
          ? `继续学《${esc(SECTIONS[nextA].title)}》· 上次读到第 ${lastPos + 1} 句`
          : `继续学《${esc(SECTIONS[nextA].title)}》· 今天还剩 ${tp ? tp.left : Math.max(1, x.total - x.ever)} 句`;
      }
      go = goWords ? '看词本' : '继续学';
    }
    el.innerHTML = `<div class="hb-text"><span class="hb-main">${main}</span>` +
      (sum ? `<span class="hb-sum">${sum}</span>` : '') +
      `</div><button class="b-go" type="button"><i class="ri-play-fill" aria-hidden="true"></i>${go}</button>`;
    el.querySelector('.b-go').onclick = () => {
      if (!hasPlan) return openSetup();
      if (goWords) { location.hash = '#/words'; return; }
      /* 点击时现算目标篇（与渲染文案同一口径 resumeTarget()；旧代码这里也是现算）。
         注意不能引用 else 块里的 nextA —— 那个 const 出了块就没了。
         t < 0 的兜底与「我的」CTA 同款（六篇全完 + 今天的量已读完的边角）。 */
      if (window.APP3.openArticle) { const t = resumeTarget(); return window.APP3.openArticle(t >= 0 ? t : 0); }
      if (typeof TASK !== 'undefined' && TASK.enterTaskMode) TASK.enterTaskMode();
    };
  }
  window.APP3 = Object.assign(window.APP3, { renderBanner });

  /* 点文章卡片 → 进这一篇的任务模式（M1 Task 5）。
     真正的切换在 TASK 里（只有它拿得到队列、currentChapter 与正文渲染），外壳这层
     只把「点了哪一篇」递过去 —— 这样 currentArticle 与队列仍只有一份实现。 */
  function openArticle(a) {
    if (typeof TASK === 'undefined' || !TASK.openArticle) return;
    TASK.openArticle(a);
  }
  window.APP3 = Object.assign(window.APP3, { openArticle });

  /* ---- 左下角用户卡 + 「我的」（用户 2026-09-24；2026-10-08 起按宿主分叉）----
     内容一份（meContent）、监听一份（mountMe/wireMeHost），宿主两个：
     PC = 侧栏那一行向上弹的浮窗 #mePop；手机端 = 底栏那一格点开的 #/me 一级页面。
     判据只有一颗 meIsMobile()，与 index.html 的 @media (max-width: 700px) 同档。
     内容项按 PRD §8.1：账号 / 学习摘要 / 当前状态 / 数据管理 / 主题（深浅色）/ 计划设置。 */
  function meAccount() {
    const mail = (typeof CLOUD !== 'undefined' && CLOUD._userMail) || '';
    return { mail, logged: !!mail, nickname: mail ? mail.split('@')[0] : '我的' };
  }
  function meIsMobile() { return window.matchMedia('(max-width: 700px)').matches; }
  // 圆形首字母头像（2026-10-08 用户给的参考图）：中文/emoji 也算一个字符，按码点取第一个。
  function meInitial(nick) {
    const ch = Array.from(String(nick || '').trim())[0] || '';
    return ch.toUpperCase();
  }
  function updateMeCard() {
    const card = document.getElementById('meCard');
    if (!card) return;
    const acc = meAccount();
    const mobile = meIsMobile();
    /* 两颗图标（线性/面性）都不动 —— 与其他四格同结构，选中态靠 CSS 换面性。
       动的只有文字：手机底栏两种登录态都写「我的」（账号只出现在页面里），
       PC 侧栏这一行本身就报登录状态：未登录写「未登录」，登录后写账号名。 */
    const label = mobile ? '我的' : (acc.logged ? acc.nickname : '未登录');
    card.innerHTML = `<i class="ri-user-smile-line i-line" aria-hidden="true"></i><i class="ri-user-smile-fill i-fill" aria-hidden="true"></i><span class="me-tab-label">${esc(label)}</span>`;
    card.setAttribute('aria-label', acc.logged ? `我的 · ${acc.nickname}` : '我的 · 未登录，点击登录');
    const onMe = mobile && cur === 'me';
    card.classList.toggle('on', onMe);
    if (onMe) card.setAttribute('aria-current', 'page'); else card.removeAttribute('aria-current');
    /* 手机上它是 tab、不是弹窗触发键：haspopup/expanded/controls 留着，读屏会念「有对话框」，
       而它开的是一个页面。PC 那侧才回到 dialog 语义（aria-expanded 直接读浮窗的真实显隐）。 */
    if (mobile) {
      card.removeAttribute('aria-haspopup'); card.removeAttribute('aria-expanded'); card.removeAttribute('aria-controls');
    } else {
      const pop = document.getElementById('mePop');
      card.setAttribute('aria-haspopup', 'dialog');
      card.setAttribute('aria-controls', 'mePop');
      card.setAttribute('aria-expanded', String(!!pop && !pop.hidden));
    }
  }
  // 「我的」的正文模板：PC 浮窗与移动端一级页面共用这一份，两个宿主不许各写一套。
  function meContent() {
    const acc = meAccount();
    const s = (typeof TASK !== 'undefined' && TASK.todayStats) ? TASK.todayStats() : { streak: 0, passed: 0, targetWords: 0 };
    const state = (typeof TASK !== 'undefined' && TASK.state) ? TASK.state() : null;
    const days = state && state.daily ? Object.keys(state.daily).length : 0;
    const cfg = (typeof TASK !== 'undefined' && TASK.planConfig) ? TASK.planConfig() : null;
    const hasPlan = !!(typeof TASK !== 'undefined' && TASK.hasPlan);
    const a = resumeTarget();   // 与首页横幅同一份「继续学」口径（2026-10-12）
    const focus = a >= 0 ? a : 0;
    const title = SECTIONS[focus] ? SECTIONS[focus].title : '';
    const planDay = cfg && cfg.startDate ? Math.floor((Date.now() - Date.parse(cfg.startDate)) / 864e5) + 1 : 1;
    /* 今天起点的当前读数（2026-10-08 用户「之前可以自定义今日任务开始线的内容没了？」）：
       文案由 TASK.startInfo() 那一份给，「我的」不自己算第几篇第几句。 */
    const si = (typeof TASK !== 'undefined' && TASK.startInfo) ? TASK.startInfo() : { text: '记忆模式', manual: false };
    const dark = document.body.classList.contains('dark');
    const initial = acc.logged ? meInitial(acc.nickname) : '未';
    return `
      <div class="mp-head">
        <span class="mp-avatar" aria-hidden="true">${esc(initial)}</span>
        <div class="mp-id"><div class="mp-name">${esc(acc.logged ? acc.nickname : '未登录')}</div>
          <div class="mp-sub">${esc(acc.logged ? acc.mail : '登录后跨设备同步')}</div></div>
        <button class="mp-close" type="button" data-me-close aria-label="关闭我的" title="关闭（Esc）">关闭</button>
      </div>
      <button class="mp-cta" type="button" data-me-cta>${hasPlan ? `继续学《${esc(title)}》` : '设置学习计划'}</button>
      <div class="mp-card">
        <div class="mp-nums">
          <div><b>${days}</b><span>累计天数</span></div>
          <div><b>${s.streak}</b><span>连续天数</span></div>
          <div><b>${s.passed}</b><span>已过完词</span></div>
        </div>
        <div class="mp-status">${hasPlan ? `正在学《${esc(title)}》· 第 ${planDay} 天` : '还没有学习计划'}</div>
      </div>
      <div class="mp-list">
        <div class="mp-row"><span class="mp-label">口音</span>
          <button class="accent-btn" id="btnAccent" type="button" onclick="toggleAccent()" title="点击切换英式/美式" aria-label="切换英式美式发音">${accent === 'en-GB' ? '🇬🇧 英式' : '🇺🇸 美式'}</button></div>
        <div class="mp-row"><span class="mp-label">音色</span>
          <div class="voice-pick" id="voicePick">
            <button class="voice-btn" id="voiceBtn" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="选择朗读音色" onclick="toggleVoicePop(event)">
              <span class="vb-label" id="voiceLabel">音色</span><i class="ri-arrow-down-s-line" aria-hidden="true"></i>
            </button>
            <div class="voice-pop" id="voicePop" role="listbox" aria-label="选择朗读音色" hidden></div>
          </div></div>
        <div class="mp-row"><span class="mp-label">深色模式</span>
          <button class="tr-msw${dark ? ' on' : ''}" type="button" role="switch" aria-checked="${dark}" data-me-theme aria-label="深色模式"><span class="knob" aria-hidden="true"></span></button></div>
        ${cfg ? `
        <div class="mp-row">${TASK.minSlider('每天有多少分钟', cfg.minutes)}</div>
        <div class="mp-eta" id="mpEta" role="status">算一下…</div>
        <div class="mp-row"><span class="mp-label">学习模式</span>
          <div class="mode-seg" role="radiogroup" aria-label="学习模式">
            <button class="mode-opt${si.manual ? '' : ' on'}" type="button" data-me-mode="mem" role="radio" aria-checked="${!si.manual}">记忆模式</button>
            <button class="mode-opt${si.manual ? ' on' : ''}" type="button" data-me-mode="brush" role="radio" aria-checked="${!!si.manual}">刷句模式</button>
          </div></div>
        <div class="mp-row"><span class="mp-label">今天起点</span>
          <button class="ps-opt" type="button" data-me-start aria-label="设置今天任务从哪开始">${esc(si.text)}</button></div>` : ''}
        <div class="mp-row"><span class="mp-label">数据</span><div class="ps-opts">
          <button class="ps-opt" data-me-export>导出备份</button>
          <button class="ps-opt" data-me-import>导入恢复</button></div></div>
        <div class="mp-row"><span class="mp-label">故事脉络</span>
          <button class="ps-opt" type="button" data-me-story aria-label="查看六篇故事脉络">查看</button></div>
      </div>
      ${cfg ? `<div class="mp-danger" aria-label="危险操作区">
        <div class="mp-danger-t">危险操作（与上面的每日目标分开，点之前会二次确认）</div>
        <button class="link-danger" type="button" data-me-reset-plan aria-label="重置学习计划，只重设计划、保留进度">重置学习计划（只重设计划、保留进度）</button>
      </div>` : ''}
      <div class="mp-foot">${acc.logged
        ? `<button class="mp-logout" type="button" data-me-logout>退出登录</button>`
        : `<button class="mp-login-btn" type="button" data-me-login-btn>去登录</button>`}</div>
      <input type="file" id="meImportFile" accept="application/json,.json" style="display:none">`;
  }
  /* 挂一个宿主：渲内容 → 绑音色 → 绑滑块 → 算工期 → 绑这一颗的事件代理。
     宿主是谁都行（#mePop / #meBody），内容与 TASK 出口都只有一份。 */
  function mountMe(root) {
    if (!root) return;
    const cfg = (typeof TASK !== 'undefined' && TASK.planConfig) ? TASK.planConfig() : null;
    root.innerHTML = meContent();
    // 音色选择器（③ 挪进来）：重渲后 #voicePop 是新元素，要重新渲染 + 重新绑事件代理。
    try { if (typeof renderVoicePop === 'function') renderVoicePop(); } catch (e) {}
    wireVoicePop();
    /* 每天分钟数的滑块（2026-10-08）：档位与监听都走 TASK 那一份，「我的」不抄第二套 5..240。
       松手（change）才落账；落完只补工期行，不重渲整个宿主 —— 重渲会换掉滑块节点，
       键盘党按第二下就没靶了（胶囊时代靠 renderMePop 挪选中态，滑块自己就停在那一格）。 */
    if (cfg && TASK.bindMinSlider) TASK.bindMinSlider(root, {
      /* 拖动预览走 250ms 合并（2026-10-15 性能）：连续滑动只算最后一档；松手 change 立刻定稿。 */
      onInput: (m) => refreshMeEta(m, true),
      onCommit: (m) => { TASK.setMinutes(m); refreshMeEta(); },
    });
    // 工期行（2026-09-26 用户）：换分钟数/重开都要刷新 —— 与设置屏同一份估算
    refreshMeEta();
    wireMeHost(root);
  }
  function renderMePop() {
    const pop = document.getElementById('mePop');
    if (!pop) return;
    updateMeCard();
    mountMe(pop);
    // 重渲可能把内容换高/换矮（重置计划、退出登录），浮窗那几条定位量要跟着重算。
    if (!pop.hidden) positionMePop();
    // §10.4：重渲把原焦点节点摘掉（activeElement 掉到 body）—— 浮窗若还开着，把焦点收回浮窗。
    if (!pop.hidden && (document.activeElement === document.body || !pop.contains(document.activeElement))) {
      pop.tabIndex = -1;
      try { pop.focus(); } catch (e) {}
    }
  }
  /* 移动端的一级页面宿主（2026-10-08 用户：「移动端点『我的』则为内容相同的一级页面」）。
     标题走四页同款的 .pg-title；.me-host 那一层是浮窗皮的对应物（见 index.html）。
     ⚠️ 这个宿主活着时 #mePop 必须保持空壳：#voicePop / #mpEta / #meImportFile 这些 id
     在模板里，两边同时渲就撞车（renderVoicePop/refreshMeEta 各捡到一半）。 */
  function renderMe(view) {
    const host = view || document.getElementById('appView');
    if (!host) return;
    updateMeCard();
    host.innerHTML = '<div class="me-page" id="mePage"><h1 class="pg-title">我的</h1><div class="me-host" id="meBody"></div></div>';
    mountMe(document.getElementById('meBody'));
  }
  /* 重渲「当前活着的那个宿主」。移动端的判据是 #meBody 真在页面里（= 正在 #/me），
     不是光看断点：登录/退出也可能发生在 #/stats，那时不该把数据页换成「我的」。 */
  function rerenderMe() {
    if (meIsMobile()) {
      const body = document.getElementById('meBody');
      if (body && body.isConnected) renderMe(document.getElementById('appView'));
      return;
    }
    renderMePop();
  }
  /* 起点回显就地更新（2026-10-08）：起点是在弹窗里定的（index.html 那一侧），定完只补这一行
     的文字和学习模式开关的高亮 —— 不重渲宿主：重渲把滚动甩回顶部、还把滑块/音色节点换掉。
     两个宿主都扫一遍：移动端的 #mePop 是空壳（没有这些键），PC 浮窗开着时它是唯一活宿主。 */
  function refreshMeStart() {
    if (typeof TASK === 'undefined' || !TASK.startInfo) return;
    const si = TASK.startInfo();
    for (const id of ['meBody', 'mePop']) {
      const host = document.getElementById(id);
      if (!host || !host.isConnected) continue;
      const btn = host.querySelector('[data-me-start]');
      if (!btn) continue;
      btn.textContent = si.text;
      /* 模式开关翻面（2026-10-09 用户：「切换后没感受到任何变化」）：当前模式那侧亮着，
         切换完成的第一眼反馈就是开关翻面 + 起点行换字，都是就地改，不重渲。 */
      for (const opt of host.querySelectorAll('[data-me-mode]')) {
        const on = (opt.getAttribute('data-me-mode') === 'brush') === si.manual;
        opt.classList.toggle('on', on);
        opt.setAttribute('aria-checked', String(on));
      }
    }
  }
  /* 工期行（2026-09-26 用户拍板）：「我的」里改每天分钟数也要能看到「新词全部过完一遍（需要 N 天）」
     —— 与设置屏/计划页同一份 estimateDays 估算（TASK.etaFor/etaText 出口）。 */
  /* mOverride：滑块还在拖、计划尚未落账时，用它预览工期（TASK.bindMinSlider 的 onInput）。 */
  function refreshMeEta(mOverride, drag) {
    const el = document.getElementById('mpEta');
    if (!el) return;
    const cfg = (typeof TASK !== 'undefined' && TASK.planConfig) ? TASK.planConfig() : null;
    if (!cfg) { el.textContent = ''; el.hidden = true; return; }
    const m = mOverride == null ? cfg.minutes : mOverride;
    el.hidden = false;
    el.textContent = '算一下…';   /* A13：与设置屏那六处同一个占位词（成品句两边也都是「按每天 X 分钟…」开头，不带「工期」两字） */
    const run = (mm) => TASK.etaFor(mm).then((r) => {
      if (!el.isConnected) return;
      // r === null = 估算抛错（etaFor 失败也落定，绝不再挂着一颗永不 resolve 的 Promise）
      if (r === null) { el.textContent = '工期暂时算不出来，刷新页面再试'; return; }   // 与 TASK.etaText 同一句
      el.textContent = '按每天 ' + mm + ' 分钟：新词全部过完一遍（需要 ' + (r && r.days ? r.days + ' 天' : '更久') + '）';
    });
    /* drag=true：拖动中的预览合并到拖停/松手（2026-10-15 性能）；其余路径照旧立刻算。 */
    if (drag) TASK.etaDragSoon('me', m, run);
    else { TASK.etaDragStop('me'); run(m); }
  }
  /* 浮窗开在用户卡正上方（桌面 360px 宽，2026-09-26 用户加宽），高度夹在卡片上沿以内。
     2026-10-08：手机端不再是它的形态（移动端走 #/me 页面），所以这里只剩桌面那一条算法。 */
  function positionMePop() {
    const pop = document.getElementById('mePop');
    const card = document.getElementById('meCard');
    if (!pop || !card) return;
    const r = card.getBoundingClientRect();
    pop.style.left = Math.max(8, r.left) + 'px';
    pop.style.width = '360px';
    pop.style.top = 'auto';
    pop.style.bottom = Math.max(8, window.innerHeight - r.top + 8) + 'px';
    pop.style.maxHeight = Math.max(220, r.top - 16) + 'px';
  }
  /* 「我的」的两个入口姿势（2026-10-08 用户拍板）：
     手机端一律切到 #/me —— 未登录也进得去，页内给「去登录」大按钮，不再先拦一道弹窗；
     PC 保持原样 —— 未登录先弹统一登录弹窗，已登录才向上弹浮窗。 */
  function meOpen() {
    if (meIsMobile()) { location.hash = '#/me'; return; }
    if (!meAccount().logged) { openLoginModal(); return; }
    toggleMePop();
  }
  /* 「暂不登录，先去设置」：不看登录态的那条出口（主题/口音/音色对未登录也开放）。 */
  function meOpenSettings() { if (meIsMobile()) location.hash = '#/me'; else openMePop(); }
  /* CTA（继续学 / 设置学习计划）=「离开我的」的动作：PC 收浮窗，手机端把路由退回首页。
     退回首页不是装饰：任务模式整条 `body.task-mode #appShell { display:none }`，
     页面宿主留在 #appView 里会被盖住 —— 与 playSentence 那条「先改 hash 再进任务」同一步。 */
  function meDepart() { if (meIsMobile()) { location.hash = '#/home'; return; } closeMePop(); }
  function openMePop() {
    const pop = document.getElementById('mePop');
    if (!pop) return;
    renderMePop();
    pop.hidden = false;
    pop.setAttribute('aria-modal', 'true');
    positionMePop();
    const card = document.getElementById('meCard');
    if (card) card.setAttribute('aria-expanded', 'true');
    // §10.4：打开即把焦点送进浮窗（键盘用户不必从头 Tab 到它）。
    pop.tabIndex = -1;
    try { pop.focus(); } catch (e) {}
  }
  function closeMePop() {
    const pop = document.getElementById('mePop');
    const wasOpen = !!pop && !pop.hidden;
    if (pop) pop.hidden = true;
    const card = document.getElementById('meCard');
    if (card) card.setAttribute('aria-expanded', 'false');
    // §10.4：关闭把焦点归还触发它的「我的」一行，别让键盘焦点掉到 body。
    if (wasOpen && card) { try { card.focus(); } catch (e) {} }
  }
  function toggleMePop() {
    const pop = document.getElementById('mePop');
    if (pop && !pop.hidden) closeMePop(); else openMePop();
  }
  // 确认框与「已退出登录」提示都在 cloudLogout 里（两个入口共用一套），这里只负责退出后把「我的」画回未登录态。
  async function meLogout() { try { if (typeof cloudLogout === 'function') await cloudLogout(); } catch (e) {} rerenderMe(); }
  /* 统一登录弹窗（2026-09-30）：移动 + 桌面共用。登录/注册走同一套 cloudLogin/cloudSignup，
     只是读弹窗里的输入框（loginEmail/loginPass）。成功（CLOUD._userMail 落定）才关弹窗并刷新用户卡；
     失败时 cloudLogin 已弹提示，弹窗保持打开。SIGNED_IN 监听会自动重渲被锁住的路由。 */
  function openLoginModal() {
    try { if (meAccount().logged) return; } catch (e) {}
    try { closeMePop(); } catch (e) {}
    const m = document.getElementById('loginModal');
    if (!m) return;
    if (typeof openModal === 'function') openModal(m);
    else m.style.display = 'block';
  }
  function closeLoginModal() {
    const m = document.getElementById('loginModal');
    if (!m) return;
    if (typeof closeModal === 'function') closeModal(m);
    else m.style.display = 'none';
  }
  async function modalLogin() {
    try { if (typeof cloudLogin === 'function') await cloudLogin({ email: 'loginEmail', pass: 'loginPass' }); } catch (e) {}
    try {
      /* 登录成功：卡片文案要翻（PC 那侧「未登录」→ 账号名），活着的宿主也要翻
         （手机端此刻正站在 #/me 上，页头的「未登录 / 去登录」得当场变成账号 + 退出登录）。 */
      if (typeof CLOUD !== 'undefined' && CLOUD._userMail) { closeLoginModal(); updateMeCard(); rerenderMe(); }
    } catch (e) {}
  }
  async function modalSignup() {
    try { if (typeof cloudSignup === 'function') await cloudSignup({ email: 'loginEmail', pass: 'loginPass' }); } catch (e) {}
  }
  function wireLoginModal() {
    const m = document.getElementById('loginModal');
    if (!m || m._wired) return;
    m._wired = true;
    m.addEventListener('click', (e) => {
      if (e.target === m) { closeLoginModal(); return; }
      const t = e.target.closest('[data-login-close],[data-login-signup],[data-login-settings]');
      if (!t) return;
      e.stopPropagation();
      if (t.hasAttribute('data-login-close')) closeLoginModal();
      else if (t.hasAttribute('data-login-signup')) modalSignup();
      else if (t.hasAttribute('data-login-settings')) { closeLoginModal(); meOpenSettings(); }
    });
    // 登录走 <form> 提交：点「登录」（type=submit）与在输入框里按 Enter 是同一条路（键盘可达）。
    m.addEventListener('submit', (e) => {
      const form = e.target.closest('[data-login-form]');
      if (!form) return;
      e.preventDefault();
      e.stopPropagation();
      modalLogin();
    });
  }
  // 宿主的 innerHTML 每次重渲，逐颗绑会漏 → 用事件代理。#mePop 长驻只绑一次；
  // 页面宿主（#meBody）每次渲页面都是新节点，_meWired 为空 → 自然重绑。
  function wireMeHost(root) {
    if (!root || root._meWired) return;
    root._meWired = true;
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-me-cta],[data-me-theme],[data-me-start],[data-me-mode],[data-me-reset-plan],[data-me-export],[data-me-import],[data-me-story],[data-me-login-btn],[data-me-logout],[data-me-close]');
      if (!t) return;
      // 有些按钮点完会重渲宿主（重置/退出）—— 重渲会把 e.target 从 DOM 摘下来，
      // 事件继续冒泡到 document 的「点外面收掉」监听时，target 已不在宿主里，会被误判成点外面。
      // 所以这里先 stopPropagation，别让 document 那道再看到它。
      e.stopPropagation();
      if (t.hasAttribute('data-me-close')) {
        try { closeMePop(); } catch (err) {}
        if (meIsMobile() && cur === 'me') location.hash = '#/home';
      } else if (t.hasAttribute('data-me-cta')) {
        meDepart();
        if (typeof TASK !== 'undefined' && TASK.hasPlan) { const n = resumeTarget(); openArticle(n >= 0 ? n : 0); }
        else openSetup();
      } else if (t.hasAttribute('data-me-theme')) {
        /* 就地翻拨杆，不重渲宿主：页面宿主重渲会把滚动位置甩回顶部、焦点一起丢
           （浮窗时代靠 renderMePop 挪类，这种「状态长在自己身上」的控件不必绕那道）。 */
        if (typeof toggleDark === 'function') toggleDark();
        const on = document.body.classList.contains('dark');
        t.classList.toggle('on', on);
        t.setAttribute('aria-checked', String(on));
      }
      else if (t.hasAttribute('data-me-start')) { TASK.openStartPicker(); }
      /* 学习模式开关（2026-10-09 用户：「应该是个开关组件」）：点另一侧弹对应确认
         （记忆→刷句开起点选择器、刷句→记忆开预览确认），点当前侧无动作。
         TASK.switchMode 内部判当前态，这里只管把点击递过去。 */
      else if (t.hasAttribute('data-me-mode')) { TASK.switchMode(t.getAttribute('data-me-mode')); }
      else if (t.hasAttribute('data-me-reset-plan')) { TASK.resetLearningPlan(); rerenderMe(); }
      else if (t.hasAttribute('data-me-export')) { TASK.exportBackup(); }
      else if (t.hasAttribute('data-me-import')) { TASK.importBackup('meImportFile'); }
      /* 故事脉络（2026-10-10 用户加）：PC 先收浮窗再切路由；手机端浮窗是空壳，closeMePop 是安全空转。 */
      else if (t.hasAttribute('data-me-story')) {
        try { closeMePop(); } catch (err) {}
        location.hash = '#/story';
      }
      else if (t.hasAttribute('data-me-login-btn')) { openLoginModal(); }
      else if (t.hasAttribute('data-me-logout')) { meLogout(); }
    });
  }
  window.APP3 = Object.assign(window.APP3, { renderMePop, renderMe, meContent, openMePop, closeMePop, toggleMePop, meOpen, meOpenSettings, meLogout, updateMeCard, openLoginModal, closeLoginModal, setLcDrawer, lcDrawerOpen, refreshMeStart });
  // 点浮窗外面收掉（只有 PC 有浮窗）。Esc 不在这里挂 —— 浮层栈（index.html 的 OVERLAY_STACK）统一管分层与焦点。
  document.addEventListener('click', (e) => {
    const pop = document.getElementById('mePop');
    if (!pop || pop.hidden) return;
    /* 起点弹窗（z 611）盖在浮窗之上，点它里面的篇目/句号 select 也算「浮窗外面」—— 那一条层自己收，
       不该把身后的浮窗一起关掉。（遮罩那一击由 outsideTap 的「target 已断开＝不算外面」兜住。） */
    if (document.getElementById('startPickPop')) return;
    if (!outsideTap(e, ['#mePop', '#meCard', '.st-open-me'])) return;   // 守卫与 voicePop 共用一颗
    closeMePop();
  });
  window.addEventListener('resize', () => {
    const pop = document.getElementById('mePop');
    /* 跨越 700px 断点 = 换宿主：文案（「我的」↔ 账号名/未登录）与 tab/dialog 语义都得重刷。
       两个方向都要清干净 —— 两个宿主同时活着，模板里那些 id（#voicePop / #mpEta / #meImportFile）
       就会被 renderVoicePop / refreshMeEta 各捡到一半。 */
    if (meIsMobile()) { if (pop && !pop.hidden) closeMePop(); }
    else if (pop && !pop.hidden) positionMePop();
    updateMeCard();
    if (!meIsMobile() && cur === 'me') location.hash = '#/home';   // 桌面档没有这一页：退回首页
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    try {
      if (e.target && e.target.closest && e.target.closest('input,textarea,[contenteditable="true"],#q,#wSearch,#clSearch,#jumpQ')) return;
      const modal = document.getElementById('loginModal');
      if (modal && !modal.hidden) return;
      const sp = document.getElementById('startPickPop');
      if (sp && !sp.hidden) return;
      const vp = document.getElementById('voicePop');
      if (vp && !vp.hidden) return;
      const pop = document.getElementById('mePop');
      if (pop && !pop.hidden) { e.preventDefault(); closeMePop(); return; }
      if (meIsMobile() && cur === 'me') { e.preventDefault(); location.hash = '#/home'; }
    } catch (err) {}
  }, true);
  wireMeHost(document.getElementById('mePop'));
  wireLoginModal();
  updateMeCard();
  setTimeout(updateMeCard, 1500);   // CLOUD.boot 异步恢复登录态：稍后把卡上昵称补一次

  /* ---- 3.0 故事脉络二级页（2026-12-17 起改为新版六篇 · 数据驱动）----
     数据来源唯一：data/story-guide.json（由 scripts/import_story.py 从 story-src/ 同源生成，
     scripts/validate_story.py 对账；人物/三副线/六篇梗概/场景标题/句数都从这份读，不再写死在页面里）。
     冷启动直链 #/story 不依赖登录；数据文件拉取失败时显示错误并给返回首页。 */
  const STORY_META = {
    '校园与文化': { en: 'Campus & Culture', icon: 'ri-graduation-cap-line' },
    '衣食住行': { en: 'Daily Life', icon: 'ri-home-heart-line' },
    '地球与生命': { en: 'Earth & Life', icon: 'ri-earth-line' },
    '历史与发明': { en: 'History & Inventions', icon: 'ri-lightbulb-line' },
    '身体与时间': { en: 'Body & Time', icon: 'ri-heart-pulse-line' },
    '社会与规则': { en: 'Society & Rules', icon: 'ri-train-line' },
  };
  let _storyGuideWait = null;
  function storyGuide() {
    try {
      if (window.STORY_GUIDE && Array.isArray(window.STORY_GUIDE.chapters)) return window.STORY_GUIDE;
      if (typeof STORY_GUIDE !== 'undefined' && STORY_GUIDE && Array.isArray(STORY_GUIDE.chapters)) return STORY_GUIDE;
    } catch (e) {}
    return null;
  }
  function storyEsc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function storyLoadGuide(cb) {
    if (storyGuide()) { cb(); return; }
    if (!_storyGuideWait) {
      const ver = (typeof SHADOW_DATA_VER !== 'undefined' && SHADOW_DATA_VER) ? ('?v=' + SHADOW_DATA_VER) : '';
      _storyGuideWait = fetch('/data/story-guide.json' + ver)
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then((g) => { window.STORY_GUIDE = g; return g; })
        .catch(() => { _storyGuideWait = null; return null; });
    }
    _storyGuideWait.then((g) => { if (g) cb(); else cb(true); });
  }
  function storyChapterHtml(ch, i) {
    const meta = STORY_META[ch.title] || { en: '', icon: 'ri-book-open-line' };
    const scenes = Array.isArray(ch.scenes) ? ch.scenes : [];
    const sceneRows = scenes.map((sc) => {
      const heading = sc.heading || ((sc.n ? '场景' + sc.n + ' ' : '') + (sc.title || ''));
      const cnt = Number.isFinite(Number(sc.sentCount)) ? `<em>${Number(sc.sentCount)} 句</em>` : '';
      return `<div class="sy-vol"><span class="sy-volname">${storyEsc(heading)}${cnt}</span></div>`;
    }).join('');
    return `<div class="sy-stop" data-a="${i}">
      <div class="sy-node" aria-hidden="true">${i + 1}</div>
      <div class="sy-card">
        <div class="sy-top"><i class="${meta.icon} sy-ico" aria-hidden="true"></i>
          <b class="sy-name">${storyEsc(ch.title)}</b><span class="sy-en">${storyEsc(meta.en)}</span>
          <span class="sy-tone">${scenes.length} 场景</span></div>
        <div class="sy-meta"><span>${Number(ch.sentenceCount) || 0} 句</span><span>${Number(ch.targetCount) || 0} 标注</span><span>${Number(ch.wordCount) || 0} 词</span></div>
        <div class="sy-arc">${storyEsc(ch.summary || '')}</div>
        <div class="sy-vols">${sceneRows}</div>
        <button class="sy-read" type="button" data-a="${i}" aria-label="去读《${storyEsc(ch.title)}》">去读这一篇</button>
      </div>
    </div>`;
  }
  function storyPeopleHtml(guide) {
    const list = Array.isArray(guide.characters) ? guide.characters : [];
    return list.map((c) => `<div class="sy-person">
      <div class="sy-person-head"><b class="sy-person-name">${storyEsc(c.name)}</b><span class="sy-person-role">${storyEsc(c.role || '')}</span></div>
      <p class="sy-person-desc">${storyEsc(c.desc || '')}</p>
    </div>`).join('');
  }
  function storySubplotsHtml(guide) {
    const list = Array.isArray(guide.subplots) ? guide.subplots : [];
    return list.map((sp, i) => `<div class="sy-subplot">
      <div class="sy-subplot-head"><span class="sy-subplot-no" aria-hidden="true">${i + 1}</span><b>${storyEsc(sp.name)}</b></div>
      <p>${storyEsc(sp.desc || '')}</p>
    </div>`).join('');
  }
  function renderStory(view) {
    const guide = storyGuide();
    if (!guide) {
      view.innerHTML = `<div class="story-page">
        <button class="sy-back" type="button"><i class="ri-arrow-left-s-line" aria-hidden="true"></i>返回首页</button>
        <h1 class="pg-title">故事脉络</h1>
        <p class="sy-sub">正在加载六篇故事脉络…</p>
      </div>`;
      storyLoadGuide((failed) => {
        if (failed) {
          const pg = view.querySelector('.story-page');
          if (pg) pg.querySelector('.sy-sub').textContent = '故事脉络数据加载失败，请检查网络后刷新重试。';
          return;
        }
        if (location.hash === '#/story') renderStory(view);
      });
      return;
    }
    const chapters = guide.chapters || [];
    const totalSent = chapters.reduce((a, c) => a + (Number(c.sentenceCount) || 0), 0);
    const totalTarget = chapters.reduce((a, c) => a + (Number(c.targetCount) || 0), 0);
    let uniqueWords = 0;
    try { uniqueWords = (typeof VOCAB !== 'undefined' && VOCAB) ? Object.keys(VOCAB).length : 3245; } catch (e) { uniqueWords = 3245; }
    if (!uniqueWords) uniqueWords = 3245;
    view.innerHTML = `<div class="story-page">
      <button class="sy-back" type="button"><i class="ri-arrow-left-s-line" aria-hidden="true"></i>返回首页</button>
      <h1 class="pg-title">故事脉络</h1>
      <p class="sy-sub">${storyEsc(guide.lead || '')}</p>
      ${guide.setting ? `<p class="sy-setting">${storyEsc(guide.setting)}</p>` : ''}
      <section class="sy-block" data-block="cast">
        <h2>人物 · 陈屿与 Portside 的日常</h2>
        <div class="sy-people">${storyPeopleHtml(guide)}</div>
      </section>
      <section class="sy-block" data-block="subplots">
        <h2>三条副线 · 贯穿六篇</h2>
        <div class="sy-subplots">${storySubplotsHtml(guide)}</div>
      </section>
      <section class="sy-block" data-block="route">
        <h2>六篇故事 · 从抵达到毕业</h2>
        <p class="sy-total">全书 ${chapters.length} 篇 · ${totalSent} 句 · ${totalTarget} 个目标词标注 · ${uniqueWords} 个唯一目标词</p>
        <div class="sy-route">${chapters.map((ch, i) => storyChapterHtml(ch, i)).join('')}</div>
      </section>
      <section class="sy-block" data-block="usage">
        <div class="sy-usage">
          <h2>怎么用它来记单词</h2>
          <ul>
            <li>读某篇之前，先扫一眼它的<b>场景链</b> —— 带着 Portside 的画面进正文，生词的落点就是这些场景。</li>
            <li>读完一篇，回来看它的<b>一句话梗概</b>，把事件顺序和词串起来；三条副线会多次回扣。</li>
            <li>想不起一个词，先想它出现在哪一幕 —— <b>场景是记忆的抽屉</b>。</li>
            <li>阅读顺序就是现在的篇序 1→6；故事里的句数、词数直接读导入数据，本页不另写一份。</li>
          </ul>
          <p class="sy-close">一句话总结全书：陈屿辞职到 Portside 读环境数据科学硕士，在校园、房租、海岸侵蚀、博物馆展览、马拉松与日常规则里，慢慢把旧手艺和新生活接在一起。</p>
        </div>
      </section>
    </div>`;
  }
  window.APP3 = Object.assign(window.APP3, { renderStory });

  /* ---- 3.0 随身听悬浮球（切 tab 续播）----
     照搬主站 index.html 的 #lsFab：随身听在播/暂停时离开 #/listen → 右下角浮出玻璃胶囊，
     封面点回随身听、暂停/继续、停止。出现/消失判据与主站一致：
     有篇目 && (playing || 暂停态) && 不在随身听页 && 不在展开态 && 不在任务模式（阅读页等价物）。 */
  function ensureListenMini() {
    let el = document.getElementById('lsMini');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'lsMini';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', '随身听悬浮控制');
    el.innerHTML =
      '<button class="ls-mini-btn" id="lsMiniPlay" type="button" aria-label="播放"><i class="ri-play-fill" aria-hidden="true"></i></button>' +
      '<button class="ls-mini-btn" id="lsMiniStop" type="button" aria-label="停止播放"><i class="ri-stop-fill" aria-hidden="true"></i></button>' +
      '<button class="ls-mini-cover" id="lsMiniCover" type="button" aria-label="回到随身听" title="回到随身听">' +
        '<span class="ls-mini-vol" id="lsMiniVol"></span>' +
        '<span class="ls-mini-letter" id="lsMiniLetter">🎧</span>' +
      '</button>';
    document.body.appendChild(el);
    el.querySelector('#lsMiniCover').addEventListener('click', () => { location.hash = '#/listen'; });
    el.querySelector('#lsMiniPlay').addEventListener('click', () => { try { TASK.listenToggle(); } catch (e) {} updateListenFab(); });
    el.querySelector('#lsMiniStop').addEventListener('click', () => { try { TASK.listenMiniStop(); } catch (e) {} updateListenFab(); });
    return el;
  }
  // 与底部 TabBar / 「今天 N 句」任务条互斥定位：谁在屏幕上，就浮到谁上面（都不许压住）。
  function positionListenMini() {
    const mobile = window.matchMedia('(max-width: 700px)').matches;
    const nav = document.querySelector('.sidenav');
    // 底栏真实高度写给 #lcMini（沉底迷你条贴它正上方），别在 CSS 里猜常量
    if (mobile && nav && nav.offsetHeight) document.documentElement.style.setProperty('--tabbar-h', nav.offsetHeight + 'px');
    else document.documentElement.style.removeProperty('--tabbar-h');
    // 迷你条真实高度也写给抽屉：底挂抽屉（2026-12-04）的下缘就压在它顶边上，卡片再长也只许往上长。
    // 这里**不再分平台**：桌面档的字幕窗 156px 高，不写这条抽屉会落到屏底把字幕整条盖死；
    // 移动端抽屉开着时迷你条还要多吃一截 safe-area，高度只能现量。
    const lcMini = document.getElementById('lcMini');
    if (lcMini && lcMini.offsetHeight) document.documentElement.style.setProperty('--lc-mini-h', lcMini.offsetHeight + 'px');
    else document.documentElement.style.removeProperty('--lc-mini-h');
    const el = document.getElementById('lsMini');
    if (!el) return;
    let bottom = mobile ? ((nav ? nav.offsetHeight : 56) + 12) : 24;
    const bar = document.getElementById('taskBar');
    if (bar && bar.classList.contains('show') && getComputedStyle(bar).display !== 'none') {
      /* 按条子【真实的顶边】让位，别写死 bottom:12 —— M6 N1 起手机续读条会抬到 TabBar 之上
         （bottom 不再是 12），写死 12 会让悬浮球正好压在续读条上。 */
      const r = bar.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, (window.innerHeight - r.top) + 12);
    }
    el.style.bottom = bottom + 'px';
  }
  function listenMiniActive() {
    if (typeof TASK === 'undefined' || !TASK.listenState) return false;
    let st = null;
    try { st = TASK.listenState(); } catch (e) { return false; }
    if (!st || !st.ctx) return false;
    if (cur === 'listen') return false;              // 随身听页：卡片本身就是控制面（2026-09-25 用户再确认）
    if (st.expanded) return false;                   // 展开全屏：底部播放条在管
    if (document.body.classList.contains('task-mode')) return false;   // 阅读页等价物
    // ⑤（2026-09-25）：照搬主站 playing||paused —— 暂停算 active（悬浮球留着），
    // 只有「停止」把 active 清掉（媒体链停 + 复位），悬浮球才消失。
    return !!(st.playing || st.active);
  }
  function updateListenFab() {
    const el = ensureListenMini();
    positionListenMini();
    const on = listenMiniActive();
    el.classList.toggle('on', on);
    if (!on) return;
    let st = null;
    try { st = TASK.listenState(); } catch (e) { return; }
    el.classList.toggle('playing', !!st.playing);
    const play = document.getElementById('lsMiniPlay');
    if (play) {
      play.innerHTML = st.playing ? '<i class="ri-pause-fill" aria-hidden="true"></i>' : '<i class="ri-play-fill" aria-hidden="true"></i>';
      play.setAttribute('aria-label', st.playing ? '暂停' : '播放');
    }
    const a = (st.a != null) ? st.a : 0;
    const vol = document.getElementById('lsMiniVol');
    if (vol) vol.textContent = '第 ' + listenVolNo(a, st.idx >= 0 ? st.idx : 0) + ' 卷';
    const title = (SECTIONS[a] && SECTIONS[a].title) || '';
    const letter = document.getElementById('lsMiniLetter');
    if (letter) letter.textContent = title.trim().charAt(0).toUpperCase() || '🎧';
    const cover = document.getElementById('lsMiniCover');
    if (cover) cover.title = title ? ('回到随身听 · 《' + title + '》') : '回到随身听';
  }
  window.addEventListener('resize', () => { try { positionListenMini(); } catch (e) {} });
  window.APP3 = Object.assign(window.APP3, { updateListenFab });

  /* 任务模式返回键（2026-12-08 第三次报障后重写）。
     用户症状固定：任务模式里点左上角返回，「页面无任何反馈」；每次都是从首页「继续学」进来的。
     Chromium / WebKit(Playwright) / 390·1440 / 滚动前后实测这颗键都正常 —— 说明问题不在
     「处理器写错」，而在**事件没落到这颗键上**（Safari 里 fixed + 毛玻璃头部的命中测试偏移，
     用户的点落在下面的正文上，内联 onclick 根本没机会跑）。
     所以这里不再依赖「谁收到事件」，改成按**坐标**判：只要落在键的矩形（外扩 14px）里就退。
     三条通道各自独立（click / touchend / pointerup），任一成功即可；`last` 节流 + 下一帧
     复查，保证正常点击也不会退两次。 */
  (function bindTaskBackFallback() {
    let last = 0;
    let down = null;          // pointerdown 起点：用来区分「点」和「划」（滚动不该触发退出）
    const inTask = () => document.body.classList.contains('task-mode');
    const area = () => {
      const b = document.getElementById('ttBack');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const pad = 14;         // .back::after 已外扩 9px，再留 5px 给 Safari 的亚像素/手指
      return { l: r.left - pad, r: r.right + pad, t: r.top - pad, b: r.bottom + pad };
    };
    const nearby = (x, y) => {
      const a = area();
      if (a && x >= a.l && x <= a.r && y >= a.t && y <= a.b) return true;
      /* 左上角兜底区（2026-12-11 第四次报障后加）：前三次都按「按钮矩形」判，仍然没治好。
         如果 WebKit 把这条玻璃头部的**绘制位置**和布局盒算岔了（画的在左上角、命中盒在别处），
         矩形判定就永远差一拍 —— 用户点着看得见的圆钮，坐标却不在盒子里。
         这里再给一个「不看按钮盒子」的区域：标题左边那条竖带到视口顶，算按了返回。
         右界取标题左缘 -2px（手机档标题更靠左，自然收窄），左界保底 44px。 */
      if (y > 72) return false;
      let right = 110;
      try {
        const t = document.getElementById('ttTitle');
        if (t) { const tr = t.getBoundingClientRect(); if (tr.width) right = Math.min(110, tr.left - 2); }
      } catch (e) {}
      return x <= Math.max(44, right);
    };
    /* 延到下一帧再判：正常路径（委托的 click）在这一帧里已经退完，body 不再带 task-mode，
       这里直接返回；只有「谁都没退成」时才补一发。 */
    const exitSoon = () => {
      if (!inTask()) return;
      const now = Date.now();
      if (now - last < 400) return;
      last = now;
      requestAnimationFrame(() => {
        if (!inTask()) return;
        try { TASK.exitTaskMode(); } catch (e) {}
      });
    };
    const pt = (e) => (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]) || e;
    /* 有浮层压在左上角时不做坐标兜底：词库面板的遮罩（移动端 .layout::after z 180）、登录弹窗、
       随身听单词卡抽屉都会盖住这颗键 —— 那时用户点的是「关掉浮层」，不该顺带把任务模式退掉。 */
    const overlayOnTop = () => {
      try {
        if (document.body.classList.contains('panel-open')) return true;
        const lm = document.getElementById('loginModal');
        if (lm && lm.style && lm.style.display && lm.style.display !== 'none') return true;
        const dw = document.getElementById('lcDrawer');
        if (dw && dw.classList.contains('open')) return true;
        const sc = document.getElementById('todayScrim');
        if (sc && sc.classList.contains('on')) return true;
        return false;
      } catch (e) { return false; }
    };
    const byPoint = (e) => {
      if (!inTask() || overlayOnTop()) return;
      const p = pt(e);
      if (p == null || p.clientX == null) return;
      if (!nearby(p.clientX, p.clientY)) return;
      exitSoon();
    };
    // ① 委托：目标就是这颗键（或键里的图标）时照常退出 —— 这是最正常的一条路
    document.addEventListener('click', (e) => {
      const t = e.target;
      if (t && t.closest && t.closest('#ttBack')) {
        if (!inTask()) return;
        const now = Date.now();
        if (now - last < 400) return;
        last = now;
        try { TASK.exitTaskMode(); } catch (err) {}
        return;
      }
      byPoint(e);   // ② 事件落到别处（命中偏移）：按坐标兜
    }, true);
    document.addEventListener('touchend', byPoint, { capture: true, passive: true });
    // ③ 第三条通道：pointerup 且几乎没移动（真「点」；划动 = 滚动，不退出）
    document.addEventListener('pointerdown', (e) => {
      down = (e.clientX != null) ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    }, true);
    document.addEventListener('pointerup', (e) => {
      const d = down; down = null;
      if (!d || e.clientX == null || !inTask() || overlayOnTop()) return;
      if (Math.abs(e.clientX - d.x) > 8 || Math.abs(e.clientY - d.y) > 8) return;
      if (Date.now() - d.t > 700) return;
      if (!nearby(d.x, d.y)) return;
      exitSoon();
    }, true);
  })();

  window.APP3 = Object.assign(window.APP3, { route, current: () => cur });
  window.addEventListener('hashchange', () => { route(); try { updateListenFab(); } catch (e) {} });
  document.addEventListener('DOMContentLoaded', () => { route(); try { updateListenFab(); } catch (e) {} });
  route();
})();

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""内容一致性校验（2026-12-18 迭代新增）：
1) 辨析卡 scene 与例句章节一致（scene 只引用真实篇名，且该篇确实是词所在篇；eg 若能在课文找到，必须落在同一篇）；
2) 辨析卡 / 卡片字段黑名单：旧语境、内部制作话术、占位人名；
3) 攻词语境义：data/context-senses.json 结构合法、词确实出现在对应篇；抽查 orientation / resume 语境义；
4) 攻词干扰项：跑 js/plan-engine.js 的 gongciMeaningQuestion，验证正确项为语境义、干扰项词性一致且同章/形近
   （禁止「铃/恐怖/磨坊」这类与词义无关的随机选项）。
失败时返回非 0，并打印文档出处，供 scripts/validate_data.py 与本地测试统一调用。"""
import json, re, subprocess, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
errors = []
warns = []


def load(rel):
    with open(ROOT / rel, encoding='utf-8') as f:
        return json.load(f)


def norm_sent(t):
    t = re.sub(r'\[\[(?:[^\]:]+:)?([^\]]+)\]\]', r'\1', str(t or ''))
    return re.sub(r'\s+', ' ', t).strip().lower()


def main():
    secs = load('data/sections.json')
    vocab = load('data/vocab.json')
    chapters = load('data/chapters.json')
    ctx = load('data/context-senses.json')
    titles = [s.get('title') for s in secs]

    # ---- 1) 辨析卡 scene / 例句章节 ----
    sents_by_ch = [[norm_sent(x) for p in s.get('paragraphs', []) for x in p] for s in secs]
    word_chapters = {}
    for ci, s in enumerate(secs):
        for p in s.get('paragraphs', []):
            for x in p:
                for w in re.findall(r'\[\[([^\]:]+):', x):
                    word_chapters.setdefault(w.lower(), set()).add(ci)
    for ci, c in enumerate(chapters):
        for w in c.get('words', []):
            word_chapters.setdefault(str(w).lower(), set()).add(ci)

    cmp_count = 0
    for w, info in vocab.items():
        if not isinstance(info, dict) or not info.get('cmp'):
            continue
        cmp_count += 1
        c = info['cmp']
        scenes = ' / '.join(str(x.get('scene', '')) for x in c.get('items', []))
        ts = re.findall(r'《([^》]+)》', scenes)
        if not ts:
            errors.append(f'辨析卡 {w}: scene 没写《篇名》')
            continue
        bad_t = [t for t in ts if t not in titles]
        if bad_t:
            errors.append(f'辨析卡 {w}: scene 引用了不存在的篇 {bad_t}')
            continue
        scene_chs = {titles.index(t) for t in ts}
        if not (scene_chs & word_chapters.get(w.lower(), set())):
            errors.append(f'辨析卡 {w}: scene 篇名 {ts} 与该词实际出现篇 {sorted(word_chapters.get(w.lower(), []))} 不一致')
        for it in c.get('items', []):
            eg = norm_sent(it.get('eg', ''))
            if not eg:
                continue
            hits = {ci for ci, ss in enumerate(sents_by_ch) if any(eg == s or eg in s or s in eg for s in ss)}
            if hits and not (hits & scene_chs):
                errors.append(f'辨析卡 {w}: 例句「{it.get("eg", "")[:30]}…」在篇 {sorted(hits)}，scene 却在 {sorted(scene_chs)}')

    # ---- 2) 黑名单（内部话术 / 旧语境 / 占位人名）----
    BLACK = re.compile(r'卡片|卡上|本书|全书|词伙表|落点|裸卡|未打标记|该段原文|空串|脚本|占位|小明|小红|李华|张三|老王|街边|street canteen|待补|TODO|FIXME')
    for w, info in vocab.items():
        if not isinstance(info, dict) or not info.get('cmp'):
            continue
        blob = json.dumps(info['cmp'], ensure_ascii=False)
        m = BLACK.search(blob)
        if m:
            errors.append(f'辨析卡 {w}: 命中内部话术/旧语境黑名单「{m.group(0)}」')

    # ---- 3) context-senses 结构 + 语境义 ----
    if not isinstance(ctx, dict) or not isinstance(ctx.get('byChapter'), dict):
        errors.append('data/context-senses.json 缺少 byChapter')
        byc = {}
    else:
        byc = ctx['byChapter']
    for w, mp in byc.items():
        if w not in vocab:
            errors.append(f'context-senses: {w} 不在 vocab.json')
            continue
        if not isinstance(mp, dict) or not mp:
            errors.append(f'context-senses: {w} 章节映射为空')
            continue
        for chk, sens in mp.items():
            try:
                ci = int(chk)
            except Exception:
                errors.append(f'context-senses: {w} 章节号非法 {chk}')
                continue
            if ci < 0 or ci >= len(secs):
                errors.append(f'context-senses: {w} 章节越界 {chk}')
            elif ci not in word_chapters.get(w.lower(), set()):
                errors.append(f'context-senses: {w} 未出现在第 {ci} 篇')
            if not str(sens or '').strip():
                errors.append(f'context-senses: {w} 第 {ci} 篇语境义为空')
    ori = (byc.get('orientation') or {}).get('0', '')
    if '迎新' not in ori:
        errors.append(f'context-senses: orientation 第 0 篇语境义应为「迎新/入学介绍」，当前 {ori!r}')
    res5 = (byc.get('resume') or {}).get('5', '')
    if '简历' not in res5:
        errors.append(f'context-senses: resume 第 5 篇语境义应为「简历」，当前 {res5!r}')

    # ---- 4) 攻词出题逻辑运行时抽查（node）----
    js = r"""
global.window = {};
require(process.argv[2]);
const fs = require('fs');
const path = require('path');
const root = process.argv[3];
const SP = window.ShadowPlan;
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const vocab = read('data/vocab.json'), ctx = read('data/context-senses.json').byChapter;
const chapters = read('data/chapters.json'), titles = read('data/sections.json').map(s => s.title);
const tiers = read('data/word-tiers.json');
const tierOf = w => tiers[w] || 'rec';
const formSimilar = (a, b) => {
  if (a === b) return false;
  const sa = a.length >= 5 ? a.slice(0, 4) : a.slice(0, 2);
  const sb = b.length >= 5 ? b.slice(0, 4) : b.slice(0, 2);
  if (sa === sb) return true;
  if (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 2) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= 2;
};
let total = 0, meaning = 0, bad = [];
let oriChecked = false;
for (const w of Object.keys(ctx)) {
  for (const ch of Object.keys(ctx[w])) {
    total++;
    const c = chapters.find(x => x.title === titles[Number(ch)]);
    const related = (c && c.words) || [];
    const q = SP.gongciMeaningQuestion(w, vocab[w] || {}, vocab, { zh: '', day: '2026-12-18', tierOf, contextSense: ctx[w][ch], relatedWords: related });
    if (q.mode !== 'meaning') continue;
    meaning++;
    const ok = q.options[q.answerIndex];
    const ctxZh = ctx[w][ch].replace(/^[a-z]+\.\s*/i, '');
    if (!ok || !ok.correct || !String(ok.text).includes(ctxZh)) bad.push(w + ':' + ch + ':correct-not-context');
    for (const o of q.options) if (!String(o.text).startsWith(q.pos + ' ')) bad.push(w + ':' + ch + ':pos-mismatch');
    for (let i = 0; i < q.options.length; i++) {
      if (i === q.answerIndex) continue;
      const dw = String(q.options[i].w || '').toLowerCase();
      /* 允许同词其他义项（dw === w），或同章/形近词 */
      if (dw !== w.toLowerCase() && !related.map(String).map(x => x.toLowerCase()).includes(dw) && !formSimilar(w.toLowerCase(), dw)) bad.push(w + ':' + ch + ':unrelated-distractor:' + dw);
    }
    if (w === 'orientation' && ch === '0') {
      oriChecked = true;
      if (q.options[q.answerIndex].text !== 'n. 迎新；入学介绍') bad.push('orientation: option text');
    }
  }
}
if (!oriChecked) bad.push('orientation ch0 not tested as meaning mode');
console.log(JSON.stringify({ total, meaning, bad: bad.slice(0, 20), badCount: bad.length }));
"""
    try:
        with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as tf:
            tf.write(js)
            tmp = tf.name
        r = subprocess.run(['node', tmp, str(ROOT / 'js' / 'plan-engine.js'), str(ROOT)], capture_output=True, text=True, timeout=60)
        out = (r.stdout or '').strip().splitlines()
        if r.returncode != 0 or not out:
            errors.append('攻词一致性 node 抽查失败: ' + ((r.stderr or '')[:300]))
        else:
            data = json.loads(out[-1])
            if data.get('badCount'):
                errors.append(f"攻词一致性抽查失败 {data['badCount']} 处: {data['bad'][:5]}")
    except Exception as e:
        errors.append(f'攻词一致性 node 抽查异常: {e}')

    if errors:
        print(f'Consistency FAILED: {len(errors)} error(s)')
        for x in errors[:60]:
            print('  -', x)
        return 1
    print(f'Consistency PASSED ({cmp_count} cmp cards, {len(byc)} context words)')
    for x in warns[:20]:
        print('  ! warn:', x)
    return 0


if __name__ == '__main__':
    sys.exit(main())
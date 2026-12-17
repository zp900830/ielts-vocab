#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""词汇真经 · 六篇新故事导入脚本（可重复运行）

用法：
    python3 scripts/import_story.py                    # 从 story-src/ 导入并写入 data/
    python3 scripts/import_story.py --src story-src    # 指定源目录
    python3 scripts/import_story.py --check-only       # 只解析与校验，不写文件

输入（story-src/）：
    01-校园与文化.md ... 06-社会与规则.md
    story-guide-meta.json（人物 / 三副线 / 每篇一句话梗概，场景结构由解析结果填入）

输出：
    data/sections.json                主数据（篇章→场景→段落→句子，兼容刷句/攻词/挖空/测一测/TTS）
    data/chapters.json               章节词表（3245 唯一词）
    data/story-guide.json            故事脉络页数据（与 sections 同源，含场景标题与句数）
    data/story-legacy.json           旧数据句级锚点（供客户端进度迁移使用，按词锚定而非句号硬映射）

说明：
  - 故事文本原样导入，不改写、不删标注、不改译文。
  - `## 自检` 段（写作自检记录）在解析时剔除，不进入任何数据文件。
  - 目标词标注 [[word:display]] 原样保留在句子字符串里，沿用项目既有渲染/挖空/攻词/TTS 逻辑。
  - 句切分：英文按句末标点 [.!?] + 空白切分（与项目/交付校验口径一致）；中文译文按标点候选
    用动态规划对齐到相同的句数，保证每个段落 sentZh 与英文句一一对应。
"""
import argparse
import copy
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_VOCAB_CACHE = None


def _vocab():
    global _VOCAB_CACHE
    if _VOCAB_CACHE is None:
        _VOCAB_CACHE = json.loads((ROOT / 'data' / 'vocab.json').read_text(encoding='utf-8'))
    return _VOCAB_CACHE


def canon_word(w):
    """把标注里的目标词词头归一到 vocab.json 的规范写法（大小写差异，如 Platform -> platform）。"""
    v = _vocab()
    w = w.strip()
    if w in v:
        return w
    low = w.lower()
    for k in v:
        if k.lower() == low:
            return k
    return w
MARK_RE = re.compile(r'\[\[([^\]:]+):([^\]]+)\]\]')
SCENE_RE = re.compile(r'^##\s*场景\s*(\d+)\s+(.+?)\s*$')
SELFCHECK_RE = re.compile(r'^##\s*自检\s*$')


SPEECH_RE = re.compile(
    r"\b(said|asked|answered|replied|added|called|warned|explained|insisted|continued|muttered|murmured|"
    r"shouted|cried|whispered|laughed|snapped|began|admitted|announced|declared|noted|repeated|suggested|"
    r"told|reported|observed|agreed|ordered|complained|promised|joked|corrected|mused|sighed|nodded|grinned|beamed)\b",
    re.I)
ZH_TAG_RE = re.compile(r'(说|问|答|道|喊|叫|嘟囔|低声|提醒|解释|补充|回答|笑|嚷|念|应|命令|同意|抱怨|承诺|打趣|澄清|报告|指出|承认|坚称|写道|告诉|嘱咐|劝)')


def _quote_bal_en(text, start, pos):
    return text[start:pos].count('"') % 2


def split_en_sentences(text):
    """英文句切分（引号平衡版）：
    - 句末 [.!?] 后按空白切分；
    - 引号内未闭合的标点不切（保留整句引用，避免出现 "It does. 这种断头引号）；
    - 引号闭合后紧跟简短对话标签（said/asked/...）并入同一句；
    - 引号闭合后紧跟新引号 / 新句则切分。
    """
    text = text.strip()
    sents = []
    start, i, n = 0, 0, len(text)
    while i < n:
        ch = text[i]
        if ch in '.!?':
            j = i
            while j < n and text[j] in '.!?':
                j += 1
            k = j
            close = False
            if k < n and text[k] == '"':
                close = True
                k += 1
            bal = _quote_bal_en(text, start, i)
            if bal > 0 and not close:
                i = j
                continue
            t = k
            while t < n and text[t].isspace():
                t += 1
            if close:
                if t >= n:
                    boundary = True
                else:
                    c = text[t]
                    if c == '"':
                        boundary = True
                    elif c.isupper() or c == '[':
                        seg = re.match(r'([^.!?"\[]{0,70})', text[t:]).group(1)
                        boundary = not (len(seg.split()) <= 7 and SPEECH_RE.search(seg))
                    else:
                        boundary = False
            else:
                boundary = t >= n or text[t].isupper() or text[t] in '"\'(['
            if boundary:
                sents.append(text[start:k].strip())
                start = t
                i = t
            else:
                i = k
            continue
        i += 1
    tail = text[start:].strip()
    if tail:
        sents.append(tail)
    return [x for x in sents if x]


def split_zh_sentences(text):
    """中文自然句切分（引号平衡 + 对话标签并入）：返回自然句列表。"""
    text = text.strip()
    out = []
    start, i, n = 0, 0, len(text)

    def in_quote(pos):
        return text[start:pos].count('“') - text[start:pos].count('”') > 0

    while i < n:
        ch = text[i]
        if ch in '。！？…':
            j = i
            while j < n and text[j] in '。！？…':
                j += 1
            k = j
            close = False
            if k < n and text[k] in '”’」』':
                close = True
                k += 1
            if in_quote(i) and not close:
                i = j
                continue
            boundary = True
            if close and k < n:
                nxt = text[k]
                if nxt not in '“"‘「『':
                    mm = re.search(r'[。！？…]', text[k:])
                    seg = text[k:k + (mm.start() if mm else 12)]
                    if len(seg) <= 22 and ZH_TAG_RE.search(seg) and '“' not in seg:
                        boundary = False
            if boundary:
                out.append(text[start:k].strip())
                start = k
                i = k
                continue
            i = k
            continue
        i += 1
    tail = text[start:].strip()
    if tail:
        out.append(tail)
    return [x for x in out if x]


def _split_point_for_zh(z, nparts, ew_parts, terms_parts=None):
    """把一段中文自然句拆成 nparts 份（按英文词数比例，优先在逗号/分号后切）。"""
    if nparts <= 1:
        return [z]
    total_ew = max(1, sum(ew_parts))
    total_len = len(z)
    # 候选切点：中文逗号/分号最佳，空格次之（英文名内部不当切点）
    cands = []
    for i, ch in enumerate(z):
        if i + 1 >= total_len:
            continue
        if ch in '，,；;：:':
            cands.append((i + 1, 0))
        elif ch == '、':
            cands.append((i + 1, 2))
        elif ch == ' ':
            cands.append((i + 1, 6))
    if not cands:
        return None
    cuts = [0]
    acc = 0.0
    for step, w in enumerate(ew_parts[:-1]):
        acc += total_len * (w / total_ew)
        target = int(round(acc))
        best, best_score = None, None
        for c, pen in cands:
            if c <= cuts[-1] or c >= total_len:
                continue
            if total_len - c < (nparts - len(cuts)) * 2:
                continue
            a, b = z[cuts[-1]:c], z[c:total_len]
            # 试探切点：当前第 step 份 + 余下
            score = abs(c - target) / max(1.0, total_len / nparts) * 4.0 + pen
            if terms_parts:
                # 该份应命中 terms_parts[step]；其余归后面（粗略用整段剩余词项判断）
                sc = _lex_hits(a, terms_parts[step] or [])
                score -= sc * 12.0
                # 避免把后面英文句对应的词项切进当前份
                for later in terms_parts[step + 1:]:
                    score += _lex_hits(a, later or []) * 3.0
            if best_score is None or score < best_score:
                best, best_score = c, score
        if best is None:
            return None
        cuts.append(best)
    cuts.append(total_len)
    return [z[cuts[i]:cuts[i + 1]].strip() for i in range(nparts)]


_CJK_TERM_RE = re.compile(r'[\u4e00-\u9fff]{2,}')


def _terms_for_en(sent):
    """从英文句提取可用于对齐中文的锚点：目标词中文释义片段 + 专名/数字。"""
    vocab = _vocab()
    terms = []
    for mm in MARK_RE.finditer(sent):
        w = mm.group(1).strip()
        entry = vocab.get(w)
        if isinstance(entry, dict):
            m = str(entry.get('m') or '')
            # 去掉词性前缀
            m = re.sub(r'^\s*[a-z]+\.?\s*', '', m)
            for seg in re.split(r'[；;，,、/（）()]+', m):
                seg = seg.strip()
                if _CJK_TERM_RE.search(seg):
                    terms.append(seg)
        d = mm.group(2).strip()
        if d and d.isascii():
            terms.append(d.lower())
    plain = MARK_RE.sub(r'\2', sent)
    for nm in re.findall(r'\b(?:[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?|Mrs|Mr|Ms|Professor)\b', plain):
        nm = nm.strip()
        if nm.lower() in ('the', 'a', 'an', 'i', 'it', 'he', 'she', 'they', 'but', 'then', 'when', 'at', 'in', 'on', 'and'):
            continue
        if len(nm) >= 3:
            terms.append(nm.lower())
    for num in re.findall(r'\b\d{2,}\b', plain):
        terms.append(num)
    # 去重，保留顺序
    out, seen = [], set()
    for t in terms:
        t = t.strip().lower()
        if t and t not in seen:
            seen.add(t)
            out.append(t)
    return out


def _lex_hits(zh, terms):
    if not zh or not terms:
        return 0
    zl = zh.lower()
    hits = 0
    for t in terms:
        if t in zl:
            hits += 1
    return hits


def align_zh(en_sents, zh_text):
    """把中文译文段落对齐到英文句序列（输出长度 == len(en_sents)）。

    中文自然句切分后，用 DP 允许 1:1 / 1:q 合并中文、p:1 拆分中文（在逗号处）；
    代价 = 长度比例 + 目标词释义/专名/数字的词典锚点命中。返回 (chunks, used_split)。
    """
    en_sents = list(en_sents)
    zh_text = zh_text.strip()
    m = len(en_sents)
    if m == 0:
        return [], False
    if m == 1:
        return [zh_text], False
    ew = [max(1, len(re.findall(r"[A-Za-z]+(?:['’-][A-Za-z]+)*", MARK_RE.sub(r'\2', s)))) for s in en_sents]
    terms = [_terms_for_en(s) for s in en_sents]
    zs = split_zh_sentences(zh_text)
    k = len(zs)
    total_ew = sum(ew)
    total_zlen = max(1, sum(len(x) for x in zs))
    ideal = [total_zlen * (w / total_ew) for w in ew]

    def chunk_cost(zh_piece, idx, extra_pen=0.0):
        t = max(1.0, ideal[idx])
        c = ((len(zh_piece) - t) / t) ** 2 * 45.0
        c += 22.0 * (1 - _lex_hits(zh_piece, terms[idx])) if terms[idx] else 0.0
        return c + extra_pen

    INF = float('inf')
    dp = [[INF] * (k + 1) for _ in range(m + 1)]
    op = [[None] * (k + 1) for _ in range(m + 1)]
    dp[0][0] = 0.0
    for i in range(m + 1):
        for j in range(k + 1):
            cur = dp[i][j]
            if cur == INF:
                continue
            if i + 1 <= m and j + 1 <= k:
                c = cur + chunk_cost(zs[j], i)
                if c < dp[i + 1][j + 1]:
                    dp[i + 1][j + 1] = c
                    op[i + 1][j + 1] = ('1:1', i, j)
            for q in (2, 3, 4, 5):
                if i + 1 <= m and j + q <= k:
                    merged = ''.join(zs[j:j + q])
                    c = cur + chunk_cost(merged, i, 0.6 * (q - 1))
                    if c < dp[i + 1][j + q]:
                        dp[i + 1][j + q] = c
                        op[i + 1][j + q] = (f'1:{q}', i, j)
            for p in (2, 3, 4):
                if i + p <= m and j + 1 <= k:
                    parts = _split_point_for_zh(zs[j], p, ew[i:i + p], terms[i:i + p])
                    if parts is None:
                        continue
                    c = cur + sum(chunk_cost(parts[x], i + x) for x in range(p)) + 0.6 * (p - 1)
                    if c < dp[i + p][j + 1]:
                        dp[i + p][j + 1] = c
                        op[i + p][j + 1] = (f'{p}:1', i, j)
    if dp[m][k] == INF:
        return align_zh_fallback(zh_text, m, ew)
    chunks = [''] * m
    i, j = m, k
    split_used = False
    while i > 0 or j > 0:
        o = op[i][j]
        if not o:
            return align_zh_fallback(zh_text, m, ew)
        kind, pi, pj = o
        if kind == '1:1':
            chunks[i - 1] = zs[pj]
        elif kind.startswith('1:'):
            q = int(kind.split(':')[1])
            chunks[i - 1] = ''.join(zs[pj:pj + q])
        else:
            p = int(kind.split(':')[0])
            parts = _split_point_for_zh(zs[pj], p, ew[pi:pi + p], terms[pi:pi + p])
            if parts is None:
                return align_zh_fallback(zh_text, m, ew)
            for x in range(p):
                chunks[pi + x] = parts[x]
            split_used = True
        i, j = pi, pj
    return [c.strip() for c in chunks], split_used


def align_zh_fallback(zh, n, ew=None):
    if n <= 1:
        return [zh], True
    total_len = len(zh)
    if not ew:
        ew = [1] * n
    total_ew = max(1, sum(ew))
    if not cands:
        return None
    cuts = [0]
    acc = 0.0
    for w in ew[:-1]:
        acc += total_len * (w / total_ew)
        cuts.append(max(cuts[-1] + 1, min(total_len - 1, int(round(acc)))))
    cuts.append(total_len)
    return [zh[cuts[i]:cuts[i + 1]].strip() for i in range(n)], True


def parse_markdown(path):
    """解析单篇 md：返回 {title, source, scenes:[{no,title,heading,paragraphs:[{en_sents, zh_sents, zh_text}]}]}"""
    raw = path.read_text(encoding='utf-8')
    # 规范化标注：把形如 [[word:display]]ed 的后缀并入 display（渲染文本逐字不变，
    # 也保证 display 与句中实际形态一致；如 [[squash:squash]]ed -> [[squash:squashed]]）
    raw = re.sub(r'\[\[([^:\]\n]+):([^\]\n]+)\]\]([a-z]+)',
                 lambda mm: f'[[{mm.group(1)}:{mm.group(2)}{mm.group(3)}]]', raw)
    raw = MARK_RE.sub(lambda mm: f'[[{canon_word(mm.group(1))}:{mm.group(2)}]]', raw)
    lines = raw.splitlines()
    # 剔除 ## 自检 及其后全部内容
    for idx, ln in enumerate(lines):
        if SELFCHECK_RE.match(ln.strip()):
            lines = lines[:idx]
            break

    title = None
    scenes = []
    cur = None
    blocks = []          # 段落块（连续非空行）
    buf = []

    def flush_para():
        nonlocal buf
        if buf:
            blocks.append(' '.join(x.strip() for x in buf))
            buf = []

    def flush_scene():
        nonlocal blocks, cur
        flush_para()
        if cur is None:
            return
        # 块必须严格交替：英文段 + 「译：」段
        paras = []
        i = 0
        while i < len(blocks):
            b = blocks[i]
            if b.startswith('译：'):
                raise ValueError(f'{path.name} 场景「{cur["title"]}」出现无对应英文的译文块: {b[:40]}')
            if i + 1 >= len(blocks) or not blocks[i + 1].startswith('译：'):
                raise ValueError(f'{path.name} 场景「{cur["title"]}」英文段后缺译文: {b[:60]}')
            zh_text = blocks[i + 1][2:].strip()
            en_text = b
            en_sents = split_en_sentences(en_text)
            ew = [len(re.findall(r"[A-Za-z]+(?:['’-][A-Za-z]+)*", MARK_RE.sub(r'\2', s))) for s in en_sents]
            # 单句标注 ≤2：若引号内合并导致一句含 3+ 个标注，在最接近中点的句末标点拆开
            while True:
                bad_i = next((idx for idx, ss in enumerate(en_sents) if len(MARK_RE.findall(ss)) > 2), None)
                if bad_i is None:
                    break
                s_bad = en_sents[bad_i]
                cuts = [mm.end() for mm in re.finditer(r'[.!?]+(?=\s)', s_bad)]
                if not cuts:
                    break
                # 选择让两边标注数更均衡且都 <=2 的切点
                best_c = None
                for cpos in cuts:
                    a, b = s_bad[:cpos].strip(), s_bad[cpos:].strip()
                    na, nb = len(MARK_RE.findall(a)), len(MARK_RE.findall(b))
                    if a and b and na <= 2 and nb <= 2:
                        best_c = cpos
                        break
                if best_c is None:
                    break
                en_sents[bad_i:bad_i + 1] = [s_bad[:best_c].strip(), s_bad[best_c:].strip()]
                ew_extra = 1
            zh_sents, fb = align_zh(en_sents, zh_text)
            paras.append({
                'en_sents': en_sents,
                'zh_sents': zh_sents,
                'zh_text': zh_text,
                'zh_fallback': fb,
            })
            i += 2
        cur['paragraphs'] = paras
        scenes.append(cur)
        blocks = []
        cur = None

    for ln in lines:
        s = ln.strip()
        if ln.startswith('# ') and not ln.startswith('## '):
            flush_scene()
            title = ln[2:].strip()
            continue
        m = SCENE_RE.match(ln)
        if m:
            flush_scene()
            no = int(m.group(1))
            stitle = m.group(2).strip()
            cur = {'no': no, 'title': stitle, 'heading': f'场景{no} {stitle}', 'paragraphs': []}
            blocks = []
            continue
        if not s:
            flush_para()
            continue
        if cur is not None:
            buf.append(ln)
    flush_scene()
    if not title or not scenes:
        raise ValueError(f'{path.name} 未能解析出篇名/场景')
    return {'title': title, 'source': path.name, 'scenes': scenes}


def build_section(parsed, summary):
    title = parsed['title']
    paragraphs, sent_zh, para_zh, subheads, scenes_meta, words = [], [], [], [], [], []
    seen_words = set()
    para_no = 0
    sent_no = 0
    for sc in parsed['scenes']:
        start_para = para_no
        start_sent = sent_no
        for pi, p in enumerate(sc['paragraphs']):
            paragraphs.append(p['en_sents'])
            sent_zh.append(p['zh_sents'])
            para_zh.append('')
            subheads.append(sc['heading'] if pi == 0 else '')
            para_no += 1
            sent_no += len(p['en_sents'])
        # 场景内词表按首次标注顺序
        text = ' '.join(s for p in sc['paragraphs'] for s in p['en_sents'])
        for m in MARK_RE.finditer(text):
            w = m.group(1).strip()
            if w not in seen_words:
                seen_words.add(w)
                words.append(w)
        scenes_meta.append({
            'n': sc['no'],
            'title': sc['title'],
            'heading': sc['heading'],
            'startPara': start_para,
            'paraCount': para_no - start_para,
            'startSent': start_sent,
            'sentCount': sent_no - start_sent,
        })
    # 全章词表按正文首次标注顺序（跨场景）
    all_words = []
    seen2 = set()
    for para in paragraphs:
        for s in para:
            for m in MARK_RE.finditer(s):
                w = m.group(1).strip()
                if w not in seen2:
                    seen2.add(w)
                    all_words.append(w)
    sec = {
        'title': title,
        'zh': summary or '',
        'paragraphs': paragraphs,
        'sentZh': sent_zh,
        'paraZh': para_zh,
        'subheads': subheads,
        'words': all_words,
        'scenes': scenes_meta,
        'sourceFile': parsed['source'],
    }
    return sec


def build_legacy_anchors(legacy_dir):
    old_sections = json.loads((legacy_dir / 'sections.json').read_text(encoding='utf-8'))
    old_chapters = json.loads((legacy_dir / 'chapters.json').read_text(encoding='utf-8'))
    old_titles = [s['title'] for s in old_sections]
    # 旧全局句号 -> [旧篇号, [目标词...]]
    sents = []
    for ci, sec in enumerate(old_sections):
        for para in sec.get('paragraphs', []):
            for sent in para:
                ws = []
                for m in MARK_RE.finditer(sent):
                    w = m.group(1).strip()
                    if w not in ws:
                        ws.append(w)
                sents.append([ci, ws])
    # 旧篇名 -> 旧 chapters.json 中的词表（用于回滚/校验）
    ch_by_title = {c['title']: c.get('words', []) for c in old_chapters}
    return {
        'version': '2026-10-10',
        'oldTitles': old_titles,
        'oldSentenceCount': len(sents),
        'oldChapterSentenceCounts': [sum(len(p) for p in s['paragraphs']) for s in old_sections],
        'oldChapterWordCounts': [len(ch_by_title.get(t, [])) for t in old_titles],
        'oldSentences': sents,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=str(ROOT / 'story-src'))
    ap.add_argument('--check-only', action='store_true')
    args = ap.parse_args()
    src = Path(args.src)
    if not src.is_absolute():
        src = (ROOT / src).resolve()

    meta = json.loads((src / 'story-guide-meta.json').read_text(encoding='utf-8'))
    md_files = sorted(src.glob('0*.md'))
    if len(md_files) != 6:
        print(f'ERROR: 需要 6 篇 md，实际 {len(md_files)}', file=sys.stderr)
        sys.exit(1)

    parsed_list = []
    for f in md_files:
        p = parse_markdown(f)
        parsed_list.append(p)

    # 按新版阅读顺序（交付文件编号）排；与 meta.chapters 的 key 对齐
    order_titles = [c['title'] for c in meta['chapters']]
    parsed_by_title = {p['title']: p for p in parsed_list}
    missing = [t for t in order_titles if t not in parsed_by_title]
    if missing:
        print(f'ERROR: md 缺篇目 {missing}', file=sys.stderr)
        sys.exit(1)
    parsed_ordered = [parsed_by_title[t] for t in order_titles]

    meta_by_title = {c['title']: c for c in meta['chapters']}
    sections = []
    chapters = []
    guide_chapters = []
    for p in parsed_ordered:
        mc = meta_by_title[p['title']]
        sec = build_section(p, mc.get('summary', ''))
        sections.append(sec)
        chapters.append({'title': sec['title'], 'key': mc.get('key', ''), 'words': sec['words']})
        total_sent = sum(len(x) for x in sec['paragraphs'])
        guide_chapters.append({
            'key': mc.get('key', ''),
            'title': sec['title'],
            'summary': mc.get('summary', ''),
            'sourceFile': sec.get('sourceFile', p['source']),
            'sentenceCount': total_sent,
            'targetCount': sum(1 for para in sec['paragraphs'] for s in para for _ in MARK_RE.finditer(s)),
            'wordCount': len(sec['words']),
            'scenes': sec['scenes'],
        })

    guide = {
        'version': meta.get('version', ''),
        'title': meta.get('title', '六篇故事脉络'),
        'lead': meta.get('lead', ''),
        'setting': meta.get('setting', ''),
        'characters': meta.get('characters', []),
        'subplots': meta.get('subplots', []),
        'chapters': guide_chapters,
    }

    legacy_dir = ROOT / 'data' / 'legacy' / 'story-2026-10-10'
    legacy = build_legacy_anchors(legacy_dir) if legacy_dir.exists() else None

    # 统计预览
    total_sent = sum(len(p) for s in sections for p in s['paragraphs'])
    all_markers = [m.group(1).strip() for s in sections for para in s['paragraphs'] for sent in para for m in MARK_RE.finditer(sent)]
    uniq = set(all_markers)
    print(f'parsed: {len(sections)} chapters, {total_sent} sentences, {len(all_markers)} annotations, {len(uniq)} unique words')
    for s in sections:
        ts = sum(len(p) for p in s['paragraphs'])
        mk = sum(1 for para in s['paragraphs'] for sent in para for _ in MARK_RE.finditer(sent))
        tr = sum(1 for para in s['paragraphs'] for sent in para if not MARK_RE.search(sent))
        words_n = len(re.findall(r"[A-Za-z]+(?:['’-][A-Za-z]+)*", ' '.join(MARK_RE.sub(r'\2', x) for para in s['paragraphs'] for x in para)))
        print(f"  {s['title']}: scenes={len(s['scenes'])} paras={len(s['paragraphs'])} sents={ts} markers={mk} "
              f"density={mk/words_n*100:.2f}% trans={tr}/{ts}={tr/ts*100:.1f}% maxmark={max((len(MARK_RE.findall(x)) for para in s['paragraphs'] for x in para), default=0)}")
        fb = sum(1 for para in s['paragraphs'] for _ in [0])
    # fallback count
    fb_total = sum(1 for p in parsed_ordered for sc in p['scenes'] for par in sc['paragraphs'] if par.get('zh_fallback'))
    print(f'zh alignment fallback paras: {fb_total}')

    if args.check_only:
        return

    def dump(path, obj):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(f'wrote {path.relative_to(ROOT)}')

    dump(ROOT / 'data' / 'sections.json', sections)
    dump(ROOT / 'data' / 'chapters.json', chapters)
    dump(ROOT / 'data' / 'story-guide.json', guide)
    if legacy:
        dump(ROOT / 'data' / 'story-legacy.json', legacy)


if __name__ == '__main__':
    main()
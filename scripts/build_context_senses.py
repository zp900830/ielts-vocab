#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""构建 data/context-senses.json：每个词在某一章课文里的语境义（不改 vocab.json 的释义本身）。

规则：
  1. 人工钉死的词条优先（MANUAL，来自实测/多义高混淆词）。
  2. 其余多义词按词性 + 该句中文译文的字/双字重合度打分；若最好的义项不是第一条，就记下该章语境义。
  3. 单词性/单义项不记（渲染时直接用原释义）。
运行：python3 scripts/build_context_senses.py
校验：scripts/validate_consistency.py 会复核本文件与课文译文一致。
"""
import json, re, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANUAL = {
    # 课文语境义与词典首义不同的高混淆词（实测走查 2026-12-18）
    'orientation': {'0': 'n. 迎新；入学介绍'},
    'resume': {'4': 'v. （中断后）继续', '5': 'n. 简历'},
    'master': {'0': 'n. 硕士；大师'},
    'discharge': {'5': 'n. 离职；解雇'},
    'sack': {'5': 'v. 解雇；开除'},
    'junior': {'0': 'adj. 大二的；较低的'},
    'issue': {'5': 'n. 问题；议题'},
}
STOP = '的地得了着和与及或之其被把让给对向于在以到从为等也都就还而但却很更最'
POS_RX = re.compile(r'^((?:n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|aux|phr|phrase|abbr)\.)\s*', re.I)

def split_senses(m):
    parts = [p.strip() for p in re.split(r'[；;]', m or '') if p.strip()]
    out, pos = [], ''
    for p in parts:
        mm = POS_RX.match(p)
        if mm:
            pos = mm.group(1).lower()
            p = p[mm.end():].strip()
        out.append((pos, p))
    return out

def cjk(s):
    return {c for c in s if '\u4e00' <= c <= '\u9fff' and c not in STOP}

def score(sense, zh):
    n = len(cjk(sense) & set(zh))
    cl = re.sub(r'[\s，,。.;；、！？!?：:（）()“”"]', '', sense)
    zl = re.sub(r'[\s，,。.;；、！？!?：:（）()“”"]', '', zh)
    zb = {zl[i:i + 2] for i in range(len(zl) - 1)}
    bg = sum(2 for i in range(len(cl) - 1) if cl[i:i + 2] in zb)
    return n + bg

def full_text(pos, sense):
    return ((pos + ' ') if pos else '') + sense

def main():
    vocab = json.load(open(os.path.join(ROOT, 'data/vocab.json'), encoding='utf-8'))
    sections = json.load(open(os.path.join(ROOT, 'data/sections.json'), encoding='utf-8'))
    out = {'version': 1, 'note': 'word -> {chapterIndex: 语境义全文}；由 scripts/build_context_senses.py 生成', 'byChapter': {}}
    for w, bych in MANUAL.items():
        if w in vocab:
            out['byChapter'][w] = dict(bych)
    seen = set()
    for ci, sec in enumerate(sections):
        for pi, para in enumerate(sec['paragraphs']):
            for ti, sent in enumerate(para):
                for mm in re.finditer(r'\[\[([^\]:]+):([^\]]+)\]\]', sent):
                    w = mm.group(1).strip().lower()
                    key = (w, ci)
                    if key in seen or w in MANUAL:
                        continue
                    seen.add(key)
                    m = vocab.get(w, {}).get('m', '')
                    senses = split_senses(m)
                    if len(senses) < 2:
                        continue
                    zh = sec['sentZh'][pi][ti]
                    sc = [score(x[1], zh) for x in senses]
                    best = max(range(len(sc)), key=lambda i: sc[i])
                    if best > 0 and sc[best] > sc[0]:
                        out['byChapter'].setdefault(w, {})[str(ci)] = full_text(*senses[best])
    path = os.path.join(ROOT, 'data/context-senses.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write('\n')
    print('wrote', path, 'words:', len(out['byChapter']), 'entries:', sum(len(v) for v in out['byChapter'].values()))

if __name__ == '__main__':
    main()

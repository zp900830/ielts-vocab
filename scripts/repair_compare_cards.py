#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把词汇辨析卡（cmp.type=compare）重新锚定到新六篇故事。

只改 cmp 里的挂载信息与例句（at / items[].eg）并把旧故事人物名替换为新版人物名；
不改词表词头、释义 m、词汇例句 ex/exZh、note。可重复运行。
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MARK = re.compile(r'\[\[([^:\]]+):([^\]]+)\]\]')
NAME_MAP = [
    ('Uncle Wang', 'Lao Zhou'), ('王叔', '老周'),
    ('Professor Lin', 'Professor Hartley'), ('林老师', 'Professor Hartley'),
    ('老林', '老周'), ('Leo', 'Chen Yu'), ('利奥', '陈屿'),
    ('Maya', 'Aroha'), ('Anna', 'Aroha'), ('安娜', 'Aroha'), ('小梅', 'Mia'), ('梅姨', 'Mrs Patel'),
]

def main():
    secs = json.loads((ROOT / 'data/sections.json').read_text(encoding='utf-8'))
    vocab_path = ROOT / 'data/vocab.json'
    vocab = json.loads(vocab_path.read_text(encoding='utf-8'))

    # 每词：最短标句 + 所有含该词标的段落
    word_sent = {}
    word_paras = {}
    for ci, sec in enumerate(secs):
        for pi, para in enumerate(sec.get('paragraphs', [])):
            for sent in para:
                words = [m.group(1) for m in MARK.finditer(sent)]
                if not words:
                    continue
                plain = MARK.sub(r'\2', sent).strip()
                for w in set(words):
                    word_paras.setdefault(w, set()).add((ci, pi))
                    if '"' in plain:
                        continue
                    prev = word_sent.get(w)
                    if prev is None or len(plain) < len(prev):
                        word_sent[w] = plain

    def rename(o):
        if isinstance(o, str):
            for a, b in NAME_MAP:
                o = o.replace(a, b)
            return o
        if isinstance(o, list):
            return [rename(x) for x in o]
        if isinstance(o, dict):
            return {k: rename(v) for k, v in o.items()}
        return o

    n_cmp = n_at = n_eg = 0
    for w, c in vocab.items():
        if not isinstance(c, dict):
            continue
        cmp = c.get('cmp')
        if not (isinstance(cmp, dict) and cmp.get('type') == 'compare'):
            continue
        n_cmp += 1
        cmp = rename(cmp)
        members = [it.get('w') for it in cmp.get('items', []) if isinstance(it, dict)]
        # 共现段：所有成员都带标注
        common = None
        if members:
            sets = [word_paras.get(m, set()) for m in members]
            common = set.intersection(*sets) if sets else set()
        if common:
            at = sorted(common)[0]
            cmp['at'] = [at[0], at[1]]
            n_at += 1
        else:
            cmp.pop('at', None)
        for it in cmp.get('items', []):
            if not isinstance(it, dict):
                continue
            mw = it.get('w')
            eg = word_sent.get(mw) or ''
            if not eg:
                entry = vocab.get(mw) if isinstance(vocab.get(mw), dict) else {}
                eg = str(entry.get('ex') or '')
            if eg and it.get('eg') != eg:
                it['eg'] = eg
                n_eg += 1
        c['cmp'] = cmp

    vocab_path.write_text(json.dumps(vocab, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'compare cards: {n_cmp}, re-anchored: {n_at}, eg updated: {n_eg}')

if __name__ == '__main__':
    main()

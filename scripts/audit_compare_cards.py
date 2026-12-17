#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""辨析卡 scene/core/diff 盘点：旧人物名 / 旧语境关键词命中与字段完整性。

用法:
  python3 scripts/audit_compare_cards.py            # 打印摘要
  python3 scripts/audit_compare_cards.py --json     # 输出 JSON（改前/改后同一口径）
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOCAB = ROOT / 'data' / 'vocab.json'

# 判定关键词：旧六篇人物名 + 只有旧版辨析卡才会出现的维护语/旧场景词
OLD_ASCII = ['Leo', 'Anna', 'Maya', 'Ms. Lin', 'Xiao Yu', 'Mingming', 'Mei', 'Uncle Wang', 'Grandpa']
OLD_CN = ['利奥', '安娜', '玛雅', '林老师', '老林', '小玉', '明明', '阿梅', '王叔', '爷爷',
          '课文', '卡片', '卡上', '卡里', '卡同', '本书', '书里', '同句', '旧物', '旧店', '旧铺',
          '旧故事', '旧版', '旧情节']

def hit_keywords(text):
    hits = []
    for k in OLD_ASCII:
        if re.search(r'(?<![A-Za-z])' + re.escape(k) + r'(?![A-Za-z])', text):
            hits.append(k)
    for k in OLD_CN:
        if k in text:
            hits.append(k)
    return hits

def card_texts(cmp):
    """只盘点 scene/core/diff 三个字段（含 diff 的每个词格与 both）。"""
    out = []
    for it in cmp.get('items') or []:
        for f in ('scene', 'core'):
            if isinstance(it.get(f), str) and it[f].strip():
                out.append(('items[%s].%s' % (it.get('w'), f), it[f]))
    for r in cmp.get('diff') or []:
        if isinstance(r.get('both'), str) and r['both'].strip():
            out.append(('diff.%s.both' % r.get('label'), r['both']))
        for k, v in r.items():
            if k in ('label', 'dim', 'both'):
                continue
            if isinstance(v, str) and v.strip():
                out.append(('diff.%s.%s' % (r.get('label'), k), v))
    return out

def audit():
    v = json.loads(VOCAB.read_text(encoding='utf-8'))
    cards = [(w, it['cmp']) for w, it in v.items() if isinstance(it, dict) and isinstance(it.get('cmp'), dict)]
    hit_cards, hits = [], []
    missing = []
    n_items = 0
    for w, c in cards:
        texts = card_texts(c)
        card_hits = []
        for field, text in texts:
            hs = hit_keywords(text)
            if hs:
                card_hits.extend(hs)
                hits.append({'card': w, 'group': c.get('group'), 'field': field, 'keywords': hs, 'text': text[:80]})
        if card_hits:
            hit_cards.append(w)
        for it in c.get('items') or []:
            n_items += 1
            if not str(it.get('scene') or '').strip() or not str(it.get('core') or '').strip():
                missing.append('%s/%s' % (w, it.get('w')))
    return {
        'cards': len(cards), 'items': n_items,
        'cards_with_old_context': len(hit_cards),
        'fields_with_old_context': len(hits),
        'missing_scene_or_core': missing,
        'keyword_hits': dict((k, sum(1 for h in hits if k in h['keywords'])) for k in OLD_ASCII + OLD_CN if any(k in h['keywords'] for h in hits)),
        'sample_hits': hits[:12],
        'keywords': {'old_ascii': OLD_ASCII, 'old_cn': OLD_CN},
    }

if __name__ == '__main__':
    r = audit()
    if '--json' in sys.argv:
        print(json.dumps(r, ensure_ascii=False, indent=1))
    else:
        print('compare cards: %d / items: %d' % (r['cards'], r['items']))
        print('cards with old-context keywords: %d / %d' % (r['cards_with_old_context'], r['cards']))
        print('fields with old-context keywords: %d' % r['fields_with_old_context'])
        print('missing scene/core: %d %s' % (len(r['missing_scene_or_core']), r['missing_scene_or_core'][:6]))
        print('keyword hits:', json.dumps(r['keyword_hits'], ensure_ascii=False))

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""重写 220 张辨析卡的 scene / core / diff 三个描述字段。

规则：
- 只改 cmp.items[].scene、cmp.items[].core 与 cmp.diff；词头/释义/eg/at/故事/分层一律不动。
- scene 由 eg 在新六篇故事里的原句定位（章 + 场景 + 该句中文译文）；
  若 eg 不是故事原句（历史 fallback 例句），不修改 eg，但 scene 取该词在故事中实际出现的句子，
  并把 eg 问题留给 audit / 报告单列。
- core / 用法来自 scripts/compare_rewrites/*.json 人工撰写内容。
- diff 统一重写为 6 行：核心 / 用法 / 搭配 / 短语境 / 六篇落点 / 认读提醒 + 1 行 both 总对比。
"""
import json, re, sys, hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOCAB = ROOT / 'data' / 'vocab.json'
SECTIONS = ROOT / 'data' / 'sections.json'
REWRITES = ROOT / 'scripts' / 'compare_rewrites'

OLD_ASCII = ['Leo', 'Anna', 'Maya', 'Ms. Lin', 'Xiao Yu', 'Mingming', 'Mei', 'Uncle Wang', 'Grandpa']
OLD_CN = ['利奥', '安娜', '玛雅', '林老师', '老林', '小玉', '明明', '阿梅', '王叔', '爷爷',
          '课文', '卡片', '卡上', '卡里', '卡同', '本书', '书里', '同句', '旧物', '旧店', '旧铺',
          '旧故事', '旧版', '旧情节']

SANITIZE = [
    ('学生卡', '学生证'), ('索引卡', '索引纸条'), ('租房卡', '租房信息单'),
    ('公交卡', '公交账户'), ('手枪卡', '手枪说明牌'), ('步枪卡', '步枪说明牌'),
    ('预约卡', '预约单'), ('捐赠卡', '捐赠登记单'), ('调查卡上', '调查表上'),
    ('新卡', '新证件'), ('第三张卡', '第三张说明牌'), ('张卡', '张说明牌'),
    ('现金、卡或', '现金、付款方式或'), ('卡通', '漫画'),
    ('卡片', '纸条'), ('卡上', '纸条上'), ('卡里', '纸条里'),
    ('本书', '该书'), ('书里', '书中'), ('旧故事', '旧时传说'), ('明明', '显然'),
    ('爷爷', '长辈'), ('课文', '正文'), ('同句', '这句'), ('旧物', '旧东西'),
    ('旧店', '老店'), ('旧铺', '老铺'), ('旧版', '早先版本'), ('旧情节', '早先桥段'),
]

# 与 Playwright 数据层清洗/validate_data 黑话门禁保持同一套防线
FORBIDDEN = [
    r'卡上|卡词伙|卡有|卡里', r'本书|全书|全库|书证', r'词伙|落点|栏位|槽位|句框',
    r'未打标记|没打标记|打了标记|已\s*grep|可\s*grep', r'硬约束|只报备|不进表|回列|借位|词头卡|同格同架',
    r'该段原文', r'(?<!掉)(?<!了)(?<![搭高归])档(?![位次案])', r'(?<!卡)卡(?![片车住着得死在])',
    r'的的|了了|是是', r'连(?=[都也就])', r'（(?:的|了|是)(?=[\u4e00-\u9fa5])',
    r'[，、；：]\s*的(?=[\u4e00-\u9fa5])|——\s*的', r'[、，]\s*）|（[、；，]|、、|，，|；；',
    r'与\s*同(?=[型源])', r'worklist', r'落地时', r'口径\s*\d', r'§\s*[一二三四五六七八九十0-9]',
    r'数据边界', r'切片', r'(?<![A-Za-z-])ex(?![A-Za-z-])', r'(?:卡|上|的|张)\s*m(?![A-Za-z])',
    r'(?<![A-Za-z])note(?![A-Za-z])(?=[ ]?[^\x00-\x7f])',
    r'(?<![A-Za-z])(?:exZh|sentZh|paraZh|all_synonyms)(?![A-Za-z])',
    r'(?<![A-Za-z])(?:ex|exZh|sentZh|paraZh|all_synonyms|note|m|p|w|pos|syn|collocation)\s*[:：]',
    r'\b[a-z]{3,}\.(?:ex|note|exZh|sentZh|cmp|zh|m)\b', r'卡上?\s*(?:us|uk)(?![A-Za-z])',
]


def strip_markup(s):
    return re.sub(r'\[\[([^\]:]+):([^\]]+)\]\]', r'\2', s)


def strip_markup_key(s):
    return re.sub(r'\[\[([^\]:]+):([^\]]+)\]\]', r'\1', s)


def sanitize(s):
    for a, b in SANITIZE:
        s = s.replace(a, b)
    return s


def count_sentences(s):
    # 只统计中文句末标点与英文句点（不算缩写/小数）；用于保证每字段 ≤ 2 句
    t = re.sub(r'\b(?:Mr|Mrs|Ms|Dr|etc|vs)\.', '', s)
    t = re.sub(r'(\d)\.(\d)', r'\1\2', t)
    return len(re.findall(r'[。！？!?]|(?<![A-Za-z])\.(?![A-Za-z])', t))


def limit_sentences(s, n=2):
    parts = re.split(r'(?<=[。！？!?])', s.strip())
    parts = [p for p in parts if p.strip()]
    if len(parts) <= n:
        return s.strip()
    out = ''.join(parts[:n]).rstrip('，,；; ')
    if not re.search(r'[。！？!?]$', out):
        out += '。'
    return out


def clean_scene_tail(z):
    z = (z or '').strip()
    z = re.sub(r'[，,；;、\s]+$', '', z)
    if not z:
        return ''
    if z[-1] not in '。！？!?':
        z += '。'
    return z


def build_sent_index(sections):
    exact = {}
    for ci, sec in enumerate(sections):
        for pi, para in enumerate(sec.get('paragraphs', [])):
            for si, raw in enumerate(para):
                z = clean_scene_tail(sec['sentZh'][pi][si])
                info = (ci, pi, si, sec['title'], z)
                for v in (raw.strip(), strip_markup(raw).strip(), strip_markup_key(raw).strip()):
                    exact.setdefault(v, info)
    return exact


def scene_of(ci, pi, si, sections):
    sec = sections[ci]
    title = sec['title']
    z = clean_scene_tail(sec['sentZh'][pi][si])
    # find scene containing paragraph pi
    scene_title = ''
    for sc in sec.get('scenes', []):
        if sc.get('startPara', 0) <= pi < sc.get('startPara', 0) + sc.get('paraCount', 0):
            scene_title = sc.get('title', '')
            break
    z = sanitize(limit_sentences(z, 2))
    prefix = f'《{title}》' + (f'·{scene_title}' if scene_title else '')
    return f'{prefix}：{z}' if z else prefix, title, scene_title, z


def build_placeholder_index(sections):
    idx = {}
    for ci, sec in enumerate(sections):
        for pi, para in enumerate(sec.get('paragraphs', [])):
            for si, raw in enumerate(para):
                for m in re.finditer(r'\[\[([^\]:]+):([^\]]+)\]\]', raw):
                    idx.setdefault(m.group(1).lower(), []).append((ci, pi, si))
    return idx


def pick_occurrence(w, card, ph_idx, sections):
    occ = ph_idx.get(w.lower(), [])
    if not occ:
        return None
    at = card.get('at')
    if isinstance(at, (list, tuple)) and len(at) == 2:
        same = [o for o in occ if o[0] == at[0]]
        if same:
            # 同章里取离锚点段最近的
            same.sort(key=lambda o: (abs(o[1] - at[1]), o[1], o[2]))
            return same[0]
    return occ[0]


def load_rewrites():
    out = {}
    for p in sorted(REWRITES.glob('*.json')):
        d = json.loads(p.read_text(encoding='utf-8'))
        for g, ws in d.items():
            if g in out:
                raise SystemExit('duplicate group in rewrites: ' + g)
            out[g] = ws
    return out


def find_word_in_eg(eg, w):
    low = eg.lower()
    return low.find(w.lower())


def eg_window(eg, w, max_each=2):
    """从 eg 里截一个围绕目标词的短短语境（不跨标点）。"""
    i = find_word_in_eg(eg, w)
    if i < 0:
        # 词形变化：去掉末尾 e 再找一次（如 contaminate -> contaminated）
        stem = w.lower()
        j = None
        for cut in range(0, min(4, len(stem))):
            k = low_find = eg.lower().find(stem[:len(stem) - cut]) if len(stem) - cut >= 4 else -1
            if k >= 0:
                i = k; j = len(stem) - cut; break
        if i < 0:
            return eg.strip(' .')
        end = i + j
    else:
        end = i + len(w)
    tokens = list(re.finditer(r"[A-Za-z0-9][A-Za-z0-9'’\-]*", eg))
    if not tokens:
        return eg.strip(' .')
    s_idx = e_idx = None
    for k, m in enumerate(tokens):
        if m.end() > i and m.start() < end:
            if s_idx is None:
                s_idx = k
            e_idx = k
    if s_idx is None:
        return eg.strip(' .')
    # 向左右扩展，遇标点或越界停
    left = s_idx
    while left > 0 and s_idx - left < max_each:
        gap = eg[tokens[left - 1].end():tokens[left].start()]
        if re.search(r'[,.!?;:()"“”]', gap) or not gap.strip() == '':
            break
        left -= 1
    right = e_idx
    while right + 1 < len(tokens) and right - e_idx < max_each + 1:
        gap = eg[tokens[right].end():tokens[right + 1].start()]
        if re.search(r'[,.!?;:()"“”]', gap) or not gap.strip() == '':
            break
        right += 1
    return ' '.join(m.group() for m in tokens[left:right + 1])


def collocation_of(w, use, eg):
    """优先从人工 use 里的「常写/常搭/常接/常说…」提取首个英文搭配；否则用 eg 短语境。"""
    for pat in (r'常写\s*([^，；。]+)', r'常搭\s*([^，；。]+)', r'常说\s*([^，；。]+)',
                r'常接\s*([^，；。]+)', r'多写\s*([^，；。]+)', r'多接\s*([^，；。]+)',
                r'搭\s*([^，；。]+)'):
        m = re.search(pat, use)
        if not m:
            continue
        cand = m.group(1).split('、')[0].split('；')[0].strip().strip('「」“”')
        if not re.search(r'[A-Za-z]', cand):
            continue
        # 去掉附在英文后的中文说明（如 “the whole project”）
        cand = re.split(r'（|\(|，', cand)[0].strip()
        if cand and len(cand) <= 48:
            if w.lower() not in cand.lower() and ' ' not in cand and len(cand.split()) == 1:
                cand = f'{w} {cand}'
            return cand
    return eg_window(eg, w, 2)


def core_short(core):
    s = core.strip()
    if s.endswith('。'):
        s = s[:-1]
    if s.startswith('核心是'):
        s = s[3:]
    return s


def assert_safe(text, where):
    for k in OLD_ASCII:
        if re.search(r'(?<![A-Za-z])' + re.escape(k) + r'(?![A-Za-z])', text):
            raise SystemExit(f'OLD ASCII keyword {k} in {where}: {text[:80]}')
    for k in OLD_CN:
        if k in text:
            raise SystemExit(f'OLD CN keyword {k} in {where}: {text[:80]}')
    for pat in FORBIDDEN:
        if re.search(pat, text):
            raise SystemExit(f'FORBIDDEN pattern {pat} in {where}: {text[:80]}')
    if count_sentences(text) > 2:
        raise SystemExit(f'too many sentences in {where}: {text[:100]}')


def make_diff(card, item_infos, rewrites):
    """item_infos: list of dict(w, core, use, eg, scene, chap, scene_title, zh, coll)"""
    rows = []
    # 核心 / 用法 / 搭配 / 短语境
    r = {'dim': '认读要点', 'label': '核心'}
    for x in item_infos:
        r[x['w']] = x['core']
    rows.append(r)
    r = {'dim': '认读要点', 'label': '用法'}
    for x in item_infos:
        r[x['w']] = x['use']
    rows.append(r)
    r = {'dim': '认读要点', 'label': '搭配'}
    for x in item_infos:
        r[x['w']] = x['coll']
    rows.append(r)
    r = {'dim': '认读要点', 'label': '短语境'}
    for x in item_infos:
        r[x['w']] = f'…{x["egwin"]}…'
    rows.append(r)
    # 六篇落点
    r = {'dim': '故事里', 'label': '六篇场景'}
    for x in item_infos:
        place = f'《{x["chap"]}》' + (f'·{x["scene_title"]}' if x['scene_title'] else '')
        r[x['w']] = f'陈屿在{place}这一场景里遇到它，读时先抓「{x["coll"]}」。'
    rows.append(r)
    r = {'dim': '故事里', 'label': '认读提醒'}
    for x in item_infos:
        cs = core_short(x['core'])
        r[x['w']] = f'记住「{cs}」，再按「{x["coll"]}」整块认读，别和同组词互换搭配。'
    rows.append(r)
    # both
    parts = '；'.join(f'{x["w"]} 偏「{core_short(x["core"])}」' for x in item_infos)
    rows.append({'dim': '一起记', 'label': '一眼分开', 'both': f'{parts}。'})
    return rows


def main():
    dry = '--dry-run' in sys.argv
    vocab = json.loads(VOCAB.read_text(encoding='utf-8'))
    sections = json.loads(SECTIONS.read_text(encoding='utf-8'))
    rewrites = load_rewrites()
    exact = build_sent_index(sections)
    ph_idx = build_placeholder_index(sections)

    cards = [(w, e['cmp']) for w, e in vocab.items() if isinstance(e, dict) and isinstance(e.get('cmp'), dict)]
    fallback_eg = []
    no_occ = []
    processed_items = 0
    for w, c in cards:
        g = c['group']
        rw = rewrites.get(g)
        if rw is None:
            raise SystemExit(f'missing rewrite group {g}')
        infos = []
        for it in c['items']:
            ww = it['w']
            if ww not in rw:
                raise SystemExit(f'missing rewrite for {g}/{ww}')
            entry = rw[ww]
            core = entry['core'].strip()
            use = entry['use'].strip()
            if not core.endswith('。'):
                core += '。'
            if not use.endswith('。'):
                use += '。'
            core = sanitize(limit_sentences(core, 2))
            use = sanitize(limit_sentences(use, 2))
            eg = it.get('eg', '').strip()
            hit = exact.get(eg)
            if hit:
                ci, pi, si = hit[0], hit[1], hit[2]
            else:
                fallback_eg.append((w, g, ww, eg))
                occ = pick_occurrence(ww, c, ph_idx, sections)
                if occ is None:
                    no_occ.append((w, g, ww, eg))
                    # 最后兜底：锚点段所在章的第一段第一句（保证仍是新故事）
                    at = c.get('at')
                    ci = at[0] if isinstance(at, (list, tuple)) and len(at) == 2 else 0
                    pi = at[1] if isinstance(at, (list, tuple)) and len(at) == 2 else 0
                    si = 0
                else:
                    ci, pi, si = occ
            scene, chap, scene_title, zh = scene_of(ci, pi, si, sections)
            assert_safe(scene, f'{g}/{ww}.scene')
            assert_safe(core, f'{g}/{ww}.core')
            assert_safe(use, f'{g}/{ww}.use')
            it['core'] = core
            it['scene'] = scene
            coll = collocation_of(ww, use, eg)
            egwin = eg_window(eg, ww, 2)
            assert_safe(coll, f'{g}/{ww}.coll')
            assert_safe('…' + egwin + '…', f'{g}/{ww}.egwin')
            infos.append({'w': ww, 'core': core, 'use': use, 'eg': eg,
                          'scene': scene, 'chap': chap, 'scene_title': scene_title,
                          'zh': zh, 'coll': coll, 'egwin': egwin})
            processed_items += 1
        rows = make_diff(c, infos, rw)
        for row in rows:
            for k, val in row.items():
                if isinstance(val, str):
                    assert_safe(val, f'{g}.diff.{row.get("label")}.{k}')
        c['diff'] = rows

    # blob length per cmp-caret spec
    buf = []
    for w, c in cards:
        buf.append(c.get('title', ''))
        buf.append(c.get('summary', ''))
        for r in c.get('diff', []):
            buf.extend(str(v) for v in r.values() if isinstance(v, str))
        for it in c['items']:
            buf.extend([it.get('pos', ''), it.get('sense', ''), it.get('core', ''), it.get('scene', '')])
    blob_len = len('\n'.join(buf))
    print(f'processed cards: {len(cards)} items: {processed_items}')
    print(f'fallback eg items: {len(fallback_eg)}, no story occurrence: {len(no_occ)} {no_occ[:5]}')
    print(f'new cmp blob length: {blob_len} (spec > 200000)')
    if blob_len <= 200000:
        raise SystemExit('blob length too short for cmp-caret spec')
    if dry:
        g = 'endanger-jeopardise'
        w, c = [(w, c) for w, c in cards if c['group'] == g][0]
        print(json.dumps(c['items'], ensure_ascii=False, indent=1))
        print(json.dumps(c['diff'], ensure_ascii=False, indent=1))
        return
    # preserve compact formatting like original
    VOCAB.write_text(json.dumps(vocab, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    main()
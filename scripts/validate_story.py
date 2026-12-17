#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""词汇真经六篇新故事导入校验（任务二验收门槛）。可重复运行。"""
import json, re, sys, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MARK = re.compile(r'\[\[([^:\]]+):([^\]]+)\]\]')
PUNCT = '。！？…；，、：'
OLD_NAMES = ['利奥', 'Leo', '小波', '小梅', '林老师', '老林', '梅姨', '王叔', 'Uncle Wang', 'Maya']
ARTICLE = {'a', 'an', 'the'}

def load(name):
    return json.loads((ROOT / 'data' / name).read_text(encoding='utf-8'))

def main():
    secs = load('sections.json')
    vocab = load('vocab.json')
    chapters = load('chapters.json')
    guide = load('story-guide.json')
    legacy = load('story-legacy.json')
    errors, warnings = [], []
    stats = {}

    # 1. 覆盖与标注计数
    all_words = []
    per_ch_words = []
    total_sents = 0
    for ci, sec in enumerate(secs):
        ws = []
        for para in sec['paragraphs']:
            total_sents += len(para)
            for sent in para:
                for m in MARK.finditer(sent):
                    w = m.group(1).strip()
                    all_words.append(w)
                    ws.append(w)
                    if w not in vocab:
                        errors.append(f'词表外标注 {w} @ {sec["title"]}')
        per_ch_words.append(set(ws))
    uniq = set(all_words)
    dups = [w for w, c in collections.Counter(w for w in all_words).items() if c > 1]
    cross = [w for ci, ws in enumerate(per_ch_words) for w in ws]  # placeholder
    freq_ch = collections.defaultdict(set)
    for ci, sec in enumerate(secs):
        for para in sec['paragraphs']:
            for sent in para:
                for m in MARK.finditer(sent):
                    freq_ch[m.group(1).strip()].add(ci)
    cross_words = sorted(w for w, chs in freq_ch.items() if len(chs) > 1)
    if len(uniq) != 3245:
        errors.append(f'唯一目标词 {len(uniq)} ≠ 3245')
    if len(vocab) != 3245 or uniq != set(vocab.keys()):
        errors.append(f'唯一词未覆盖词表: 缺 {len(set(vocab)-uniq)} 多 {len(uniq-set(vocab))}')
    if len(all_words) != 3278:
        errors.append(f'标注总数 {len(all_words)} ≠ 3278')
    if len(cross_words) != 33:
        errors.append(f'跨篇重复词 {len(cross_words)} ≠ 33: {cross_words}')
    if any(c > 2 for c in collections.Counter(all_words).values()):
        errors.append('存在同词标注超过 2 次（每篇只标首次，跨篇最多 2 篇）')

    # 2. 每篇指标
    stats['chapters'] = []
    init_tokens = []
    total_all_sents = 0
    for ci, sec in enumerate(secs):
        sents = [s for para in sec['paragraphs'] for s in para]
        total_all_sents += len(sents)
        mk = 0
        trans = 0
        max_mark = 0
        words_n = 0
        for para in sec['paragraphs']:
            for sent in para:
                ms = MARK.findall(sent)
                mk += len(ms)
                max_mark = max(max_mark, len(ms))
                if not ms:
                    trans += 1
                plain = MARK.sub(r'\2', sent)
                words_n += len(re.findall(r"[A-Za-z]+(?:['’-][A-Za-z]+)*", plain))
                # display 合法性（标注即文本本身）
                plain_pos = 0
                pos = 0
                for m in MARK.finditer(sent):
                    disp = m.group(2)
                    if not disp.strip():
                        errors.append(f'空 display @ {sec["title"]}: {sent[:60]}')
                    if ']]' in sent[max(0, m.end() - 1):m.end() + 1]:
                        errors.append('残留标记')
                    # 词形对应启发式：至少共享 3 字符前缀或后缀（专名/派生/屈折）
                    w0, d0 = m.group(1).lower(), disp.lower()
                    stem_ok = (w0[:3] in d0) or (d0[:3] in w0) or (w0[-3:] in d0) or (d0[-3:] in w0)
                    if not stem_ok:
                        warnings.append(f'词形差异较大: {m.group(1)} / {disp} @ {sec["title"]}')
                # 引号平衡/残句提示
                if re.search(r'\]\][a-z]', sent):
                    errors.append(f'标记后紧跟小写后缀: {sent[:80]}')
        density = mk / max(1, words_n) * 100
        trans_pct = trans / max(1, len(sents)) * 100
        if not (8.0 <= density <= 10.0):
            errors.append(f'{sec["title"]} 密度 {density:.2f}% 不在 8-10%')
        if not (30.0 <= trans_pct <= 40.0):
            errors.append(f'{sec["title"]} 过渡句 {trans_pct:.1f}% 不在 30-40%')
        if max_mark > 2:
            errors.append(f'{sec["title"]} 单句标注 {max_mark} > 2')
        # 英中段段对应 / 译文非空 / 标点
        zhs = sec.get('sentZh', [])
        if len(zhs) != len(sec['paragraphs']):
            errors.append(f'{sec["title"]} 段落中文数 {len(zhs)} ≠ 英文 {len(sec["paragraphs"])}')
        for pi, para in enumerate(sec['paragraphs']):
            zl = zhs[pi] if pi < len(zhs) else None
            if not isinstance(zl, list) or len(zl) != len(para):
                errors.append(f'{sec["title"]} 段 {pi} 句中英不齐')
                continue
            for zh in zl:
                if not str(zh).strip():
                    errors.append(f'{sec["title"]} 段 {pi} 译文为空')
                elif not any(p in str(zh) for p in PUNCT):
                    errors.append(f'{sec["title"]} 段 {pi} 译文无标点: {zh[:30]}')
        # 句首首词
        for sent in sents:
            plain = MARK.sub(r'\2', sent).strip().lstrip('“"\'(')
            m = re.match(r"([A-Za-zÀ-ÿ'-]+)", plain)
            if not m:
                continue
            w = m.group(1).lower()
            if w not in ARTICLE:
                init_tokens.append(w)
        stats['chapters'].append({
            'title': sec['title'], 'scenes': len(sec.get('scenes', [])),
            'paragraphs': len(sec['paragraphs']), 'sentences': len(sents),
            'markers': mk, 'unique': len(per_ch_words[ci]), 'words': words_n,
            'density': round(density, 2), 'transition': round(trans_pct, 1), 'maxMark': max_mark,
        })
    # 3. 句首同主语（全局最高频句首实词 / 全书句数）
    top_w, top_n = collections.Counter(init_tokens).most_common(1)[0]
    init_share = top_n / max(1, total_all_sents) * 100
    stats['sentenceInitialTop'] = {'word': top_w, 'count': top_n, 'share': round(init_share, 2)}
    if init_share > 5.0:
        errors.append(f'句首同主语占比 {init_share:.2f}% ({top_w}) > 5%')

    # 4. 自检段 / 旧内容残留
    blob = json.dumps(secs, ensure_ascii=False) + json.dumps(guide, ensure_ascii=False)
    if '## 自检' in blob or '自检' in blob:
        errors.append('自检段混入数据')
    for nm in OLD_NAMES:
        if nm in json.dumps(secs, ensure_ascii=False):
            errors.append(f'旧人物名残留于 sections: {nm}')
        if nm in json.dumps(guide, ensure_ascii=False):
            errors.append(f'旧人物名残留于 story-guide: {nm}')

    # 5. story-guide 与 sections 同源一致
    if len(guide.get('chapters', [])) != 6:
        errors.append('story-guide 篇章数 ≠ 6')
    for gi, gch in enumerate(guide.get('chapters', [])):
        if gi >= len(secs):
            break
        sec = secs[gi]
        if gch['title'] != sec['title']:
            errors.append(f'story-guide 第 {gi+1} 篇标题不一致: {gch["title"]} vs {sec["title"]}')
        if gch.get('sentenceCount') != stats['chapters'][gi]['sentences']:
            errors.append(f'story-guide {sec["title"]} 句数不一致')
        if gch.get('targetCount') != stats['chapters'][gi]['markers']:
            errors.append(f'story-guide {sec["title"]} 标注数不一致')
        heads_g = [(s.get('n'), s.get('heading')) for s in gch.get('scenes', [])]
        heads_s = [(s.get('n'), s.get('heading')) for s in sec.get('scenes', [])]
        if heads_g != heads_s:
            errors.append(f'story-guide {sec["title"]} 场景结构不一致')
    # 6. 旧版锚点文件可用
    if legacy.get('oldSentenceCount') != 1833 or len(legacy.get('oldSentences', [])) != 1833:
        errors.append('story-legacy 旧句数不是 1833')
    if sorted(legacy.get('oldTitles', [])) != sorted(['地球与生命', '校园与文化', '衣食住行', '社会与规则', '历史与发明', '身体与时间']):
        errors.append('story-legacy 旧篇名异常')

    stats['totalSentences'] = total_sents
    stats['totalMarkers'] = len(all_words)
    stats['uniqueWords'] = len(uniq)
    stats['crossChapterRepeats'] = len(cross_words)
    stats['vocabSize'] = len(vocab)
    stats['chaptersOrder'] = [s['title'] for s in secs]
    stats['errors'] = errors
    stats['warnings'] = warnings
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    if errors:
        print(f'\\nSTORY VALIDATION FAILED ({len(errors)} errors)')
        return 1
    print()
    print('Story Validation PASSED')
    return 0

if __name__ == '__main__':
    sys.exit(main())

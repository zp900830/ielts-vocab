#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""六篇故事 v6 回滚工具（可重复运行）。

- 旧数据完整备份：data/legacy/story-2026-10-10/{sections,chapters,vocab}.json
  以及按篇拆出的 data/legacy/story-2026-10-10/chapters/<篇名>.json（逐篇回滚原始材料）。
- `--all`      整书回滚到 2026-10-10 旧六篇（1833 句），并同步 SHADOW_DATA_VER / SENT_SHIFTS。
- `--restore`  用 story-src/ 重新导入新版六篇 + 重锚辨析卡 + 恢复 SENT_SHIFTS，回到 v6。
- `--chapter <篇名>` 只把某一篇的旧版 sections/chapters 数据贴回去（混合态演练用），
  并重算 SHADOW_DATA_VER；混合态下 validate_story 会要求全六篇一致，validate_data 会按总句数校验。
"""
import json, re, sys, hashlib, shutil, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKUP = ROOT / 'data' / 'legacy' / 'story-2026-10-10'
DATA = ROOT / 'data'
SHIFT_ID = 'story-v6-2026-12-17'
VER_FILES = ['data/sections.json', 'data/vocab.json', 'data/chapters.json', 'data/collocations.json', 'data/word-tiers.json']

def data_hash():
    h = hashlib.sha256()
    for rel in VER_FILES:
        b = (ROOT / rel).read_bytes()
        h.update(rel.encode('utf-8')); h.update(len(b).to_bytes(8, 'big')); h.update(b)
    return h.hexdigest()[:10]

def set_version():
    v = data_hash()
    p = ROOT / 'index.html'
    s = p.read_text(encoding='utf-8')
    s2, n = re.subn(r'const SHADOW_DATA_VER\s*=\s*"[0-9a-fA-F]+"', f'const SHADOW_DATA_VER = "{v}"', s)
    if n != 1:
        raise SystemExit('index.html 中找不到唯一的 SHADOW_DATA_VER')
    p.write_text(s2, encoding='utf-8')
    print('SHADOW_DATA_VER ->', v)

def toggle_shift(enable):
    p = ROOT / 'index.html'
    s = p.read_text(encoding='utf-8')
    has = f"id: '{SHIFT_ID}'" in s
    if enable and not has:
        needle = "      { id: 'ins-1805-new-vaccination', after: 1805, delta: 1, chapter: 5, localAfter: 6 },\n"
        if needle not in s:
            # 兜底：插在 SENT_SHIFTS 数组闭合前
            anchor = "    ];\n    function afterIdx"
            add = f"      {{ id: '{SHIFT_ID}', after: 999999999, delta: 1476, chapter: -1, localAfter: 999999999 }},\n"
            if anchor not in s: raise SystemExit('找不到 SENT_SHIFTS 插入点')
            s = s.replace(anchor, add + anchor, 1)
        else:
            add = ("      // 2026-12-17 六篇新故事整体替换：旧 1833 → 新 3309 句，篇序重排（校园→衣食→地球→历史→身体→社会）。\n"
                   "      // 旧全局句号不能线性顺移，由 StoryMigrate 按「旧篇标题 + 词」语义锚定；这一条只登记总量给校验脚本，\n"
                   "      // after 设极大值使旧增量逻辑不碰任何序号（语义迁移在 migrateLocalStoryOnce / recompute2 里做）。\n"
                   f"      {{ id: '{SHIFT_ID}', after: 999999999, delta: 1476, chapter: -1, localAfter: 999999999 }},\n")
            s = s.replace(needle, needle + add, 1)
        p.write_text(s, encoding='utf-8')
        print('SENT_SHIFTS story-v6 restored')
    elif not enable and has:
        lines = s.splitlines(keepends=True)
        out = []
        for i, ln in enumerate(lines):
            if SHIFT_ID in ln:
                # 删掉紧邻上方两行 story-v6 注释
                while out and out[-1].strip().startswith('//') and ('story-v6' in out[-1] or '旧 1833' in out[-1] or 'StoryMigrate' in out[-1] or 'after 设极大值' in out[-1]):
                    out.pop()
                continue
            out.append(ln)
        p.write_text(''.join(out), encoding='utf-8')
        print('SENT_SHIFTS story-v6 removed')

def split_old_chapters():
    outdir = BACKUP / 'chapters'
    outdir.mkdir(parents=True, exist_ok=True)
    secs = json.loads((BACKUP / 'sections.json').read_text(encoding='utf-8'))
    chs = json.loads((BACKUP / 'chapters.json').read_text(encoding='utf-8'))
    by_title = {c.get('title'): c for c in chs} if isinstance(chs, list) else {}
    for s in secs:
        t = s.get('title', 'untitled')
        (outdir / f'{t}.json').write_text(json.dumps({'section': s, 'chapter': by_title.get(t)}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('split old chapters ->', outdir)

def rollback_all():
    split_old_chapters()
    for f in ('sections.json', 'chapters.json', 'vocab.json'):
        shutil.copyfile(BACKUP / f, DATA / f)
    for f in ('story-guide.json', 'story-legacy.json'):
        p = DATA / f
        if p.exists():
            p.rename(DATA / (f + '.rollback-tmp'))
    toggle_shift(False)
    set_version()
    print('Rolled back to legacy 2026-10-10 story (1833 sentences).')

def restore_new():
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'import_story.py')], check=True)
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'repair_compare_cards.py')], check=True)
    for f in ('story-guide.json', 'story-legacy.json'):
        tmp = DATA / (f + '.rollback-tmp')
        if tmp.exists():
            tmp.replace(DATA / f)
    toggle_shift(True)
    set_version()
    print('Restored v6 six new stories.')

def rollback_chapter(title):
    split_old_chapters()
    pack = json.loads((BACKUP / 'chapters' / f'{title}.json').read_text(encoding='utf-8'))
    secs = json.loads((DATA / 'sections.json').read_text(encoding='utf-8'))
    chs = json.loads((DATA / 'chapters.json').read_text(encoding='utf-8'))
    for i, s in enumerate(secs):
        if s.get('title') == title:
            secs[i] = pack['section']
    for i, c in enumerate(chs):
        if c.get('title') == title:
            chs[i] = pack['chapter']
    (DATA / 'sections.json').write_text(json.dumps(secs, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (DATA / 'chapters.json').write_text(json.dumps(chs, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    set_version()
    print(f'Chapter rolled back: {title}')

if __name__ == '__main__':
    if '--all' in sys.argv: rollback_all()
    elif '--restore' in sys.argv: restore_new()
    elif '--split' in sys.argv: split_old_chapters()
    elif '--chapter' in sys.argv:
        rollback_chapter(sys.argv[sys.argv.index('--chapter') + 1])
    else:
        print(__doc__)

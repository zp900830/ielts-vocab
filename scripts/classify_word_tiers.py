#!/usr/bin/env python3
"""词汇价值分档生成器（2026-12-16，攻词 v2）

数据来源：wordfreq 3.x 的 Zipf 词频（zipf_frequency(w, 'en')，0–8，越高越常见）
判定规则（按顺序，命中即停；拿不准的一律落 rec 认读词）：
  1) 显式低价值清单 LOW_WORDS：过时/低频/专有场景（马车、三轮车、旧器物等），强制 low；
  2) 产出词 PROD_WORDS：用户目标（新西兰学习/生活 + 数据科学/学术）高频实用词，强制 prod；
  3) 通用高频：Zipf >= 4.15（约英语最常见 1 万词以内的常见词）→ prod；
  4) 其余默认 rec。
输出：data/word-tiers.json（扁平 {word: "prod"|"rec"|"low"}，键集合严格等于 data/vocab.json）。
修改名单只需改本文件再重跑；运行时逻辑只读取 data/word-tiers.json，不硬编码任何词。
用法：pip install wordfreq && python3 scripts/classify_word_tiers.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOCAB = ROOT / "data" / "vocab.json"
OUT = ROOT / "data" / "word-tiers.json"
ZIPF_PROD_THRESHOLD = 4.15

LOW_WORDS = {
    # 马车 / 三轮车 / 老式交通工具与器具
    "carriage", "wagon", "cart", "pedicab", "steamer", "oar", "rein", "plough", "bough",
    # 旧建筑 / 旧器物 / 过时生活场景
    "pagoda", "viaduct", "brickwork", "handrail", "eaves", "plumb", "wreath", "pail",
    "refectory", "appetiser", "scallion", "overcoat",
    # 低频/书面/专有场景词
    "hydrosphere", "lithosphere", "biorhythm", "pictograph", "logogram",
    "stricture", "gizmo", "flyby", "decimation", "slothful", "obtrusive", "mesmerize", "mortify",
}

PROD_WORDS = {
    # 新西兰学习与日常交流
    "accommodation", "orientation", "enrol", "enrollment", "semester", "assignment", "lecture",
    "tutorial", "scholarship", "supervisor", "deadline", "resume", "interview", "tenant",
    "landlord", "lease", "supermarket", "pharmacy", "appointment", "commute", "receipt",
    "invoice", "budget", "deposit", "insurance", "visa", "immigration", "sustainable",
    "recycling", "wellbeing", "counselling", "emergency", "ambulance", "weather", "forecast",
    # 数据科学 / 学术与职场
    "data", "research", "statistics", "sample", "variable", "hypothesis", "survey", "evidence",
    "theory", "ratio", "index", "network", "platform", "security", "program", "programme",
    "software", "database", "algorithm", "model", "analysis", "analyze", "analyse", "dataset",
    "experiment", "method", "methodology", "correlation", "probability", "distribution",
    "regression", "classification", "cluster", "prediction", "accuracy", "evaluate", "metric",
    "visualization", "visualisation", "dashboard", "pipeline", "code", "debug", "version",
    "repository", "documentation", "presentation", "report", "proposal", "collaborate",
    "communication", "feedback", "schedule", "priority", "efficient", "strategy", "significant",
    "significance", "academic", "cite", "citation", "reference", "plagiarism", "ethics",
    "climate", "environment", "pollution", "congestion", "transport", "public", "health",
    "service", "community", "culture", "society", "policy", "economy", "education",
}


def main():
    vocab = json.loads(VOCAB.read_text(encoding="utf-8"))
    try:
        from wordfreq import zipf_frequency
    except ImportError as e:
        raise SystemExit("缺少 wordfreq：pip install wordfreq 后重跑") from e
    out = {}
    low, prod, rec = [], [], []
    for w in sorted(vocab.keys()):
        key = str(w).strip().lower()
        z = zipf_frequency(key, "en")
        if key in LOW_WORDS:
            tier = "low"
        elif key in PROD_WORDS or z >= ZIPF_PROD_THRESHOLD:
            tier = "prod"
        else:
            tier = "rec"
        out[key] = tier
        if tier == "low": low.append((key, z))
        elif tier == "prod": prod.append((key, z))
        else: rec.append((key, z))
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=0, sort_keys=True) + "\n", encoding="utf-8")
    print(f"total={len(out)} prod={len(prod)} rec={len(rec)} low={len(low)}")
    print("LOW:", ", ".join(w for w, _ in low))
    print("LOW zipf:", ", ".join(f"{w}:{z:.2f}" for w, z in low))
    print("PROD samples:", ", ".join(f"{w}:{z:.2f}" for w, z in prod[:15]))
    print("REC samples:", ", ".join(f"{w}:{z:.2f}" for w, z in rec[:15]))


if __name__ == "__main__":
    main()

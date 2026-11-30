"""把 out/ 的資料集匯出成網站用的精簡 JSON（去掉 meta 裡的程式原文），寫到 site/data/。
用法：python3 site_export.py [site 目錄，預設 ./site]
每場 build.py 之後執行，再把 site/ 推到 GitHub，Cloudflare Pages 會自動重新部署。"""
import json, os, sys, glob, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "site")
DATA = os.path.join(SITE, "data")
os.makedirs(DATA, exist_ok=True)

CODE_LABELS = {"build.py", "news_model.py", "learner.py", "study.py", "calibrate.py", "LLM 評分準則", "輸入"}
inp = json.load(open(os.path.join(HERE, "inputs.json"), encoding="utf-8"))
names = []
for path in sorted(glob.glob(os.path.join(HERE, "out", "*.json"))):
    name = os.path.splitext(os.path.basename(path))[0]
    d = json.load(open(path, encoding="utf-8"))
    meta = [m for m in d.get("meta", []) if m.get("label") not in CODE_LABELS]
    with open(os.path.join(DATA, f"{name}.json"), "w", encoding="utf-8") as fh:
        json.dump({"rows": d.get("rows", []), "meta": meta}, fh, ensure_ascii=False, separators=(",", ":"))
    names.append(name)

manifest = {
    "updated_at": inp.get("updated_at"),
    "asof": inp.get("asof"),
    "exported_at": datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat(timespec="seconds"),
    "datasets": names,
}
json.dump(manifest, open(os.path.join(DATA, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"exported {len(names)} datasets -> {DATA}")

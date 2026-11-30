# 投資體感溫度計（網站版）

- `index.html`：靜態網頁，讀取 `data/*.json`。
- `data/`：每場更新後由 `site_export.py` 從 build.py 的 out/ 匯出。
- Cloudflare Pages 設定：Framework preset 選 None，Build command 留空，Build output directory 填 `/`。

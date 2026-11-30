/* 網站版的精簡 dash 介面：讓原本儀表板的 app.js 不改一行就能在獨立網站上執行。
   資料來源是 repo 最上層的 <資料集>.json（{rows, meta}），由排程每場更新。 */
(function () {
  const DATASETS = ['tech', 'factors', 'snapshots', 'davis', 'central_banks', 'news_coverage', 'calendar',
    'news', 'news_topics', 'learning', 'study_meta', 'study_series', 'study_corr', 'study_bands',
    'calib_meta', 'calib_summary', 'calib', 'taiex'];
  const store = {};      // id -> {status, data, meta}
  const calcs = {};      // id -> {inputs, fn}
  const calcCache = {};  // id -> {key, value}
  const draws = [];      // [name, fn]
  const listeners = [];

  function calcResult(id) {
    const spec = calcs[id];
    const ins = spec.inputs.map((i) => dash.data(i));
    if (ins.some((r) => r.status === 'error')) return {status: 'error', data: null};
    if (ins.some((r) => r.status !== 'ok')) return {status: 'loading', data: null};
    const key = ins.map((r) => r.version || 0).join(',');
    if (calcCache[id] && calcCache[id].key === key) return calcCache[id].value;
    let value;
    try { value = {status: 'ok', data: spec.fn(...ins.map((r) => r.data))}; }
    catch (e) { console.error('calc ' + id, e); value = {status: 'error', data: null, message: String(e)}; }
    calcCache[id] = {key, value};
    return value;
  }

  window.dash = {
    colors: ['#d97757', '#6a9bcc', '#8a9a5b', '#b07cc6', '#c9a227'],
    data(id) {
      if (calcs[id]) return calcResult(id);
      return store[id] || {status: 'loading', data: []};
    },
    calc(id, spec) { calcs[id] = spec; },
    loader() {},
    draw(name, fn) { draws.push([name, fn]); },
    onData(fn) { listeners.push(fn); },
    params() { return {}; }, setParams() {}, resetParams() {}, refresh() {}, setLink() {}
  };

  function render() {
    for (const [name, fn] of draws) {
      document.querySelectorAll(`[data-draw="${name}"]`).forEach((el) => {
        try { fn(el); } catch (e) { console.error('draw ' + name, e); }
      });
    }
    listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  }

  async function load(v) {
    let failed = 0;
    await Promise.all(DATASETS.map(async (id) => {
      try {
        const r = await fetch(`${id}.json?v=${encodeURIComponent(v)}`, {cache: 'no-cache'});
        if (!r.ok) throw new Error(r.status);
        const j = await r.json();
        store[id] = {status: 'ok', data: j.rows || [], meta: j.meta || [], version: v};
      } catch (e) {
        failed++;
        store[id] = {status: 'error', data: [], message: String(e)};
      }
    }));
    if (failed) { const el = document.getElementById('mt-err'); if (el) el.style.display = 'block'; }
    render();
  }

  async function start() {
    let v = Date.now();
    try {
      const m = await (await fetch('manifest.json', {cache: 'no-cache'})).json();
      v = m.exported_at || m.updated_at || v;
      const up = document.getElementById('mt-updated');
      if (up && m.updated_at) up.textContent = String(m.updated_at).replace('T', ' ').slice(0, 16);
    } catch (e) { /* 沒有 manifest 也照常載入 */ }
    render();
    load(v);
    let t;
    let lastW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      clearTimeout(t); t = setTimeout(render, 150);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

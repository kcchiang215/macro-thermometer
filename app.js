window.MT = {
  bands: [
    {max: 20, label: '冰冷（藍燈）', color: '#2f6fb5'},
    {max: 40, label: '偏冷（黃藍燈）', color: '#5aa0c8', bg: 'linear-gradient(90deg, #d9a400 0 50%, #2f6fb5 50% 100%)'},
    {max: 60, label: '溫和（綠燈）', color: '#3f9d55'},
    {max: 80, label: '偏熱（黃紅燈）', color: '#e0912b', bg: 'linear-gradient(90deg, #d9a400 0 50%, #d2403a 50% 100%)'},
    {max: 101, label: '過熱（紅燈）', color: '#d2403a'}
  ],
  band(s) { return MT.bands.find((b) => s < b.max); },
  // 與溫度計漸層相同的連續色階：取分數所在位置的顏色
  heat(s) {
    return d3.scaleLinear().domain([0, 20, 30, 50, 70, 80, 100])
      .range([0, 0, 1, 2, 3, 4, 4].map((i) => MT.bands[i].color)).interpolate(d3.interpolateRgb).clamp(true)(s);
  },
  fmt: d3.format(',.0f'),
  fmt2: d3.format(',.2f'),
  pct(v) { return (v > 0 ? '+' : '') + v.toFixed(1) + '%'; },
  ok(id) { const r = dash.data(id); return r.status === 'ok' ? r.data : null; },
  dateFmt: d3.utcFormat('%m/%d'),
  parse: d3.utcParse('%Y-%m-%d'),
  link(td, text, url) {
    if (url && (url.startsWith('https://') || url.startsWith('http://'))) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = text; td.appendChild(a); }
    else td.textContent = text;
  }
};

dash.calc('thermo', {
  title: '三支溫度計',
  description: '各期間因子分數 × 權重的加總，再對應到燈號色階',
  inputs: ['factors'],
  fn: (factors) => ['短期', '中期', '長期'].map((h) => {
    const fs = factors.filter((f) => f.horizon === h);
    const w = fs.reduce((a, f) => a + Number(f.weight), 0);
    const score = Math.round(fs.reduce((a, f) => a + Number(f.score) * Number(f.weight), 0) / w * 10) / 10;
    const label = score < 20 ? '冰冷（藍燈）' : score < 40 ? '偏冷（黃藍燈）' : score < 60 ? '溫和（綠燈）' : score < 80 ? '偏熱（黃紅燈）' : '過熱（紅燈）';
    return {horizon: h, score, label};
  })
});

dash.calc('thermo_summary', {
  title: '溫度計摘要',
  description: '每支溫度計的分數、燈號，以及偏離中性 50 分最多的推升與拖累因子（貢獻＝(分數−50)×權重）',
  inputs: ['factors'],
  fn: (factors) => ['短期', '中期', '長期'].map((h) => {
    const fs = factors.filter((f) => f.horizon === h);
    const w = fs.reduce((a, f) => a + Number(f.weight), 0);
    const score = Math.round(fs.reduce((a, f) => a + Number(f.score) * Number(f.weight), 0) / w * 10) / 10;
    const label = score < 20 ? '冰冷' : score < 40 ? '偏冷' : score < 60 ? '溫和' : score < 80 ? '偏熱' : '過熱';
    const contrib = fs.map((f) => ({name: f.factor.replace(/（.*?）/g, ''), score: Number(f.score), c: (Number(f.score) - 50) * Number(f.weight) / w}))
      .sort((a, b) => b.c - a.c);
    const ups = contrib.filter((x) => x.c > 1).slice(0, 2);
    const downs = contrib.filter((x) => x.c < -1).reverse().slice(0, 2);
    const fmt = (xs) => xs.map((x) => x.name).join('、');
    let text = `${score.toFixed(1)} 分，${label}。`;
    if (downs.length) text += `主要拖累：${fmt(downs)}。`;
    if (ups.length) text += `主要支撐：${fmt(ups)}。`;
    return {horizon: h, score, label, text};
  })
});

dash.calc('thermo_recent', {
  title: '溫度計近 7 日',
  description: '每場更新一個點（一天三場），保留最近 7 天的三支溫度計分數',
  inputs: ['snapshots'],
  fn: (snaps) => {
    const rows = snaps.filter((s) => s.recorded_at)
      .sort((a, b) => String(a.recorded_at).localeCompare(String(b.recorded_at)));
    const days = [...new Set(rows.map((s) => String(s.recorded_at).slice(0, 10)))].slice(-7);
    return rows.filter((s) => days.includes(String(s.recorded_at).slice(0, 10))).map((s) => ({
      at: String(s.recorded_at), date: String(s.recorded_at).slice(0, 10), time: String(s.recorded_at).slice(11, 16),
      short: s.thermo_short, mid: s.thermo_mid, long: s.thermo_long
    }));
  }
});

dash.calc('davis_state', {
  title: '戴維斯位置',
  description: '比較現在與起始觀察點（波段高點）的獲利成長率與本益比方向',
  inputs: ['davis'],
  fn: (davis) => {
    const a = davis[0], b = davis[davis.length - 1];
    const g = Number(b.eps_growth), dpe = Number(b.pe) - Number(a.pe);
    let state, explain;
    if (g >= 0 && dpe >= 0) { state = '戴維斯雙擊'; explain = '獲利成長、本益比擴張，股價受雙重推升。'; }
    else if (g >= 0 && dpe < 0) { state = '評價收縮（殺估值）'; explain = '獲利仍在成長，但市場降低願意付出的本益比。若獲利預估接著下修成負成長，就會落入戴維斯雙殺。'; }
    else if (g < 0 && dpe < 0) { state = '戴維斯雙殺'; explain = '獲利下修、本益比收縮，股價受雙重打壓。'; }
    else { state = '谷底預期（本夢比）'; explain = '獲利衰退，但市場已提前給高本益比，押注景氣回升。'; }
    return [{state, explain, eps_growth: g, pe_change: Math.round(dpe * 10) / 10}];
  }
});

function mtText(name, src, field, f) {
  dash.draw(name, (el) => {
    const r = dash.data(src);
    if (r.status !== 'ok' || !r.data || !r.data.length) { el.textContent = '—'; return; }
    const row = r.data[0];
    el.textContent = f ? f(row[field]) : row[field];
  });
}
mtText('asof', 'tech', 'asof');

dash.draw('thermo-summary', (el) => {
  el.replaceChildren();
  const d = MT.ok('thermo_summary');
  if (!d || !d.length) { el.textContent = '—'; return; }
  const by = Object.fromEntries(d.map((r) => [r.horizon, r]));
  const s = by['短期'].score, m = by['中期'].score, l = by['長期'].score;
  const near = (s + m) / 2;
  let head;
  if (s < 40 && m < 40 && l < 40) head = '三個期間都偏冷，市場處於全面降溫。';
  else if (s >= 60 && m >= 60 && l >= 60) head = '三個期間都偏熱，市場處於全面升溫。';
  else if (l - near >= 20) head = '長期明顯優於中短期：基本面支撐仍在，壓力主要來自近期的政策、資金與情緒面。';
  else if (near - l >= 20) head = '中短期熱度高於長期基本面：近期動能強，但基本面支撐相對薄弱。';
  else head = '三個期間溫度相近，方向大致一致。';
  const p = document.createElement('p'); p.className = 'mt-summary-head'; p.textContent = head; el.appendChild(p);
  const ul = document.createElement('ul'); ul.className = 'mt-summary-list';
  ['短期', '中期', '長期'].forEach((h) => {
    const r = by[h]; const li = document.createElement('li');
    const b = document.createElement('b'); b.textContent = h + ' '; b.style.color = MT.heat(r.score);
    li.appendChild(b); li.appendChild(document.createTextNode(r.text)); ul.appendChild(li);
  });
  el.appendChild(ul);
});
mtText('lead-stage', 'tech', 'stage');
mtText('lead-davis', 'davis_state', 'state');
mtText('davis-state', 'davis_state', 'state');
mtText('davis-explain', 'davis_state', 'explain');
mtText('tech-stage', 'tech', 'stage');
mtText('t-close', 'tech', 'close', (v) => MT.fmt2(v));
mtText('t-dd', 'tech', 'drawdown_pct', (v) => MT.pct(v));
mtText('t-rb', 'tech', 'rebound_pct', (v) => MT.pct(v));
mtText('t-rsi', 'tech', 'rsi14', (v) => v.toFixed(1));
mtText('t-ma20', 'tech', 'ma20', (v) => MT.fmt(v));
mtText('t-ma60', 'tech', 'ma60', (v) => MT.fmt(v));

dash.draw('leg-ma20', (el) => { el.style.background = dash.colors[0]; });
dash.draw('leg-ma60', (el) => { el.style.background = dash.colors[1]; });

[['short', '短期'], ['mid', '中期'], ['long', '長期']].forEach(([k, h]) => {
  const pick = () => { const d = MT.ok('thermo'); return d ? d.find((r) => r.horizon === h) : null; };
  dash.draw('score-' + k, (el) => { const r = pick(); el.textContent = r ? r.score.toFixed(1) : '—'; });
  dash.draw('pill-' + k, (el) => { const r = pick(); el.textContent = r ? r.label.split('（')[0] : '—'; el.style.background = r ? MT.heat(r.score) : 'var(--color-fg-muted)'; el.style.textShadow = '0 1px 2px rgba(0,0,0,.35)'; });
  dash.draw('spark-' + k, (el) => {
    el.replaceChildren();
    const d = (MT.ok('thermo_recent') || []).filter((r) => r[k] != null);
    const nDays = new Set(d.map((r) => r.date)).size;
    const cap = document.createElement('div'); cap.className = 'mt-spark-cap';
    cap.textContent = nDays >= 7 ? '近 7 日（每天 3 場）' : `近 7 日（每天 3 場，累積中 ${nDays}/7 天）`;
    el.appendChild(cap);
    if (!d.length) return;
    const W = Math.max(120, el.clientWidth || 160), H = 96, m = {t: 14, r: 22, b: 18, l: 8};
    const vals = d.map((r) => r[k]);
    const lo = Math.max(0, Math.min(...vals) - 6), hi = Math.min(100, Math.max(...vals) + 6);
    const x = d3.scalePoint().domain(d.map((r) => r.at)).range([m.l, W - m.r]).padding(d.length === 1 ? 0.5 : 0);
    const y = d3.scaleLinear().domain([lo, hi]).range([H - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
    // 換日處畫淡色分隔線
    d.forEach((r, i) => { if (i && r.date !== d[i - 1].date) {
      const xm = (x(r.at) + x(d[i - 1].at)) / 2;
      svg.append('line').attr('x1', xm).attr('x2', xm).attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-grid)');
    } });
    if (lo <= 50 && hi >= 50) svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(50)).attr('y2', y(50))
      .style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '3 3');
    if (d.length > 1) svg.append('path').datum(d).attr('d', d3.line().x((r) => x(r.at)).y((r) => y(r[k])))
      .style('fill', 'none').style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1.5);
    svg.selectAll(null).data(d).join('circle').attr('cx', (r) => x(r.at)).attr('cy', (r) => y(r[k]))
      .attr('r', (r, i) => (i === d.length - 1 ? 4.5 : 2.6)).style('fill', (r) => MT.heat(r[k]))
      .style('stroke', 'var(--color-panel)').style('stroke-width', 1.2)
      .append('title').text((r) => `${r.date.slice(5).replace('-', '/')} ${r.time} ${r[k].toFixed(1)}`);
    const last = d[d.length - 1];
    svg.append('text').attr('x', x(last.at) + 7).attr('y', y(last[k]) + 4).text(last[k].toFixed(0))
      .style('font-size', '11px').style('fill', 'var(--color-fg)');
    const lab = (r, anchor) => svg.append('text').attr('x', x(r.at)).attr('y', H - 4).attr('text-anchor', anchor)
      .text(r.date.slice(5).replace('-', '/')).style('font-size', '10px').style('fill', 'var(--cds-text-secondary)');
    if (d.length > 1) lab(d[0], 'start');
    lab(last, d.length > 1 ? 'end' : 'middle');
  });
  dash.draw('bg-' + k, (el) => {
    const r = pick();
    if (!r) { el.style.background = 'transparent'; el.style.borderTopColor = 'transparent'; return; }
    const c = d3.color(MT.heat(r.score));
    const tint = c.copy({opacity: 0.13});
    el.style.background = `linear-gradient(180deg, ${tint.formatRgb()} 0%, ${c.copy({opacity: 0.04}).formatRgb()} 100%)`;
    el.style.borderTopColor = c.formatRgb();
  });
  dash.draw('tube-' + k, (el) => {
    const r = pick();
    const svg = d3.select(el).attr('viewBox', '0 0 64 170');
    svg.selectAll('*').remove();
    const top = 10, bot = 132, x = 19, w = 16;
    svg.append('rect').attr('x', x).attr('y', top).attr('width', w).attr('height', bot - top + 8).attr('rx', 8).style('fill', 'var(--color-bg)').style('stroke', 'var(--color-border-line)');
    svg.append('circle').attr('cx', x + w / 2).attr('cy', 148).attr('r', 16).style('fill', 'var(--color-bg)').style('stroke', 'var(--color-border-line)');
    [0, 50, 100].forEach((t) => {
      const y = bot - (bot - top) * t / 100;
      svg.append('line').attr('x1', x + w + 2).attr('x2', x + w + 7).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-axis)');
      svg.append('text').attr('x', x + w + 9).attr('y', y + 3).text(t).style('fill', 'var(--cds-text-secondary)').style('font-size', '9px');
    });
    // 漸層：藍（0）→ 黃藍 → 綠 → 黃紅 → 紅（100），水銀柱依高度顯示到目前溫度為止的所有顏色
    const gid = 'mt-grad-' + k;
    const g = svg.append('defs').append('linearGradient').attr('id', gid).attr('gradientUnits', 'userSpaceOnUse')
      .attr('x1', 0).attr('x2', 0).attr('y1', bot).attr('y2', top);
    [[0, 0], [0.2, 0], [0.3, 1], [0.5, 2], [0.7, 3], [0.8, 4], [1, 4]].forEach(([o, i]) => {
      g.append('stop').attr('offset', o).attr('stop-color', MT.bands[i].color);
    });
    // 管壁內的淡色刻度帶，讓整條色階一眼可見
    svg.append('rect').attr('x', x + 4).attr('y', top + 4).attr('width', w - 8).attr('height', bot - top - 4).attr('rx', 4)
      .style('fill', `url(#${gid})`).style('opacity', 0.18);
    if (!r) return;
    const c = MT.band(r.score).color;
    const y = bot - (bot - top) * r.score / 100;
    svg.append('rect').attr('x', x + 4).attr('y', bot).attr('width', w - 8).attr('height', 150 - bot).style('fill', MT.bands[0].color);
    svg.append('rect').attr('x', x + 4).attr('y', y).attr('width', w - 8).attr('height', Math.max(0, bot - y + 4)).attr('rx', 4).style('fill', `url(#${gid})`);
    svg.append('circle').attr('cx', x + w / 2).attr('cy', 148).attr('r', 12).style('fill', MT.bands[0].color);
    svg.append('line').attr('x1', x - 3).attr('x2', x + w + 3).attr('y1', y).attr('y2', y).style('stroke', MT.heat(r.score)).style('stroke-width', 2);
  });
});

dash.draw('factor-rows', (tb) => {
  const d = MT.ok('factors');
  tb.replaceChildren();
  if (!d) { if (dash.data('factors').status === 'error') { const td = tb.insertRow().insertCell(); td.colSpan = 8; td.textContent = '因子資料載入失敗'; } return; }
  d.forEach((f) => {
    const tr = tb.insertRow();
    tr.insertCell().textContent = f.horizon;
    tr.insertCell().textContent = f.factor;
    tr.insertCell().textContent = f.value_text;
    const sc = tr.insertCell(); sc.className = 'num';
    sc.textContent = Number(f.score).toFixed(1);
    const bar = document.createElement('span'); bar.className = 'mt-bar';
    bar.style.width = Math.max(2, f.score * 0.5) + 'px'; bar.style.background = MT.band(f.score).color; sc.appendChild(bar);
    const wt = tr.insertCell(); wt.className = 'num'; wt.textContent = Math.round(f.weight * 100) + '%';
    const wd = tr.insertCell(); wd.className = 'num'; wd.textContent = Number(f.weighted).toFixed(1);
    const ru = tr.insertCell(); ru.className = 'mt-muted'; ru.textContent = f.rule;
    MT.link(tr.insertCell(), f.source, f.url);
  });
});

dash.draw('cb-rows', (tb) => {
  const d = MT.ok('central_banks'); tb.replaceChildren(); if (!d) return;
  d.forEach((r) => {
    const tr = tb.insertRow();
    MT.link(tr.insertCell(), r.bank, r.url);
    tr.insertCell().textContent = r.rate;
    tr.insertCell().textContent = r.next_text;
    tr.insertCell().textContent = r.expect;
    const st = tr.insertCell(); st.textContent = r.stance;
    st.className = /緊縮|鷹/.test(r.stance) ? 'mt-tone-dn' : /寬/.test(r.stance) ? 'mt-tone-up' : '';
  });
});

dash.draw('news-coverage', (el) => {
  el.replaceChildren();
  const d = MT.ok('news_coverage');
  const s = d ? d.find((r) => r.kind === 'summary') : null;
  if (!s) { el.textContent = '涵蓋率：—'; return; }
  const runs = d.filter((r) => r.kind === 'run');
  const tiles = [
    ['近 7 日新聞', `${s.window_n} 則`],
    ['來源數', `${s.n_sources} 家`],
    ['固定來源／搜尋', `${s.fixed_n}／${s.search_n}`],
    ['讀不到內文', s.body_fail_pct == null ? '—' : `${s.body_fail_pct}%`],
    ['最多的來源', `${s.top_source} ${s.top_share ?? '—'}%`]
  ];
  const wrap = document.createElement('div'); wrap.className = 'mt-cov-tiles';
  tiles.forEach(([k, v]) => {
    const t = document.createElement('div'); t.className = 'mt-cov-tile';
    const a = document.createElement('div'); a.className = 'mt-tile-k'; a.textContent = k;
    const b = document.createElement('div'); b.className = 'mt-cov-v'; b.textContent = v;
    t.append(a, b); wrap.appendChild(t);
  });
  el.appendChild(wrap);
  const p = document.createElement('p'); p.className = 'mt-desc';
  const last = runs[runs.length - 1];
  p.textContent = '來源分布：' + (s.sources_text || '—') +
    (last ? `。最近一場（${String(last.at).slice(5, 16).replace('T', ' ')}）新增 ${last.added ?? 0} 則，固定來源讀取 ${last.fixed_ok ?? '—'}／${last.fixed_total ?? '—'}。` : '。固定來源從下一場開始計入。');
  el.appendChild(p);
});

dash.draw('upcoming', (ul) => {
  ul.replaceChildren();
  const d = MT.ok('calendar');
  if (!d) { const li = document.createElement('li'); li.className = 'mt-muted'; li.textContent = '—'; ul.appendChild(li); return; }
  // 以台北時間的今天為起點，含今天共 3 天
  const tp = new Date(Date.now() + 8 * 3600e3);
  const day = (n) => new Date(Date.UTC(tp.getUTCFullYear(), tp.getUTCMonth(), tp.getUTCDate() + n)).toISOString().slice(0, 10);
  const from = day(0), to = day(2);
  const rows = d.filter((r) => r.date >= from && r.date <= to && Number(r.importance) >= 2)
    .sort((a, b) => a.date.localeCompare(b.date) || Number(b.importance) - Number(a.importance));
  if (!rows.length) { const li = document.createElement('li'); li.className = 'mt-muted'; li.textContent = '近 3 日沒有 ★★ 以上的重要事件'; ul.appendChild(li); return; }
  rows.forEach((r) => {
    const li = document.createElement('li');
    const dt = MT.parse(r.date);
    const dd = document.createElement('span'); dd.className = 'mt-up-date';
    dd.textContent = (r.date === from ? '今天 ' : r.date === day(1) ? '明天 ' : '') + MT.dateFmt(dt) + '（' + '日一二三四五六'[dt.getUTCDay()] + '）' + (r.confirmed ? '' : ' 未定');
    const rg = document.createElement('span'); rg.className = 'mt-up-region'; rg.textContent = r.region;
    const ev = document.createElement('span'); ev.className = 'mt-up-event'; MT.link(ev, r.event, r.url);
    const st = document.createElement('span'); st.className = 'mt-stars'; st.textContent = '★'.repeat(r.importance);
    li.append(dd, rg, ev, st); ul.appendChild(li);
  });
});

dash.draw('cal-rows', (tb) => {
  const d = MT.ok('calendar'); tb.replaceChildren(); if (!d) return;
  const today = new Date();
  d.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach((r) => {
    const tr = tb.insertRow();
    tr.dataset.key = [r.date, r.event].map(encodeURIComponent).join(',');
    const dt = MT.parse(r.date);
    if (dt < today) tr.className = 'mt-muted';
    const dc = tr.insertCell();
    dc.textContent = MT.dateFmt(dt) + '（' + '日一二三四五六'[dt.getUTCDay()] + '）';
    if (!r.confirmed) { const u = document.createElement('span'); u.className = 'mt-muted'; u.textContent = ' 未定'; dc.appendChild(u); }
    tr.insertCell().textContent = r.region;
    MT.link(tr.insertCell(), r.event, r.url);
    const im = tr.insertCell(); im.className = 'mt-stars'; im.textContent = '★'.repeat(r.importance) + '☆'.repeat(3 - r.importance);
  });
});

dash.draw('news-rows', (tb) => {
  const d = MT.ok('news'); tb.replaceChildren(); if (!d) return;
  const cls = (v) => v > 0.05 ? 'num mt-tone-up' : v < -0.05 ? 'num mt-tone-dn' : 'num';
  const sgn = (v, f) => (v > 0 ? '+' : '') + f(v);
  d.filter((r) => r.lex != null && r.ensemble != null && r.weight != null).forEach((r) => {
    const tr = tb.insertRow();
    tr.dataset.key = [r.date, r.headline].map(encodeURIComponent).join(',');
    tr.insertCell().textContent = MT.dateFmt(MT.parse(r.date));
    const h = tr.insertCell(); MT.link(h, r.headline, r.url);
    const src = document.createElement('div'); src.className = 'mt-muted'; src.style.fontSize = 'var(--cds-font-size-caption)';
    src.textContent = r.source + (r.lex_hits ? '｜命中：' + r.lex_hits : ''); h.appendChild(src);
    const tp = tr.insertCell(); tp.className = 'mt-muted'; tp.textContent = r.topics;
    const lx = tr.insertCell(); lx.className = cls(r.lex); lx.textContent = sgn(r.lex, (v) => v.toFixed(2));
    const mlc = tr.insertCell();
    if (r.ml == null) { mlc.className = 'num mt-muted'; mlc.textContent = '—'; }
    else { mlc.className = cls(r.ml); mlc.textContent = sgn(r.ml, (v) => v.toFixed(2)); }
    const lm = tr.insertCell(); lm.className = cls(r.llm); lm.textContent = sgn(r.llm, (v) => String(v));
    const en = tr.insertCell(); en.className = cls(r.ensemble); en.textContent = sgn(r.ensemble, (v) => v.toFixed(2));
    const w = tr.insertCell(); w.className = 'num'; w.textContent = r.weight.toFixed(2);
    const ag = tr.insertCell(); ag.textContent = r.agree ? '一致' : '分歧'; ag.className = r.agree ? 'mt-muted' : 'mt-tone-dn';
  });
});

dash.draw('topic-rows', (tb) => {
  const d = MT.ok('news_topics'); tb.replaceChildren(); if (!d) return;
  d.forEach((r) => {
    const tr = tb.insertRow();
    tr.insertCell().textContent = r.topic;
    const s = tr.insertCell(); s.className = 'num'; s.textContent = r.score.toFixed(1);
    const bar = document.createElement('span'); bar.className = 'mt-bar'; bar.style.width = Math.max(2, r.score * 0.5) + 'px'; bar.style.background = MT.band(r.score).color; s.appendChild(bar);
    const c = tr.insertCell(); c.className = 'num'; c.textContent = r.count;
    const e = tr.insertCell(); e.className = 'num'; e.textContent = r.eff_n.toFixed(2);
  });
});

dash.calc('learning_now', {
  title: '學習狀態（最新一次）',
  description: '學習紀錄的最後一列，加上標籤分布文字',
  inputs: ['learning'],
  fn: (learning) => {
    if (!learning.length) return [];
    const r = learning[learning.length - 1];
    return [{...r, dist_text: `${r.neg}／${r.neu}／${r.pos}`}];
  }
});
const mtF = (v) => (v == null ? '—' : Number(v).toFixed(3));
mtText('l-n', 'learning_now', 'n');
mtText('l-min', 'learning_now', 'min_n');
mtText('l-dist', 'learning_now', 'dist_text');
mtText('l-lexacc', 'learning_now', 'lex_acc_all', (v) => (v == null ? '—' : (v * 100).toFixed(1) + '%'));
mtText('l-mlf1', 'learning_now', 'ml_f1', mtF);
mtText('l-lexf1', 'learning_now', 'lex_f1', mtF);
mtText('l-state', 'learning_now', 'state');

dash.draw('learn-rows', (tb) => {
  const d = MT.ok('learning'); tb.replaceChildren(); if (!d) return;
  d.slice().reverse().forEach((r) => {
    const tr = tb.insertRow();
    tr.insertCell().textContent = r.date;
    const n = tr.insertCell(); n.className = 'num'; n.textContent = r.n;
    const a = tr.insertCell(); a.className = 'num'; a.textContent = r.added;
    const la = tr.insertCell(); la.className = 'num'; la.textContent = r.lex_acc_all == null ? '—' : (r.lex_acc_all * 100).toFixed(1) + '%';
    const mf = tr.insertCell(); mf.className = 'num'; mf.textContent = mtF(r.ml_f1);
    const lf = tr.insertCell(); lf.className = 'num'; lf.textContent = mtF(r.lex_f1);
    const st = tr.insertCell(); st.textContent = r.state; st.className = r.active ? 'mt-tone-up' : 'mt-muted';
  });
});

mtText('s-hist', 'study_meta', 'hist_n');
mtText('s-min', 'study_meta', 'min_n');
mtText('s-proxy', 'study_meta', 'proxy_n');
mtText('s-snap', 'study_meta', 'snap_n');
const MT_SC = {proxy: 'var(--cds-chart-muted)', short: () => dash.colors[0], mid: () => dash.colors[1], long: () => dash.colors[2] || dash.colors[0]};
const mtCol = (k) => (typeof MT_SC[k] === 'function' ? MT_SC[k]() : MT_SC[k]);
['proxy', 'short', 'mid', 'long'].forEach((k) => dash.draw('sleg-' + k, (el) => { el.style.background = mtCol(k); }));

dash.draw('study-chart', (el) => {
  const d = MT.ok('study_series');
  el.replaceChildren();
  if (!d) { el.textContent = dash.data('study_series').status === 'error' ? '研究資料載入失敗' : '—'; return; }
  const rows = d.map((r) => ({...r, dt: MT.parse(r.date)}));
  // 缺口（>10 天）處斷線
  rows.forEach((r, i) => { r.gap = i > 0 && (r.dt - rows[i - 1].dt) > 10 * 864e5; });
  const W = el.clientWidth || 320, H = 280, m = {t: 10, r: 40, b: 24, l: 52};
  const x = d3.scaleUtc().domain(d3.extent(rows, (r) => r.dt)).range([m.l, W - m.r]);
  const yL = d3.scaleLinear().domain(d3.extent(rows, (r) => r.close)).nice().range([H - m.b, m.t]);
  const yR = d3.scaleLinear().domain([0, 100]).range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(W / 100))).tickFormat(d3.utcFormat('%y/%m'))).call((g) => g.selectAll('line,.domain').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(yL).ticks(5).tickFormat(d3.format(',.0f')).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').style('stroke', 'var(--cds-chart-grid)'));
  svg.append('g').attr('transform', `translate(${W - m.r},0)`).call(d3.axisRight(yR).tickValues([0, 50, 100])).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').remove());
  const ln = (k, y) => d3.line().defined((r) => r[k] != null && !r.gap).x((r) => x(r.dt)).y((r) => y(r[k]));
  svg.append('path').datum(rows).attr('d', ln('proxy', yR)).style('fill', 'none').style('stroke', mtCol('proxy')).style('stroke-width', 1.2);
  ['short', 'mid', 'long'].forEach((k) => {
    const pts = rows.filter((r) => r[k] != null);
    svg.append('path').datum(rows).attr('d', ln(k, yR)).style('fill', 'none').style('stroke', mtCol(k)).style('stroke-width', 1.8);
    svg.selectAll(null).data(pts).join('circle').attr('cx', (r) => x(r.dt)).attr('cy', (r) => yR(r[k])).attr('r', 2.5).style('fill', mtCol(k));
  });
  svg.append('path').datum(rows).attr('d', ln('close', yL)).style('fill', 'none').style('stroke', 'var(--color-fg)').style('stroke-width', 1.6);
  const tip = document.createElement('div'); tip.className = 'mt-tip'; tip.hidden = true; el.appendChild(tip);
  const bis = d3.bisector((r) => r.dt).center;
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).style('fill', 'transparent')
    .on('pointermove', (ev) => {
      const [px] = d3.pointer(ev); const r = rows[bis(rows, x.invert(px))];
      const parts = [`${r.date} 指數 ${MT.fmt(r.close)}`, `技術子溫度 ${r.proxy}`];
      [['short', '短期'], ['mid', '中期'], ['long', '長期']].forEach(([k, n]) => { if (r[k] != null) parts.push(`${n} ${r[k]}`); });
      tip.hidden = false; tip.textContent = parts.join(' · ');
      tip.style.left = Math.max(0, Math.min(x(r.dt) + 10, W - tip.offsetWidth - 4)) + 'px'; tip.style.top = '4px';
    })
    .on('pointerleave', () => { tip.hidden = true; });
});

dash.draw('corr-rows', (tb) => {
  const d = MT.ok('study_corr'); tb.replaceChildren(); if (!d) return;
  d.forEach((r) => {
    const tr = tb.insertRow();
    tr.dataset.key = [r.kind, r.thermo, r.horizon].map(encodeURIComponent).join(',');
    tr.insertCell().textContent = r.kind;
    tr.insertCell().textContent = r.thermo;
    tr.insertCell().textContent = r.horizon;
    const n = tr.insertCell(); n.className = 'num'; n.textContent = r.n;
    const rho = tr.insertCell(); rho.className = r.rho == null ? 'num mt-muted' : r.rho > 0 ? 'num mt-tone-up' : 'num mt-tone-dn'; rho.textContent = r.rho == null ? '—' : (r.rho > 0 ? '+' : '') + r.rho.toFixed(2);
    const p = tr.insertCell(); p.className = 'num'; p.textContent = r.p_adj == null ? '—' : r.p_adj.toFixed(3);
    const st = tr.insertCell(); st.textContent = r.status; st.className = /顯著）/.test(r.status) ? '' : 'mt-muted';
  });
});

dash.draw('band-rows', (tb) => {
  const d = MT.ok('study_bands'); tb.replaceChildren(); if (!d) return;
  d.forEach((r) => {
    const tr = tb.insertRow();
    tr.dataset.key = [r.kind, r.thermo, r.band].map(encodeURIComponent).join(',');
    tr.insertCell().textContent = r.kind;
    tr.insertCell().textContent = r.thermo;
    tr.insertCell().textContent = r.band;
    const n = tr.insertCell(); n.className = 'num'; n.textContent = r.n;
    const a = tr.insertCell(); a.className = r.avg_ret == null ? 'num mt-muted' : r.avg_ret > 0 ? 'num mt-tone-up' : 'num mt-tone-dn'; a.textContent = r.avg_ret == null ? '—' : (r.avg_ret > 0 ? '+' : '') + r.avg_ret.toFixed(2) + '%';
    const w = tr.insertCell(); w.className = 'num'; w.textContent = r.win_rate == null ? '—' : r.win_rate.toFixed(1) + '%';
  });
});

mtText('c-pct', 'calib_meta', 'bf_pct', (v) => (v == null ? '—' : v.toFixed(1) + '%'));
dash.draw('c-months', (el) => {
  const d = MT.ok('calib_meta'); const r = d && d[0];
  el.textContent = r ? `${r.bf_months_have}／${r.bf_months_total}` : '—';
});
mtText('c-first', 'calib_meta', 'first_date');
mtText('c-missing', 'calib_meta', 'bf_missing');
const mtStatusCls = (s) => (s === '採用校準' ? 'mt-tone-up' : s === '資料不足' ? 'mt-muted' : '');
dash.draw('calsum-rows', (tb) => {
  const d = MT.ok('calib_summary'); tb.replaceChildren(); if (!d) return;
  d.forEach((r) => {
    const tr = tb.insertRow();
    tr.dataset.key = encodeURIComponent(r.thermo);
    tr.insertCell().textContent = r.thermo;
    tr.insertCell().textContent = r.horizons;
    const s = tr.insertCell(); s.className = 'num'; s.textContent = r.score_now == null ? '—' : Number(r.score_now).toFixed(1);
    const c = tr.insertCell(); c.className = r.score_cal == null ? 'num mt-muted' : 'num'; c.textContent = r.score_cal == null ? '—' : r.score_cal.toFixed(1);
    const p = tr.insertCell(); p.className = 'num'; p.textContent = r.progress.toFixed(0) + '%';
    const bar = document.createElement('span'); bar.className = 'mt-bar'; bar.style.width = Math.max(2, r.progress * 0.5) + 'px'; bar.style.background = 'var(--cds-chart-muted)'; p.appendChild(bar);
    const st = tr.insertCell(); st.textContent = r.status; st.className = mtStatusCls(r.status);
  });
});
dash.draw('cal-detail-rows', (tb) => {
  const d = MT.ok('calib'); tb.replaceChildren(); if (!d) return;
  const ic = (v) => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(3));
  const icCls = (v) => (v == null ? 'num mt-muted' : v > 0 ? 'num mt-tone-up' : 'num mt-tone-dn');
  d.forEach((r) => {
    const tr = tb.insertRow();
    tr.dataset.key = [r.thermo, r.horizon].map(encodeURIComponent).join(',');
    tr.insertCell().textContent = r.thermo;
    tr.insertCell().textContent = r.horizon;
    const n = tr.insertCell(); n.className = 'num'; n.textContent = r.n_samples;
    const nd = tr.insertCell(); nd.className = 'num mt-muted'; nd.textContent = r.need;
    const a = tr.insertCell(); a.className = icCls(r.ic_cal); a.textContent = ic(r.ic_cal);
    const p = tr.insertCell(); p.className = 'num'; p.textContent = r.p_cal == null ? '—' : r.p_cal.toFixed(3);
    const b = tr.insertCell(); b.className = icCls(r.ic_base); b.textContent = ic(r.ic_base);
    const st = tr.insertCell(); st.textContent = r.status; st.className = mtStatusCls(r.status);
  });
});

dash.draw('news-all', (el) => {
  const d = MT.ok('news_topics'); const r = d ? d.find((x) => x.topic === '全部新聞') : null;
  el.textContent = r ? r.score.toFixed(1) : '—';
});

dash.draw('price-chart', (el) => {
  const d = MT.ok('taiex');
  el.replaceChildren();
  if (!d) { el.textContent = dash.data('taiex').status === 'error' ? '指數資料載入失敗' : '—'; return; }
  const W = el.clientWidth || 320, H = 280, m = {t: 10, r: 10, b: 24, l: 52};
  const rows = d.map((r) => ({...r, dt: MT.parse(r.date)}));
  const x = d3.scaleUtc().domain(d3.extent(rows, (r) => r.dt)).range([m.l, W - m.r]);
  const vals = rows.flatMap((r) => [r.close, r.ma20, r.ma60].filter((v) => v != null));
  const y = d3.scaleLinear().domain(d3.extent(vals)).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(W / 90))).tickFormat(d3.utcFormat('%m/%d'))).call((g) => g.selectAll('line,.domain').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(d3.format(',.0f')).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').style('stroke', 'var(--cds-chart-grid)'));
  const line = (k) => d3.line().defined((r) => r[k] != null).x((r) => x(r.dt)).y((r) => y(r[k]));
  [['ma60', dash.colors[1]], ['ma20', dash.colors[0]], ['close', 'var(--color-fg)']].forEach(([k, c]) => {
    svg.append('path').datum(rows).attr('d', line(k)).style('fill', 'none').style('stroke', c).style('stroke-width', k === 'close' ? 1.8 : 1.4);
  });
  const tip = document.createElement('div'); tip.className = 'mt-tip'; tip.hidden = true; el.appendChild(tip);
  const dot = svg.append('circle').attr('r', 3.5).style('fill', 'var(--color-fg)').style('display', 'none');
  const bis = d3.bisector((r) => r.dt).center;
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).style('fill', 'transparent')
    .on('pointermove', (ev) => {
      const [px] = d3.pointer(ev); const r = rows[bis(rows, x.invert(px))];
      dot.style('display', null).attr('cx', x(r.dt)).attr('cy', y(r.close));
      tip.hidden = false;
      tip.textContent = `${MT.dateFmt(r.dt)} 收 ${MT.fmt2(r.close)}` + (r.ma20 ? ` · 月線 ${MT.fmt(r.ma20)}` : '') + (r.ma60 ? ` · 季線 ${MT.fmt(r.ma60)}` : '');
      const tx = Math.min(x(r.dt) + 10, W - tip.offsetWidth - 4);
      tip.style.left = Math.max(0, tx) + 'px'; tip.style.top = '4px';
    })
    .on('pointerleave', () => { tip.hidden = true; dot.style('display', 'none'); });
});

dash.draw('rsi-chart', (el) => {
  const d = MT.ok('taiex');
  el.replaceChildren();
  if (!d) return;
  const rows = d.filter((r) => r.rsi14 != null).map((r) => ({...r, dt: MT.parse(r.date)}));
  const W = el.clientWidth || 320, H = 120, m = {t: 8, r: 10, b: 20, l: 52};
  const x = d3.scaleUtc().domain(d3.extent(rows, (r) => r.dt)).range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain([0, 100]).range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
  [30, 70].forEach((v) => svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(v)).attr('y2', y(v)).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '3 3'));
  svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).tickValues([30, 50, 70])).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').remove());
  svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(W / 90))).tickFormat(d3.utcFormat('%m/%d'))).call((g) => g.selectAll('line,.domain').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('path').datum(rows).attr('d', d3.line().x((r) => x(r.dt)).y((r) => y(r.rsi14))).style('fill', 'none').style('stroke', dash.colors[2] || dash.colors[0]).style('stroke-width', 1.5);
});

dash.draw('davis-chart', (el) => {
  const d = MT.ok('davis');
  el.replaceChildren();
  if (!d) return;
  // 對稱座標：十字中心 = (0% 成長, 15 倍長期均值本益比)
  const XR = 80, YC = 15, YR = 10;
  const W = el.clientWidth || 320;
  const m = {t: 24, r: 16, b: 44, l: 52};
  const side = Math.min(W - m.l - m.r, 340);
  const H = side + m.t + m.b;
  const ox = m.l + (W - m.l - m.r - side) / 2;
  const x = d3.scaleLinear().domain([-XR, XR]).range([ox, ox + side]);
  const y = d3.scaleLinear().domain([YC - YR, YC + YR]).range([m.t + side, m.t]);
  const svg = d3.select(el).append('svg').attr('width', W).attr('height', H);
  const cx = x(0), cy = y(YC), L = x(-XR), R = x(XR), T = y(YC + YR), B = y(YC - YR);
  const q = [
    [cx, T, R - cx, cy - T, '戴維斯雙擊', '獲利↑ 本益比↑', 'rgba(210,64,58,.08)', 'end', 'top'],
    [L, T, cx - L, cy - T, '本夢比', '獲利↓ 本益比↑', 'rgba(63,157,85,.08)', 'start', 'top'],
    [L, cy, cx - L, B - cy, '戴維斯雙殺', '獲利↓ 本益比↓', 'rgba(47,111,181,.10)', 'start', 'bottom'],
    [cx, cy, R - cx, B - cy, '殺估值', '獲利↑ 本益比↓', 'rgba(224,145,43,.08)', 'end', 'bottom']
  ];
  q.forEach(([qx, qy, qw, qh, t, sub, c, anchor, vpos]) => {
    svg.append('rect').attr('x', qx).attr('y', qy).attr('width', qw).attr('height', qh).style('fill', c);
    const tx = anchor === 'end' ? qx + qw - 8 : qx + 8;
    const ty = vpos === 'top' ? qy + 18 : qy + qh - 22;
    svg.append('text').attr('x', tx).attr('y', ty).attr('text-anchor', anchor).text(t).style('fill', 'var(--color-fg)').style('font-weight', '500');
    svg.append('text').attr('x', tx).attr('y', ty + 15).attr('text-anchor', anchor).text(sub);
  });
  svg.append('line').attr('x1', cx).attr('x2', cx).attr('y1', T).attr('y2', B).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '4 3');
  svg.append('line').attr('x1', L).attr('x2', R).attr('y1', cy).attr('y2', cy).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '4 3');
  svg.append('g').attr('transform', `translate(0,${B})`).call(d3.axisBottom(x).tickValues([-80, -40, 0, 40, 80]).tickFormat((v) => (v > 0 ? '+' : '') + v + '%')).call((g) => g.selectAll('line,.domain').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('g').attr('transform', `translate(${L},0)`).call(d3.axisLeft(y).tickValues([5, 10, 15, 20, 25]).tickFormat((v) => v + '倍')).call((g) => g.selectAll('line,.domain').style('stroke', 'var(--cds-chart-axis)'));
  svg.append('text').attr('x', (L + R) / 2).attr('y', B + 36).attr('text-anchor', 'middle').text('獲利成長率（預估）').style('fill', 'var(--color-fg)');
  svg.append('text').attr('transform', `translate(${L - 40},${(T + B) / 2}) rotate(-90)`).attr('text-anchor', 'middle').text('本益比').style('fill', 'var(--color-fg)');
  svg.append('text').attr('x', R).attr('y', cy - 5).attr('text-anchor', 'end').text('長期均值 15 倍');
  svg.append('defs').append('marker').attr('id', 'mt-arrow').attr('viewBox', '0 0 10 10').attr('refX', 9).attr('refY', 5).attr('markerWidth', 7).attr('markerHeight', 7).attr('orient', 'auto').append('path').attr('d', 'M0,0L10,5L0,10z').style('fill', 'var(--color-fg-muted)');
  for (let i = 1; i < d.length; i++) {
    const a = d[i - 1], b = d[i];
    if (a.eps_growth === b.eps_growth && Math.abs(a.pe - b.pe) < 0.05) continue;
    svg.append('line').attr('x1', x(a.eps_growth)).attr('y1', y(a.pe)).attr('x2', x(b.eps_growth)).attr('y2', y(b.pe)).style('stroke', 'var(--color-fg-muted)').style('stroke-width', 1.3).attr('marker-end', 'url(#mt-arrow)');
  }
  d.forEach((p, i) => {
    const last = i === d.length - 1;
    const px = x(p.eps_growth), py = y(p.pe);
    svg.append('circle').attr('cx', px).attr('cy', py).attr('r', last ? 6 : 4.5).style('fill', last ? 'var(--color-fg)' : dash.colors[0]);
    // 現在：左上；第一點：左側；其餘：右下，避免重疊
    const pos = last ? {dx: -10, dy: -8, a: 'end'} : i === 0 ? {dx: 0, dy: 20, a: 'end'} : {dx: -10, dy: 16, a: 'end'};
    svg.append('text').attr('x', px + pos.dx).attr('y', py + pos.dy).attr('text-anchor', pos.a)
      .text(`${p.point} ${p.pe}倍`)
      .style('fill', last ? 'var(--color-fg)' : 'var(--cds-text-secondary)').style('font-weight', last ? '500' : '400');
  });
});

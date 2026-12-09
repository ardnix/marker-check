// 実測距離 → マーカー中心の配置（2D）と整合チェック。ブラウザでも Node でも動く。
// metric_calibration.py の solve_layout と同じ考え方: 0 を原点、1 を +x 軸上に置き、
// 中心間距離の二乗誤差が最小になる配置を求める（ガウス・ニュートン法）。
(function (root) {
  'use strict';
  const PAIRS = ['0-1', '1-2', '2-3', '3-0', '0-2', '1-3'];
  const DIAG = new Set(['0-2', '1-3']);

  // 測り方に応じて中心間距離 [cm] に換算する。
  // inner: 黒い四角の内側の端どうし（辺は +一辺、対角は +一辺×√2）
  // outer: 外側の端どうし（辺は −一辺、対角は −一辺×√2）
  // マーカーが四角形の辺に沿ってまっすぐ置かれている前提の近似。
  function toCenter(pair, cm, mode, side) {
    if (!(cm > 0)) return null;
    const k = DIAG.has(pair) ? Math.SQRT2 : 1;
    if (mode === 'inner') return cm + side * k;
    if (mode === 'outer') return cm - side * k;
    return cm;
  }

  function solve5(A, b) { // 小さな連立一次方程式（部分ピボット付き消去）
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) {
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  }

  // d: {'0-1': cm, ...}（中心間）。返り値: {pts, resid, maxAbs} か {error}
  function layout(d) {
    const have = PAIRS.filter(p => d[p] > 0);
    if (have.length < 5) return { error: `距離が ${have.length} 本です。配置を決めるには 5 本以上（できれば 6 本）必要です。` };
    // 初期値: 0-1-2 の三角形、3 は 1 の反対側（時計回り/反時計回りの並び）
    const a = d['0-1'] || 100, b = d['1-2'] || 100, c = d['0-2'] || Math.hypot(a, b);
    let x2 = (a * a + c * c - b * b) / (2 * a), y2 = Math.sqrt(Math.max(c * c - x2 * x2, 1));
    const e = d['3-0'] || b, f = d['2-3'] || a;
    let x3 = 0, y3 = e;
    if (d['3-0'] > 0 && d['2-3'] > 0) { // 0 と 2 からの距離で 3 を置く（1 と反対側）
      // 1 は (a, 0)、2 は y2 > 0 なので 1 は直線 0→2 の右側。3 は左側（法線 (-uy, ux) の向き）に置く
      const ux = x2 / c, uy = y2 / c, t = (e * e - f * f + c * c) / (2 * c);
      const h = Math.sqrt(Math.max(e * e - t * t, 1));
      x3 = ux * t - uy * h; y3 = uy * t + ux * h;
    }
    // パラメータ: [x1, x2, y2, x3, y3]（0 は原点、y1 = 0）
    let q = [a, x2, y2, x3, y3];
    const P = q => [[0, 0], [q[0], 0], [q[1], q[2]], [q[3], q[4]]];
    const idx = { 0: null, 1: [0, null], 2: [1, 2], 3: [3, 4] };
    for (let it = 0; it < 50; it++) {
      const pts = P(q), J = [], r = [];
      for (const pr of have) {
        const [i, j] = pr.split('-').map(Number), [xi, yi] = pts[i], [xj, yj] = pts[j];
        const L = Math.hypot(xi - xj, yi - yj) || 1e-9, row = [0, 0, 0, 0, 0];
        const g = [(xi - xj) / L, (yi - yj) / L];
        if (idx[i]) idx[i].forEach((k, n) => { if (k !== null) row[k] += g[n]; });
        if (idx[j]) idx[j].forEach((k, n) => { if (k !== null) row[k] -= g[n]; });
        J.push(row); r.push(L - d[pr]);
      }
      const JtJ = [0, 1, 2, 3, 4].map(u => [0, 1, 2, 3, 4].map(v => J.reduce((s, row) => s + row[u] * row[v], 0) + (u === v ? 1e-6 : 0)));
      const Jtr = [0, 1, 2, 3, 4].map(u => J.reduce((s, row, k) => s + row[u] * r[k], 0));
      const step = solve5(JtJ, Jtr);
      if (!step) break;
      q = q.map((v, k) => v - step[k]);
      if (Math.max(...step.map(Math.abs)) < 1e-9) break;
    }
    const pts = P(q), resid = {};
    for (const pr of have) {
      const [i, j] = pr.split('-').map(Number);
      resid[pr] = d[pr] - Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]); // 実測 − 配置
    }
    const maxAbs = Math.max(...Object.values(resid).map(Math.abs));
    // 自己交差（0-1-2-3 の順に結ぶと×になる）なら並びが違う可能性
    const cross = (o, p, r) => (p[0] - o[0]) * (r[1] - o[1]) - (p[1] - o[1]) * (r[0] - o[0]);
    const signs = [0, 1, 2, 3].map(k => Math.sign(cross(pts[k], pts[(k + 1) % 4], pts[(k + 2) % 4])));
    const convex = signs.every(s => s === signs[0]);
    return { pts, resid, maxAbs, convex, used: have.length };
  }

  // 角の番号の組（'0-1' など）→ 実際のマーカー ID の組（'7-3' など）
  const idPair = (p, ids) => p.split('-').map(k => ids[+k]).join('-');

  // metric_calibration.py 用の引数（メートル）。ids は角 0〜3 に置いたマーカーの ID
  function args(dCenter, sideCm, ids = [0, 1, 2, 3]) {
    const parts = PAIRS.filter(p => dCenter[p] > 0).map(p => `${idPair(p, ids)}=${(dCenter[p] / 100).toFixed(3)}`);
    return `--side ${(sideCm / 100).toFixed(3)} --ids ${ids.join(' ')} --dist ${parts.join(' ')}`;
  }

  // 実測メモ → 校正ファイル（metric_calibration.py --measure で読む JSON）
  // rec: {title, date, note, mode, side_cm, raw_cm（角の番号の組がキー）, ids?, check?}
  // ファイルでは距離のキーを実際の ID の組にする（metric_calibration.py の --dist と同じ）
  function measureFile(rec) {
    const ids = rec.ids || [0, 1, 2, 3];
    const center = {};
    for (const p of PAIRS) { const c = toCenter(p, rec.raw_cm?.[p], rec.mode, rec.side_cm); if (c > 0) center[p] = c; }
    const lay = layout(center);
    return {
      type: 'marker_measurement', version: 1, made_by: 'tools/marker_check',
      title: rec.title || '', date: rec.date || '', note: rec.note || '',
      dictionary: 'DICT_4X4_50', ids,
      side_m: +(rec.side_cm / 100).toFixed(4),
      dist_m: Object.fromEntries(PAIRS.filter(p => p in center).map(p => [idPair(p, ids), +(center[p] / 100).toFixed(4)])),
      measured: { mode: rec.mode, side_cm: rec.side_cm,
        raw_cm: Object.fromEntries(PAIRS.filter(p => rec.raw_cm?.[p] > 0).map(p => [idPair(p, ids), rec.raw_cm[p]])) },
      max_resid_cm: lay.error || lay.used < 6 ? null : +lay.maxAbs.toFixed(2),
      ...(rec.check ? { check: rec.check } : {}),
    };
  }
  // 校正ファイル → rec（measureFile の逆）。ID の組は向きが逆でもよい
  function fromFile(d) {
    if (d?.type !== 'marker_measurement') throw new Error('実測メモの校正ファイルではありません');
    const ids = Array.isArray(d.ids) && d.ids.length === 4 ? d.ids.map(Number) : [0, 1, 2, 3];
    const slot = (key) => {
      const [a, b] = key.split('-').map(Number), i = ids.indexOf(a), j = ids.indexOf(b);
      if (i < 0 || j < 0) return null;
      return PAIRS.find(p => p === `${i}-${j}` || p === `${j}-${i}`) || null;
    };
    const ms = d.measured || {}, useRaw = ms.raw_cm && Object.keys(ms.raw_cm).length;
    const src = useRaw ? ms.raw_cm : Object.fromEntries(Object.entries(d.dist_m || {}).map(([k, v]) => [k, +(v * 100).toFixed(2)]));
    const raw_cm = {};
    for (const [k, v] of Object.entries(src)) { const p = slot(k); if (p) raw_cm[p] = v; }
    return { title: d.title || '', date: d.date || '', note: d.note || '', ids,
      mode: useRaw ? (ms.mode || 'center') : 'center', side_cm: ms.side_cm ?? +(d.side_m * 100).toFixed(2), raw_cm };
  }

  function measureName(rec) {
    const t = (rec.title || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
    return `measure_${(rec.date || '').replace(/-/g, '')}${t ? '_' + t : ''}.json`;
  }

  const api = { PAIRS, DIAG, toCenter, layout, args, idPair, measureFile, fromFile, measureName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Layout = api;
})(typeof self !== 'undefined' ? self : this);

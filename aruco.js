// ArUco DICT_4X4_50 の簡易検出器（依存なし）。ブラウザでも Node でも動く。
// 手順: 適応的二値化 → 黒い連結成分 → 四角形の角 → 6x6 マスを読み取り → 辞書と照合。
// 撮影現場での「読めるかどうか」の確認用。正式な校正は OpenCV（metric_calibration.py）で行う。
(function (root) {
  'use strict';

  // OpenCV DICT_4X4_50 の内側 4x4 ビット（白 = 1、行優先）
  const CODES = [46386, 3994, 13101, 39238, 21662, 31181, 40494, 50418, 65242, 53078, 63889, 4519, 3767, 10767, 9393, 9790, 18021, 26112, 27742, 30383, 34443, 45099, 52437, 56706, 65095, 38001, 44260, 42324, 8483, 13423, 17429, 22450, 40655, 61643, 2222, 2345, 6261, 1279, 3574, 7258, 5912, 10792, 12940, 14514, 9448, 12011, 11583, 19300, 20526, 20499];

  function popcount(x) { let n = 0; while (x) { n += x & 1; x >>>= 1; } return n; }

  // 4x4 ビットを 90° 回転（時計回り）
  function rot90(code) {
    let out = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const bit = (code >> (15 - (r * 4 + c))) & 1;     // (r,c)
      const nr = c, nc = 3 - r;                          // 時計回り
      out |= bit << (15 - (nr * 4 + nc));
    }
    return out;
  }

  function matchCode(code) {
    let best = null;
    let c = code;
    for (let rot = 0; rot < 4; rot++) {
      for (let id = 0; id < CODES.length; id++) {
        const d = popcount(c ^ CODES[id]);
        if (d <= 1 && (!best || d < best.dist)) best = { id, rot, dist: d };
      }
      c = rot90(c);
    }
    return best;
  }

  // 単位正方形の 4 点 → 画像の 4 点 の射影変換
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    // ガウスの消去法
    for (let i = 0; i < 8; i++) {
      let p = i;
      for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = 0; r < 8; r++) if (r !== i) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < 8; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const h = b.map((v, i) => v / A[i][i]);
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }

  function apply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  function sampleGray(g, W, Hh, x, y) {
    if (x < 0 || y < 0 || x > W - 2 || y > Hh - 2) return -1;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
    return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + W] * (1 - fx) + g[i + W + 1] * fx) * fy;
  }

  // マーカー座標 (u,v)（0..6）のまわり 3x3 点の平均
  function cellMean(g, W, Hh, H, u, v) {
    let s = 0, n = 0;
    for (const du of [-0.25, 0, 0.25]) for (const dv of [-0.25, 0, 0.25]) {
      const [x, y] = apply(H, u + du, v + dv);
      const val = sampleGray(g, W, Hh, x, y);
      if (val < 0) return -1;
      s += val; n++;
    }
    return s / n;
  }

  // 四角形の候補を読み取る。corners は時計回り（画像 y 下向き）
  function decode(g, W, Hh, corners) {
    const H = homography([[0, 0], [6, 0], [6, 6], [0, 6]], corners);
    if (!H) return null;
    const cells = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
      const m = cellMean(g, W, Hh, H, c + 0.5, r + 0.5);
      if (m < 0) return null;
      cells.push(m);
    }
    // 外側（紙の白い余白）
    let ws = 0, wn = 0;
    for (let k = 0; k < 6; k++) {
      for (const [u, v] of [[k + 0.5, -0.4], [k + 0.5, 6.4], [-0.4, k + 0.5], [6.4, k + 0.5]]) {
        const [x, y] = apply(H, u, v);
        const val = sampleGray(g, W, Hh, x, y);
        if (val >= 0) { ws += val; wn++; }
      }
    }
    if (wn < 12) return null;
    const white = ws / wn;
    let bs = 0;
    const border = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++)
      if (r === 0 || r === 5 || c === 0 || c === 5) { border.push(cells[r * 6 + c]); bs += cells[r * 6 + c]; }
    const black = bs / border.length;
    if (white - black < 25) return null;
    const th = (white + black) / 2;
    if (border.filter(v => v > th).length > 1) return null;
    let code = 0;
    for (let r = 1; r <= 4; r++) for (let c = 1; c <= 4; c++)
      code = (code << 1) | (cells[r * 6 + c] > th ? 1 : 0);
    const m = matchCode(code);
    if (!m) return null;
    // rot 回だけ時計回りに回すと辞書と一致 → 左上の角は corners[(4 - rot) % 4] … 表示用に並べ直す
    const ordered = [0, 1, 2, 3].map(k => corners[(k + 4 - m.rot) % 4]);
    return { id: m.id, dist: m.dist, corners: ordered, contrast: white - black };
  }

  // 連結成分の画素から四角形の 4 隅を推定（回転に強い最遠点法）
  function quadFromPixels(px, n) {
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += px[2 * i]; cy += px[2 * i + 1]; }
    cx /= n; cy /= n;
    const far = (fx, fy) => {
      let best = -1, bi = 0;
      for (let i = 0; i < n; i++) {
        const d = (px[2 * i] - fx) ** 2 + (px[2 * i + 1] - fy) ** 2;
        if (d > best) { best = d; bi = i; }
      }
      return bi;
    };
    const a = far(cx, cy);
    const ax = px[2 * a], ay = px[2 * a + 1];
    const b = far(ax, ay);
    const bx = px[2 * b], by = px[2 * b + 1];
    let pmax = 0, pi = -1, nmax = 0, ni = -1;
    for (let i = 0; i < n; i++) {
      const s = (bx - ax) * (px[2 * i + 1] - ay) - (by - ay) * (px[2 * i] - ax);
      if (s > pmax) { pmax = s; pi = i; }
      if (s < nmax) { nmax = s; ni = i; }
    }
    if (pi < 0 || ni < 0) return null;
    const pts = [[ax, ay], [px[2 * pi], px[2 * pi + 1]], [bx, by], [px[2 * ni], px[2 * ni + 1]]];
    // 中心まわりの角度で時計回り（y 下向きで atan2 昇順）に並べる
    const mx = pts.reduce((s, p) => s + p[0], 0) / 4, my = pts.reduce((s, p) => s + p[1], 0) / 4;
    pts.sort((p, q) => Math.atan2(p[1] - my, p[0] - mx) - Math.atan2(q[1] - my, q[0] - mx));
    // 画素中心 → 外側の縁へ 0.5px 広げる
    return pts.map(([x, y]) => {
      const dx = x - mx, dy = y - my, l = Math.hypot(dx, dy) || 1;
      return [x + 0.5 + 0.7 * dx / l, y + 0.5 + 0.7 * dy / l];
    });
  }

  function quadArea(q) {
    let s = 0;
    for (let i = 0; i < 4; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % 4]; s += x1 * y2 - x2 * y1; }
    return Math.abs(s) / 2;
  }

  // gray: Uint8Array（W*H）。戻り値: [{id, corners:[[x,y]x4], side, contrast}]
  function detect(gray, W, Hh, opts) {
    opts = opts || {};
    const windows = opts.windows || [7, 15, 31, 61];
    const C = opts.C ?? 7;
    const minSide = opts.minSide ?? 10;
    const maxSide = Math.min(W, Hh) * 0.7;

    // 積分画像（Uint32: 4K でも 255*8.3M < 2^32）
    const IW = W + 1;
    const integ = new Uint32Array(IW * (Hh + 1));
    for (let y = 0; y < Hh; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += gray[y * W + x];
        integ[(y + 1) * IW + x + 1] = integ[y * IW + x + 1] + row;
      }
    }
    const bin = new Uint8Array(W * Hh);
    const label = new Int32Array(W * Hh);
    const stack = new Int32Array(W * Hh);
    let pxBuf = new Int32Array(2 * 65536);
    const found = new Map();

    for (const win of windows) {
      const r = win >> 1;
      for (let y = 0; y < Hh; y++) {
        const y0 = Math.max(0, y - r), y1 = Math.min(Hh, y + r + 1);
        for (let x = 0; x < W; x++) {
          const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
          const s = integ[y1 * IW + x1] - integ[y0 * IW + x1] - integ[y1 * IW + x0] + integ[y0 * IW + x0];
          const mean = s / ((x1 - x0) * (y1 - y0));
          bin[y * W + x] = gray[y * W + x] < mean - C ? 1 : 0;
        }
      }
      label.fill(0);
      let next = 1;
      for (let start = 0; start < W * Hh; start++) {
        if (!bin[start] || label[start]) continue;
        const lab = next++;
        let sp = 0, n = 0;
        let minx = W, maxx = 0, miny = Hh, maxy = 0;
        stack[sp++] = start; label[start] = lab;
        while (sp) {
          const p = stack[--sp];
          const x = p % W, y = (p / W) | 0;
          if (x < minx) minx = x; if (x > maxx) maxx = x;
          if (y < miny) miny = y; if (y > maxy) maxy = y;
          if (2 * n + 1 >= pxBuf.length) { const nb = new Int32Array(pxBuf.length * 2); nb.set(pxBuf); pxBuf = nb; }
          pxBuf[2 * n] = x; pxBuf[2 * n + 1] = y; n++;
          if (x > 0 && bin[p - 1] && !label[p - 1]) { label[p - 1] = lab; stack[sp++] = p - 1; }
          if (x < W - 1 && bin[p + 1] && !label[p + 1]) { label[p + 1] = lab; stack[sp++] = p + 1; }
          if (y > 0 && bin[p - W] && !label[p - W]) { label[p - W] = lab; stack[sp++] = p - W; }
          if (y < Hh - 1 && bin[p + W] && !label[p + W]) { label[p + W] = lab; stack[sp++] = p + W; }
        }
        const bw = maxx - minx + 1, bh = maxy - miny + 1;
        if (bw < minSide || bh < minSide || bw > maxSide || bh > maxSide) continue;
        if (bw > 4 * bh || bh > 4 * bw || n < 30) continue;
        const q = quadFromPixels(pxBuf, n);
        if (!q) continue;
        const area = quadArea(q);
        if (area < 0.4 * bw * bh || n > 1.15 * area) continue;
        const sides = q.map((p, i) => Math.hypot(q[(i + 1) % 4][0] - p[0], q[(i + 1) % 4][1] - p[1]));
        if (Math.min(...sides) < minSide * 0.8 || Math.max(...sides) > 3 * Math.min(...sides)) continue;
        const res = decode(gray, W, Hh, q);
        if (!res) continue;
        res.side = sides.reduce((s, v) => s + v, 0) / 4;
        const prev = found.get(res.id);
        if (!prev || res.dist < prev.dist || (res.dist === prev.dist && res.contrast > prev.contrast)) found.set(res.id, res);
      }
    }
    return [...found.values()].sort((a, b) => a.id - b.id);
  }

  // RGBA → グレー（ImageData.data 用）
  function toGray(rgba, n) {
    const g = new Uint8Array(n);
    for (let i = 0; i < n; i++) g[i] = (rgba[4 * i] * 77 + rgba[4 * i + 1] * 150 + rgba[4 * i + 2] * 29) >> 8;
    return g;
  }

  const api = { detect, toGray, CODES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Aruco = api;
})(typeof self !== 'undefined' ? self : this);

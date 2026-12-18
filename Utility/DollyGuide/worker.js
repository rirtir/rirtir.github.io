// ドリーズーム撮影ガイド：特徴点（ORB 風：FAST + 回転 BRIEF）と RANSAC 相似変換
'use strict';

// ---------- BRIEF のパターン（固定の乱数で生成） ----------
const NB = 32, NP = 256, PR = 12, ORAD = 15, BORDER = 20;
let seed = 0x2545F491;
function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }
function gs() { const u = rnd() || 1e-9, v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const pat = [];
while (pat.length < NP) {
  const p = [];
  for (let j = 0; j < 4; j++) { let v; do { v = Math.round(gs() * PR / 2); } while (Math.abs(v) > PR); p.push(v); }
  if (p[0] === p[2] && p[1] === p[3]) continue;
  pat.push(p);
}
const rotPat = [];
for (let b = 0; b < NB; b++) {
  const a = b * 2 * Math.PI / NB, c = Math.cos(a), s = Math.sin(a), arr = new Int8Array(NP * 4);
  for (let i = 0; i < NP; i++) {
    const [x1, y1, x2, y2] = pat[i];
    arr[i * 4] = Math.round(c * x1 - s * y1); arr[i * 4 + 1] = Math.round(s * x1 + c * y1);
    arr[i * 4 + 2] = Math.round(c * x2 - s * y2); arr[i * 4 + 3] = Math.round(s * x2 + c * y2);
  }
  rotPat.push(arr);
}
const umax = [];
for (let dy = -ORAD; dy <= ORAD; dy++) umax.push(Math.floor(Math.sqrt(ORAD * ORAD - dy * dy)));

// ---------- 画像処理 ----------
function downsample(src, w, h, f) {
  const nw = Math.max(1, Math.round(w / f)), nh = Math.max(1, Math.round(h / f)), dst = new Uint8Array(nw * nh);
  const sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const fy = (y + .5) * sy - .5, y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(h - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = (x + .5) * sx - .5, x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(w - 1, x0 + 1), wx = fx - x0;
      const a = src[y0 * w + x0], b = src[y0 * w + x1], c = src[y1 * w + x0], d = src[y1 * w + x1];
      dst[y * nw + x] = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
    }
  }
  return { img: dst, w: nw, h: nh };
}
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Uint8Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0; const o = y * w;
    for (let k = -r; k <= r; k++) s += src[o + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}

function fastDetect(img, w, h, t) {
  const off = [-3 * w, -3 * w + 1, -2 * w + 2, -w + 3, 3, w + 3, 2 * w + 2, 3 * w + 1, 3 * w, 3 * w - 1, 2 * w - 2, w - 3, -3, -w - 3, -2 * w - 2, -3 * w - 1];
  const score = new Float32Array(w * h), cand = [];
  const cls = new Int8Array(16);
  for (let y = BORDER; y < h - BORDER; y++) {
    for (let x = BORDER; x < w - BORDER; x++) {
      const i = y * w + x, c = img[i], hi = c + t, lo = c - t;
      const p0 = img[i + off[0]], p8 = img[i + off[8]];
      if (!(p0 > hi || p0 < lo || p8 > hi || p8 < lo)) continue;
      const p4 = img[i + off[4]], p12 = img[i + off[12]];
      if (!(p4 > hi || p4 < lo || p12 > hi || p12 < lo)) continue;
      let sb = 0, sd = 0;
      for (let k = 0; k < 16; k++) {
        const p = img[i + off[k]];
        if (p > hi) { cls[k] = 1; sb += p - hi; } else if (p < lo) { cls[k] = -1; sd += lo - p; } else cls[k] = 0;
      }
      let run = 0, best = 0, prev = 0;
      for (let k = 0; k < 25; k++) {
        const v = cls[k & 15];
        if (v !== 0 && v === prev) run++; else run = v !== 0 ? 1 : 0;
        prev = v;
        if (run > best) best = run;
      }
      if (best < 9) continue;
      score[i] = Math.max(sb, sd);
      cand.push(i);
    }
  }
  const out = [];
  for (const i of cand) {
    const s = score[i];
    if (s < score[i - 1] || s < score[i + 1] || s < score[i - w] || s <= score[i + w] || s < score[i - w - 1] || s < score[i - w + 1] || s <= score[i + w - 1] || s <= score[i + w + 1]) continue;
    out.push({ i, s });
  }
  return out;
}

// opts: { n, include: [x0,y0,x1,y1] | null, exclude: [[x0,y0,x1,y1],...] }  座標は level0
function extract(gray, w, h, opts = {}) {
  const N = opts.n || 700, L = opts.levels || 5, F = 1.25;
  const inc = opts.include, exc = opts.exclude || [];
  const ok = (x, y) => {
    if (inc && (x < inc[0] || y < inc[1] || x > inc[2] || y > inc[3])) return false;
    for (const e of exc) if (x >= e[0] && y >= e[1] && x <= e[2] && y <= e[3]) return false;
    return true;
  };
  const f2 = 1 / (F * F); let wsum = 0; for (let l = 0; l < L; l++) wsum += f2 ** l;
  const xs = [], ys = [], lv = [], ds = [];
  let img = gray, lw = w, lh = h, scale = 1;
  for (let l = 0; l < L; l++) {
    if (l > 0) { const d = downsample(gray, w, h, scale); img = d.img; lw = d.w; lh = d.h; }
    if (lw < 2 * BORDER + 8 || lh < 2 * BORDER + 8) break;
    const budget = Math.max(10, Math.round(N * (f2 ** l) / wsum));
    // 範囲（include / exclude）で絞ってから数える。画面全体で数えると、範囲の中の弱い角（暗い被写体）が拾われない
    const inRange = k => ok((k.i % lw) * scale, Math.floor(k.i / lw) * scale);
    let kps = fastDetect(img, lw, lh, 18).filter(inRange);
    if (kps.length < budget * 1.5) kps = fastDetect(img, lw, lh, 9).filter(inRange);
    // 格子で散らす（1マスの上限は範囲の広さで決める）
    const CS = 24, gw = Math.ceil(lw / CS);
    const areaCells = inc ? Math.max(1, Math.ceil((Math.min(inc[2], w) - Math.max(inc[0], 0)) / scale / CS) * Math.ceil((Math.min(inc[3], h) - Math.max(inc[1], 0)) / scale / CS)) : gw * Math.ceil(lh / CS);
    const cells = new Map(), cap = Math.max(2, Math.ceil(budget / areaCells * 3));
    kps.sort((a, b) => b.s - a.s);
    const picked = [];
    for (const k of kps) {
      const cx = Math.floor((k.i % lw) / CS), cy = Math.floor(k.i / lw / CS), key = cy * gw + cx;
      const c = cells.get(key) || 0; if (c >= cap) continue;
      cells.set(key, c + 1); picked.push(k);
      if (picked.length >= budget) break;
    }
    const bl = boxBlur(boxBlur(img, lw, lh, 1), lw, lh, 1);
    for (const k of picked) {
      const x = k.i % lw, y = Math.floor(k.i / lw);
      // 向き（強度の重心）
      let m01 = 0, m10 = 0;
      for (let dy = -ORAD; dy <= ORAD; dy++) {
        const u = umax[dy + ORAD], o = (y + dy) * lw + x;
        for (let dx = -u; dx <= u; dx++) { const v = img[o + dx]; m10 += dx * v; m01 += dy * v; }
      }
      let ang = Math.atan2(m01, m10); if (ang < 0) ang += 2 * Math.PI;
      const rp = rotPat[Math.round(ang / (2 * Math.PI) * NB) % NB];
      const base = y * lw + x;
      for (let wd = 0; wd < 8; wd++) {
        let word = 0;
        for (let bit = 0; bit < 32; bit++) {
          const q = (wd * 32 + bit) * 4;
          if (bl[base + rp[q + 1] * lw + rp[q]] < bl[base + rp[q + 3] * lw + rp[q + 2]]) word |= 1 << bit;
        }
        ds.push(word);
      }
      xs.push(x * scale); ys.push(y * scale); lv.push(l);
    }
    scale *= F;
  }
  return { n: xs.length, x: Float32Array.from(xs), y: Float32Array.from(ys), lvl: Uint8Array.from(lv), d: Uint32Array.from(ds) };
}

function pc(v) { v = v - ((v >>> 1) & 0x55555555); v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0F0F0F0F, 0x01010101) >>> 24; }
// A の各点に B の最良点（比率テスト）
function match(A, B, ratio = 0.8, maxD = 70) {
  const res = [];
  if (!A.n || !B.n) return res;
  const da = A.d, db = B.d;
  for (let i = 0; i < A.n; i++) {
    const ia = i * 8; let b1 = 999, b2 = 999, bj = -1;
    for (let j = 0; j < B.n; j++) {
      const jb = j * 8;
      let d = pc(da[ia] ^ db[jb]) + pc(da[ia + 1] ^ db[jb + 1]) + pc(da[ia + 2] ^ db[jb + 2]) + pc(da[ia + 3] ^ db[jb + 3]);
      if (d >= b2) continue;
      d += pc(da[ia + 4] ^ db[jb + 4]) + pc(da[ia + 5] ^ db[jb + 5]) + pc(da[ia + 6] ^ db[jb + 6]) + pc(da[ia + 7] ^ db[jb + 7]);
      if (d < b1) { b2 = b1; b1 = d; bj = j; } else if (d < b2) b2 = d;
    }
    if (bj >= 0 && b1 <= maxD && b1 < ratio * b2) res.push([i, bj]);
  }
  return res;
}

// 相似変換 q = [a -b; b a] p + t を RANSAC で
function ransacSim(P, Q, thr = 4, iters = 400) {
  const n = P.length;
  if (n < 4) return { ok: false, nMatch: n, inliers: 0 };
  let rs = 987654321;
  const rr = () => { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return (rs >>> 0) % n; };
  let bestCnt = 0, bestM = null;
  const thr2 = thr * thr;
  for (let it = 0; it < iters; it++) {
    const i = rr(); let j = rr(); if (j === i) j = (j + 1) % n;
    const dpx = P[j][0] - P[i][0], dpy = P[j][1] - P[i][1], dqx = Q[j][0] - Q[i][0], dqy = Q[j][1] - Q[i][1];
    const den = dpx * dpx + dpy * dpy; if (den < 64) continue;
    const a = (dqx * dpx + dqy * dpy) / den, b = (dqy * dpx - dqx * dpy) / den;
    const s = Math.hypot(a, b); if (s < 0.2 || s > 5) continue;
    const tx = Q[i][0] - (a * P[i][0] - b * P[i][1]), ty = Q[i][1] - (b * P[i][0] + a * P[i][1]);
    let cnt = 0;
    for (let k = 0; k < n; k++) {
      const ex = a * P[k][0] - b * P[k][1] + tx - Q[k][0], ey = b * P[k][0] + a * P[k][1] + ty - Q[k][1];
      if (ex * ex + ey * ey < thr2) cnt++;
    }
    if (cnt > bestCnt) { bestCnt = cnt; bestM = [a, b, tx, ty]; }
  }
  if (!bestM || bestCnt < 4) return { ok: false, nMatch: n, inliers: bestCnt };
  // 内点で最小二乗を2回
  let M = bestM, inl = [];
  for (let rep = 0; rep < 2; rep++) {
    inl = [];
    for (let k = 0; k < n; k++) {
      const ex = M[0] * P[k][0] - M[1] * P[k][1] + M[2] - Q[k][0], ey = M[1] * P[k][0] + M[0] * P[k][1] + M[3] - Q[k][1];
      if (ex * ex + ey * ey < thr2) inl.push(k);
    }
    if (inl.length < 4) break;
    let px = 0, py = 0, qx = 0, qy = 0;
    for (const k of inl) { px += P[k][0]; py += P[k][1]; qx += Q[k][0]; qy += Q[k][1]; }
    const m = inl.length; px /= m; py /= m; qx /= m; qy /= m;
    let S = 0, A = 0, B = 0;
    for (const k of inl) {
      const ux = P[k][0] - px, uy = P[k][1] - py, vx = Q[k][0] - qx, vy = Q[k][1] - qy;
      S += ux * ux + uy * uy; A += ux * vx + uy * vy; B += ux * vy - uy * vx;
    }
    if (S < 1e-6) break;
    const a = A / S, b = B / S;
    M = [a, b, qx - (a * px - b * py), qy - (b * px + a * py)];
  }
  let se = 0, sx0 = 1e9, sx1 = -1e9, sy0 = 1e9, sy1 = -1e9;
  for (const k of inl) {
    const ex = M[0] * P[k][0] - M[1] * P[k][1] + M[2] - Q[k][0], ey = M[1] * P[k][0] + M[0] * P[k][1] + M[3] - Q[k][1];
    se += ex * ex + ey * ey;
    sx0 = Math.min(sx0, P[k][0]); sx1 = Math.max(sx1, P[k][0]); sy0 = Math.min(sy0, P[k][1]); sy1 = Math.max(sy1, P[k][1]);
  }
  return {
    ok: inl.length >= 8, a: M[0], b: M[1], tx: M[2], ty: M[3],
    s: Math.hypot(M[0], M[1]), theta: Math.atan2(M[1], M[0]) * 180 / Math.PI,
    inliers: inl.length, nMatch: n, rms: inl.length ? Math.sqrt(se / inl.length) : null,
    spread: inl.length ? [sx1 - sx0, sy1 - sy0] : null,
  };
}

function solve(src, dst, thr) {
  const m = match(src, dst);
  const P = m.map(([i]) => [src.x[i], src.y[i]]), Q = m.map(([, j]) => [dst.x[j], dst.y[j]]);
  return ransacSim(P, Q, thr);
}
const applyM = (M, x, y) => [M.a * x - M.b * y + M.tx, M.b * x + M.a * y + M.ty];
function expand(r, f) { const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, hw = (r[2] - r[0]) / 2 * f, hh = (r[3] - r[1]) / 2 * f; return [cx - hw, cy - hh, cx + hw, cy + hh]; }

// ---------- 状態 ----------
let REF = null, REFBOX = null, BG = null, REF0 = null;  // REF0：基準画像そのもの（直接の対応づけ用）

self.onmessage = e => {
  const { id, type } = e.data;
  const t0 = performance.now();
  let out = {};
  try {
    if (type === 'setRef') {
      const { gray, w, h, box, slot } = e.data;
      if (slot === 'ref0') { REF0 = gray ? extract(new Uint8Array(gray), w, h, { n: 1500, include: box }) : null; out = { n: REF0 ? REF0.n : 0 }; }
      else { REFBOX = box; REF = extract(new Uint8Array(gray), w, h, { n: 1500, include: box }); out = { n: REF.n }; }
    } else if (type === 'setBg') {
      const { gray, w, h, valid, exclude } = e.data;
      if (!gray) { BG = null; out = { n: 0 }; }
      else { BG = extract(new Uint8Array(gray), w, h, { n: 800, include: valid, exclude }); out = { n: BG.n }; }
    } else if (type === 'frame') {
      const { gray, w, h } = e.data;
      const g = new Uint8Array(gray);
      const cur = extract(g, w, h, { n: 900 });
      out.nFeat = cur.n;
      // 被写体がありそうな範囲（crop）に特徴点を集めたものでも対応づけ、内点の多いほうを使う。
      // 小さい被写体は画面全体の特徴点の中ではわずかしか取れないため
      const curS = e.data.crop ? extract(g, w, h, { n: 900, include: e.data.crop }) : null;
      const thr = Math.max(3, w / 120);
      const best = T => {
        const a = solve(T, cur, thr); a.via = 'full';
        if (!curS || curS.n < 8) return a;
        const c = solve(T, curS, thr); c.via = 'crop';
        return (c.inliers || 0) >= (a.inliers || 0) ? c : a;
      };
      if (curS) out.nFeatCrop = curS.n;
      let subjBox = REFBOX;
      if (REF) {
        out.subject = best(REF);
        if (out.subject.ok) {
          const c = [[REFBOX[0], REFBOX[1]], [REFBOX[2], REFBOX[1]], [REFBOX[2], REFBOX[3]], [REFBOX[0], REFBOX[3]]].map(p => applyM(out.subject, p[0], p[1]));
          out.subject.corners = c;
          const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
          subjBox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        }
      }
      if (REF0) out.subjectRef = best(REF0);
      if (BG) {
        // 現フレームの被写体付近を除外して遠景だけで対応づける
        const ex = subjBox ? expand(subjBox, 1.2) : null;
        const keep = []; const fx = [], fy = [], fl = [], fd = [];
        for (let i = 0; i < cur.n; i++) {
          if (ex && cur.x[i] >= ex[0] && cur.x[i] <= ex[2] && cur.y[i] >= ex[1] && cur.y[i] <= ex[3]) continue;
          keep.push(i);
        }
        const sub = { n: keep.length, x: new Float32Array(keep.length), y: new Float32Array(keep.length), d: new Uint32Array(keep.length * 8) };
        keep.forEach((i, k) => { sub.x[k] = cur.x[i]; sub.y[k] = cur.y[i]; for (let q = 0; q < 8; q++) sub.d[k * 8 + q] = cur.d[i * 8 + q]; });
        out.bg = solve(BG, sub, Math.max(3, w / 120));
        out.bg.nBgFeat = BG.n;
      }
    } else if (type === 'pair') {
      // src 画像の点 → dst 画像の点 の相似変換
      const { src, sw, sh, dst, dw, dh, srcInclude, dstInclude } = e.data;
      const A = extract(new Uint8Array(src), sw, sh, { n: 1200, include: srcInclude || null });
      const B = extract(new Uint8Array(dst), dw, dh, { n: 1200, include: dstInclude || null });
      out = solve(A, B, Math.max(3, sw / 120));
      out.nA = A.n; out.nB = B.n;
    }
  } catch (err) { out.error = String(err && err.stack || err); }
  out.ms = Math.round(performance.now() - t0);
  self.postMessage({ id, out });
};

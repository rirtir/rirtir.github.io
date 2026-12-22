// ドリーズーム撮影ガイド（段階2）
'use strict';
const VERSION = 'DollyGuide v16';   // 変えたら version.json と index.html の ?v= も合わせる
const SCHEMA = 2;   // ZIP の JSON の形式。v8 で 2 に上げた（README.md を参照）
const JPEG_Q = 0.95;
const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay');
const r2 = (v, d = 3) => (v == null || !isFinite(v)) ? null : Math.round(v * 10 ** d) / 10 ** d;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- レンズ ----------
// r = 1x（背面カメラ）に対する焦点距離の比。iPhone 17 Pro の名目値：超広角 13mm / 広角 24mm / 望遠 100mm
const LENSES = {
  '0.5x': { dev: 'uw', zoom: 1, nominal: 13 / 24 },
  '1x': { dev: 'wide', zoom: 1, nominal: 1 },
  '2x': { dev: 'wide', zoom: 2, nominal: 2 },
  '4x': { dev: 'tele', zoom: 1, nominal: 100 / 24 },
};
const ORDER = ['0.5x', '1x', '2x', '4x'];
const DEV_PATTERNS = {
  uw: [/背面超広角カメラ/, /^Back Ultra Wide Camera$/i],
  wide: [/^背面カメラ$/, /^Back Camera$/i],
  tele: [/背面望遠カメラ/, /^Back Telephoto Camera$/i],
};
// 段階1で iPhone 17 Pro から取れた最短撮影距離（開いたカメラの値で上書き）
const MIN_FOCUS_DEFAULT = { uw: 0.02, wide: 0.2, tele: 1.16 };
// 1x の焦点距離 ÷ 画像の幅（縦持ち）。24mm 相当・4:3 から：対角 43.27mm に対し 24mm → f = 対角px × 0.5547、幅は対角の 0.6
const FWIDE_NORM = 0.924;

const TH = { scale: [0.02, 0.05], pos: [0.015, 0.04], tilt: [1, 3], bg: [0.5, 1.5] };

const st = {
  devMap: {}, devCaps: {}, testMode: false,
  stream: null, track: null, curDev: null, caps: {}, lens: null, hwZoom: 1, softZoom: 1,
  AW: 480, AH: 640,
  phase: 'start', // start | noref | select | guide
  set: null, ref: null, pending: null,
  last: null, lastRes: null, busy: false, bursting: false, switching: false,
  bg: null, // { shotId, k }
  tmpl: null, // 被写体を対応づける相手 { shotId, refToShot }
  calib: loadCalib(),
  enabled: JSON.parse(localStorage.getItem('dollyguide.enabled') || 'null') || ORDER.slice(),
  fps: 0,
};

// お知らせ。撮影画面では映像の下端（正方形の外の帯）に出し、距離の表示・被写体・撮影ボタンに被らせない
function toast(msg, ms = 2500, isErr = false) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'block'; t.classList.toggle('err', isErr);
  const inPanel = [...document.querySelectorAll('.panel, #viewer')].some(e => !e.hidden);
  if (inPanel) { t.style.top = 'calc(env(safe-area-inset-top) + 60px)'; t.style.bottom = 'auto'; }
  else { t.style.top = 'auto'; t.style.bottom = Math.max(0, innerHeight - $('stage').getBoundingClientRect().bottom + 4) + 'px'; }
  clearTimeout(toast.h); if (!isErr) toast.h = setTimeout(() => t.style.display = 'none', ms);
}
// 失敗のお知らせは、触れるまで消さない（あとから「準備」でも見られる）
function toastErr(what, detail) { toast(`${what}\n${detail ? detail + '\n' : ''}（触れると消えます）`, 0, true); }
$('toast').onclick = () => { $('toast').style.display = 'none'; };
function busy(msg) { const b = $('busy'); if (msg) { b.textContent = msg; b.style.display = 'block'; } else b.style.display = 'none'; }
function stamp(d = new Date()) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }
const errors = [];
function logErr(where, e) { const m = `${where}: ${e && e.name ? e.name + ' ' : ''}${e && e.message ? e.message : e}`; errors.push({ t: new Date().toISOString(), m }); console.warn(m); renderErrLog(); return m; }
function renderErrLog() { $('errLog').textContent = errors.length ? errors.slice(-30).reverse().map(e => `${new Date(e.t).toLocaleTimeString()}  ${e.m}`).join('\n') : 'なし'; }
window.addEventListener('error', e => logErr('window', e.error || e.message));

// ---------- キャリブレーション値 ----------
function loadCalib() {
  try { const c = JSON.parse(localStorage.getItem('dollyguide.calib')); if (c && c.r) return c; } catch (e) {}
  return null;
}
function rOf(lens) { return (st.calib && st.calib.r[lens]) || LENSES[lens].nominal; }
function oOf(lens) { return (st.calib && st.calib.o && st.calib.o[lens]) || [0, 0]; }
function minFocusOf(lens) {
  const d = LENSES[lens].dev, c = st.devCaps[d];
  const v = c && c.focusDistance && c.focusDistance.min;
  return v > 0 && v < 5 ? v : MIN_FOCUS_DEFAULT[d];
}

// ---------- センサー ----------
const sens = { m: null, o: null };
window.addEventListener('devicemotion', e => {
  const g = e.accelerationIncludingGravity || {}, r = e.rotationRate || {}, a = e.acceleration || {};
  sens.m = { gx: g.x, gy: g.y, gz: g.z, ax: a.x, ay: a.y, az: a.z, ra: r.alpha, rb: r.beta, rg: r.gamma, interval: e.interval };
});
window.addEventListener('deviceorientation', e => {
  sens.o = { alpha: e.alpha, beta: e.beta, gamma: e.gamma, compass: e.webkitCompassHeading ?? null };
});
function gyroMag() { const m = sens.m; return m && m.ra != null ? Math.hypot(m.ra, m.rb, m.rg) : null; }
// カメラの向き（deviceorientation の α・β・γ から回転行列を作って求める。縦持ちで β≈90° のときに
// α と γ が不安定になる（ジンバルロック）のを避けるため、角度を直接引き算しない）
// yaw：右を向くと正、pitch：上を向くと正、roll：画面を見て時計回りに傾けると正
function camPose() {
  const o = sens.o; if (!o || o.alpha == null || o.beta == null) return null;
  const d = Math.PI / 180, ca = Math.cos(o.alpha * d), sa = Math.sin(o.alpha * d), cb = Math.cos(o.beta * d), sb = Math.sin(o.beta * d), cg = Math.cos(o.gamma * d), sg = Math.sin(o.gamma * d);
  // R = Rz(α)·Rx(β)·Ry(γ)（端末座標 → 地球座標）。背面カメラは端末の -z 方向
  const v = [-(ca * sg + sa * sb * cg), -(sa * sg - ca * sb * cg), -cb * cg];
  const right = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const up = [-sa * cb, ca * cb, sb];
  return { yaw: Math.atan2(v[0], v[1]) / d, pitch: Math.asin(Math.max(-1, Math.min(1, v[2]))) / d, roll: Math.atan2(-right[2], up[2]) / d };
}
// 重力（加速度センサー）からのロール・ピッチ（記録用）。iOS の accelerationIncludingGravity は重力の向き（下向き）
function rollPitch() {
  const m = sens.m; if (!m || m.gx == null) return null;
  return { roll: Math.atan2(m.gx, -m.gy) * 180 / Math.PI, pitch: Math.atan2(m.gz, Math.hypot(m.gx, m.gy)) * 180 / Math.PI };
}
const SESSION = Math.random().toString(36).slice(2, 10); // ヨーの基準はページを開き直すと変わる
function sensorSnapshot() {
  const rp = rollPitch(), pose = camPose();
  return {
    session: SESSION,
    pose: pose && { yaw: r2(pose.yaw, 3), pitch: r2(pose.pitch, 3), roll: r2(pose.roll, 3) },
    roll: rp && r2(rp.roll, 2), pitch: rp && r2(rp.pitch, 2), gyroMag: r2(gyroMag(), 2),
    motion: sens.m && Object.fromEntries(Object.entries(sens.m).map(([k, v]) => [k, r2(v, 4)])),
    orientation: sens.o && Object.fromEntries(Object.entries(sens.o).map(([k, v]) => [k, r2(v, 3)])),
  };
}
// 基準に対する向きの差（今の値 − 基準）
function poseDiff() {
  const p = camPose(), b = st.ref && st.ref.sensors && st.ref.sensors.pose;
  if (!p) return null;
  if (!b) return { yaw: null, pitch: p.pitch, roll: p.roll, absolute: true };
  // 左右（yaw）は重力で決まらず、ジャイロの積算なので時間とともにずれる。上下・傾きは重力で決まるのでずれない。
  // 別の組の基準写真を借りたとき（撮ってから時間が経っている）は、合わせ直すまで左右を出さない
  const a = st.set && st.set.yawAnchor;
  let yaw = null, yawSource = 'none';
  if (a && a.session === SESSION) { yaw = wrap180(p.yaw - b.yaw - a.offset); yawSource = 'anchor'; }
  else if (st.ref.sensors.session === SESSION && !refReused()) { yaw = wrap180(p.yaw - b.yaw); yawSource = 'sensor'; }
  return { yaw, yawSource, pitch: p.pitch - b.pitch, roll: wrap180(p.roll - b.roll) };
}
const refReused = () => !!(st.set && st.set.scene && st.set.scene.refSourceSetId);
// 基準の位置・向きに戻って（全体の重ね表示が基準と合った状態で）押すと、今の左右の向きを基準と同じとみなす
async function anchorYaw() {
  const p = camPose(), b = st.ref && st.ref.sensors && st.ref.sensors.pose;
  if (!st.set || !p || !b) { toast('センサーか基準が無いので合わせられません'); return; }
  if (!confirm('基準を撮った位置に立ち、重ねを「全体」にして、遠くの景色が基準とぴったり重なる向きで押してください。\nいまの左右の向きを基準と同じとみなします。')) return;
  st.set.yawAnchor = { offset: r2(wrap180(p.yaw - b.yaw), 3), session: SESSION, at: new Date().toISOString(), method: 'manual' };
  delete smo.yaw;
  try {
    const rec = await idb('sets', 'readonly', x => x.get(st.set.id));
    if (rec) { rec.yawAnchor = st.set.yawAnchor; await idbPut('sets', rec); }
  } catch (e) { logErr('anchorYaw', e); }
  toast(`左右の向きを合わせ直しました（ずれ ${st.set.yawAnchor.offset.toFixed(1)}° を補正）`, 3000);
}
// 表示用のならし（指数移動平均）
const smo = {};
function smooth(key, v, tau = 0.5) {
  const now = performance.now(), o = smo[key];
  if (v == null || !isFinite(v)) { delete smo[key]; return null; }
  if (!o || now - o.t > 1500) { smo[key] = { v, t: now }; return v; }
  o.v += (v - o.v) * (1 - Math.exp(-(now - o.t) / 1000 / tau)); o.t = now; return o.v;
}
const smoothed = key => smo[key] ? smo[key].v : null;
function resetSmooth() { for (const k in smo) delete smo[k]; }
const wrap180 = a => ((a + 540) % 360) - 180;

// ---------- Worker ----------
const worker = new Worker('./worker.js?v=4');
let wid = 0; const wcb = new Map();
worker.onmessage = e => { const f = wcb.get(e.data.id); if (f) { wcb.delete(e.data.id); f(e.data.out); } };
worker.onerror = e => logErr('worker', e.message);
function work(type, data, transfer = []) {
  return new Promise(res => { const id = ++wid; wcb.set(id, res); worker.postMessage({ id, type, ...data }, transfer); });
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const q = indexedDB.open('dollyguide', 1);
    q.onupgradeneeded = () => {
      const d = q.result;
      d.createObjectStore('sets', { keyPath: 'id' });
      d.createObjectStore('shots', { keyPath: 'id' }).createIndex('setId', 'setId');
    };
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
  return dbp;
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode), s = tx.objectStore(store);
    const r = fn(s);
    tx.oncomplete = () => res(r && r.result !== undefined ? r.result : r);
    tx.onerror = () => rej(tx.error);
  });
}
const idbPut = (store, v) => idb(store, 'readwrite', s => s.put(v)).catch(e => logErr('idb put', e));
const idbDel = (store, k) => idb(store, 'readwrite', s => s.delete(k));
const idbAll = store => idb(store, 'readonly', s => s.getAll());
const idbShotsOf = setId => idb('shots', 'readonly', s => s.index('setId').getAll(setId));

// ---------- カメラ ----------
function findDevices(list) {
  const vids = list.filter(d => d.kind === 'videoinput');
  for (const [k, pats] of Object.entries(DEV_PATTERNS)) {
    const d = vids.find(v => pats.some(p => p.test(v.label.trim())));
    if (d) st.devMap[k] = { deviceId: d.deviceId, label: d.label };
  }
  if (!st.devMap.wide) {
    const d = vids.find(v => !/前面|Front|デュアル|Dual|トリプル|Triple/i.test(v.label)) || vids[0];
    if (d) { st.devMap.wide = { deviceId: d.deviceId, label: d.label }; st.testMode = true; }
  }
  for (const k of ['uw', 'tele']) if (!st.devMap[k] && st.devMap.wide) { st.devMap[k] = { ...st.devMap.wide, substitute: true }; st.testMode = true; }
  $('camOut').textContent = 'カメラの割り当て\n' + Object.entries(st.devMap).map(([k, v]) => `${k}: ${v.label}${v.substitute ? '（代用）' : ''}`).join('\n') +
    '\n\n全カメラ\n' + vids.map(v => v.label).join('\n') + (st.testMode ? '\n\n※ 実機のレンズ名が見つからないため代用しています（テスト用）' : '');
}
function stopStream() { if (st.stream) st.stream.getTracks().forEach(t => t.stop()); st.stream = null; st.track = null; st.curDev = null; video.srcObject = null; }
function waitVideo(minPixels = 1) {
  return new Promise(res => {
    const t0 = performance.now();
    const chk = () => {
      if (video.videoWidth * video.videoHeight >= minPixels) return res(true);
      if (performance.now() - t0 > 3000) return res(false);
      setTimeout(chk, 50);
    };
    chk();
  });
}
async function openLens(key) {
  const L = LENSES[key], dev = st.devMap[L.dev];
  if (!dev) throw new Error('カメラが見つかりません: ' + key);
  st.switching = true;
  try {
    if (st.curDev !== L.dev || !st.track || st.track.readyState !== 'live') {
      stopStream();
      await sleep(50);
      st.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: dev.deviceId }, width: { ideal: 4032 }, height: { ideal: 3024 }, frameRate: { ideal: 30 } } });
      st.track = st.stream.getVideoTracks()[0];
      video.srcObject = st.stream;
      await video.play().catch(() => {});
      await waitVideo();
      st.caps = st.track.getCapabilities ? st.track.getCapabilities() : {};
      st.devCaps[L.dev] = st.caps;
      if (video.videoWidth * video.videoHeight < 6e6 && st.caps.width) {
        try { await st.track.applyConstraints({ width: { ideal: st.caps.width.max }, height: { ideal: st.caps.height.max }, frameRate: { ideal: 30 } }); } catch (e) { logErr('applyConstraints res', e); }
        await waitVideo(6e6);
      }
      st.curDev = L.dev;
    }
    await setZoom(L.zoom);
    await lockWb();
    st.lens = key;
    updateDims();
    st.last = null; st.lastRes = null; resetSmooth();
    await updateBg(); await updateTemplate();
    renderLensBar(); renderPlan();
  } finally { st.switching = false; }
}
async function setZoom(z, forceSoft = false) {
  const zc = st.caps.zoom;
  if (!forceSoft && zc && z >= zc.min && z <= zc.max) {
    try { await st.track.applyConstraints({ advanced: [{ zoom: z }] }); } catch (e) { logErr('zoom', e); }
    st.hwZoom = st.track.getSettings().zoom ?? z; st.softZoom = 1;
    await sleep(250);
  } else {
    if (zc && st.track.getSettings().zoom !== 1) { try { await st.track.applyConstraints({ advanced: [{ zoom: 1 }] }); } catch (e) {} await sleep(250); }
    st.hwZoom = 1; st.softZoom = z;
  }
  video.style.transform = st.softZoom !== 1 ? `scale(${st.softZoom})` : '';
}
// ホワイトバランス：iPhone のブラウザで変えられるのは whiteBalanceMode（manual=その場の値で固定 / continuous）だけ。
// 色温度・露出・ピントのモードは capabilities に無い。レンズを開いて少し待ち、自動で合った値で固定する
// applyConstraints は制約を丸ごと置き換えるので、解像度・ズームも今の値で渡す
async function applyWb(mode) {
  const cs = st.track.getSettings(), adv = { whiteBalanceMode: mode }, px = video.videoWidth * video.videoHeight;
  if (st.caps.zoom && cs.zoom != null) adv.zoom = cs.zoom;
  const W = (st.caps.width && st.caps.width.max) || 4032, H = (st.caps.height && st.caps.height.max) || 3024;
  await st.track.applyConstraints({ width: { ideal: W }, height: { ideal: H }, frameRate: { ideal: 30 }, advanced: [adv] });
  await sleep(100);
  if (video.videoWidth * video.videoHeight < px * 0.9) await waitVideo(px * 0.9);
}
async function lockWb() {
  const caps = st.caps || {}, want = $('optWbLock').checked;
  st.camReq = {}; st.wbLock = null;
  if (!caps.whiteBalanceMode) { st.wbLock = { ok: false, reason: 'whiteBalanceMode なし' }; return; }
  try {
    if (want && caps.whiteBalanceMode.includes('manual')) {
      if (st.track.getSettings().whiteBalanceMode === 'manual') await applyWb('continuous');
      await sleep(800);   // 自動で合うのを待つ
      st.camReq = { whiteBalanceMode: 'manual' };
      await applyWb('manual');
    } else {
      st.camReq = { whiteBalanceMode: 'continuous' };
      if (st.track.getSettings().whiteBalanceMode !== 'continuous') await applyWb('continuous');
    }
    st.wbLock = { ok: true, requested: st.camReq.whiteBalanceMode, actual: st.track.getSettings().whiteBalanceMode, at: new Date().toISOString(), note: 'manual はレンズを開いて約0.8秒後の自動の値で固定。レンズ（カメラ）ごとに別々に固定される' };
  } catch (e) { st.wbLock = { ok: false, requested: st.camReq.whiteBalanceMode, error: logErr('wb', e) }; }
}
function srcRect() {
  const vw = video.videoWidth, vh = video.videoHeight, z = st.softZoom;
  const sw = Math.round(vw / z), sh = Math.round(vh / z);
  return { sx: Math.round((vw - sw) / 2), sy: Math.round((vh - sh) / 2), sw, sh };
}
function updateDims() {
  const portrait = video.videoHeight >= video.videoWidth;
  st.AW = portrait ? 480 : 640; st.AH = portrait ? 640 : 480;
  $('stage').style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
}

// ---------- 画像処理（メイン側） ----------
const ana = document.createElement('canvas'), anaCtx = ana.getContext('2d', { willReadFrequently: true });
function grayFrom(src, sx, sy, sw, sh, W = st.AW, H = st.AH) {
  ana.width = W; ana.height = H;
  anaCtx.setTransform(1, 0, 0, 1, 0, 0);
  anaCtx.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
  return toGray(anaCtx.getImageData(0, 0, W, H).data, W * H);
}
function toGray(px, n) {
  const g = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (77 * px[j] + 150 * px[j + 1] + 29 * px[j + 2]) >> 8;
  return g;
}
// 予測画像：レンズ src で撮った画像 mid から、レンズ dst（焦点比 k = r_dst / r_src）で見えるはずの画像
function predictGray(mid, k, oSrc, oDst) {
  const W = st.AW, H = st.AH;
  ana.width = W; ana.height = H;
  anaCtx.setTransform(1, 0, 0, 1, 0, 0);
  anaCtx.fillStyle = '#000'; anaCtx.fillRect(0, 0, W, H);
  const T = x => [W / 2 + oDst[0] * W + k * (x[0] - W / 2 - oSrc[0] * W), H / 2 + oDst[1] * W + k * (x[1] - H / 2 - oSrc[1] * W)];
  const p0 = T([0, 0]), p1 = T([W, H]);
  anaCtx.drawImage(mid, p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
  const valid = [Math.max(0, p0[0]) + 4, Math.max(0, p0[1]) + 4, Math.min(W, p1[0]) - 4, Math.min(H, p1[1]) - 4];
  return { gray: toGray(anaCtx.getImageData(0, 0, W, H).data, W * H), T, valid };
}
const lapCv = document.createElement('canvas'), lapCtx = lapCv.getContext('2d', { willReadFrequently: true });
// 領域を最大 256px に縮めてラプラシアンの分散（レンズや解像度が違っても比べやすいよう固定の大きさで測る）
function lapVar(src, x, y, w, h, out = 256) {
  if (w < 4 || h < 4) return NaN;
  const f = out / Math.max(w, h), dw = Math.max(8, Math.round(w * f)), dh = Math.max(8, Math.round(h * f));
  lapCv.width = dw; lapCv.height = dh;
  lapCtx.drawImage(src, x, y, w, h, 0, 0, dw, dh);
  const g = toGray(lapCtx.getImageData(0, 0, dw, dh).data, dw * dh);
  let s = 0, s2 = 0, n = 0;
  for (let yy = 1; yy < dh - 1; yy++) for (let xx = 1; xx < dw - 1; xx++) {
    const i = yy * dw + xx, l = g[i - 1] + g[i + 1] + g[i - dw] + g[i + dw] - 4 * g[i];
    s += l; s2 += l * l; n++;
  }
  const m = s / n; return s2 / n - m * m;
}
const boxC = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const applyM = (M, p) => [M.a * p[0] - M.b * p[1] + M.tx, M.b * p[0] + M.a * p[1] + M.ty];
// M1∘M2（M2 のあとに M1）
function composeM(M1, M2) { return { a: M1.a * M2.a - M1.b * M2.b, b: M1.a * M2.b + M1.b * M2.a, tx: M1.a * M2.tx - M1.b * M2.ty + M1.tx, ty: M1.b * M2.tx + M1.a * M2.ty + M1.ty }; }
const IDM = { a: 1, b: 0, tx: 0, ty: 0 };
// 基準写真の点 → この写真の点。v7 までは同じものを toRef という（向きと逆の）名前で保存していた
const r2sOf = sub => sub && (sub.refToShot || sub.toRef) || null;
function invSim(M) { const s2 = M.a * M.a + M.b * M.b; return { a: M.a / s2, b: -M.b / s2, tx: -(M.a * M.tx + M.b * M.ty) / s2, ty: -(-M.b * M.tx + M.a * M.ty) / s2 }; }
const roundM = (M, k = 1) => ({ a: r2(M.a, 6), b: r2(M.b, 6), tx: r2(M.tx * k, 3), ty: r2(M.ty * k, 3) });
const TRANSFORM_DEF = "x' = a*x - b*y + tx, y' = b*x + a*y + ty。座標は左上原点、x は右、y は下。refToShot は基準写真の点 → この写真の点、shotToRef はその逆。拡大率 = hypot(a,b)、rotationDeg = atan2(b,a)（正は画面上で時計回り）。*Px は元画像の画素、そうでないものは解析画像（subject.boxSpace）の画素";
const quadOf = (M, b) => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(p => applyM(M, p));
function invM(M, q) { const s2 = M.a * M.a + M.b * M.b, x = q[0] - M.tx, y = q[1] - M.ty; return [(M.a * x + M.b * y) / s2, (-M.b * x + M.a * y) / s2]; }
function curSubjectBox() {
  if (!st.ref) return null;
  const s = st.last && st.last.subject;
  if (s && s.found && s.corners) return bboxOf(s.corners);
  if (st.tmpl) return bboxOf(quadOf(st.tmpl.refToShot, st.ref.box));
  return st.ref.box;
}
function anaToSrc(b, r = srcRect()) { const fx = r.sw / st.AW, fy = r.sh / st.AH; return [r.sx + b[0] * fx, r.sy + b[1] * fy, (b[2] - b[0]) * fx, (b[3] - b[1]) * fy]; }
function makeMid(canvas) {
  const W = st.AW * 2.25, H = st.AH * 2.25, c = document.createElement('canvas');
  c.width = W; c.height = H; c.getContext('2d').drawImage(canvas, 0, 0, W, H);
  return c;
}

// ---------- 連写 ----------
// ms のあいだ映像のフレームを取り、score = シャープネス / (1 + (回転速度/10)^2) が最良の1枚を全解像度で残す
function burstCapture(ms, boxA) {
  return new Promise(resolve => {
    const r = srcRect();
    const cv = document.createElement('canvas'); cv.width = r.sw; cv.height = r.sh;
    const ctx = cv.getContext('2d', { colorSpace: 'srgb' });
    const colorSpace = (ctx.getContextAttributes && ctx.getContextAttributes().colorSpace) || 'srgb';
    const box = boxA || [st.AW * .35, st.AH * .35, st.AW * .65, st.AH * .65];
    const bs = anaToSrc(box, r);
    const frames = []; let best = null;
    const t0 = performance.now();
    st.bursting = true;
    const useV = 'requestVideoFrameCallback' in video;
    const step = (now, meta) => {
      const t = performance.now();
      const sh = lapVar(video, bs[0], bs[1], bs[2], bs[3]), gm = gyroMag();
      const score = sh / (1 + ((gm ?? 0) / 10) ** 2);
      const f = { i: frames.length, t: Math.round(t - t0), sharp: r2(sh, 1), gyro: r2(gm, 2), score: r2(score, 1) };
      if (!best || score > best.score) {
        ctx.drawImage(video, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh);
        best = { ...f, score, sensors: sensorSnapshot(), time: new Date().toISOString() };
      }
      frames.push(f);
      if (t - t0 < ms) useV ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step);
      else { st.bursting = false; resolve({ canvas: cv, frames, best, rect: r, settings: st.track.getSettings(), colorSpace }); }
    };
    useV ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step);
  });
}
function toBlob(cv, fmt) {
  const png = fmt === 'png';
  return new Promise(res => cv.toBlob(res, png ? 'image/png' : 'image/jpeg', png ? undefined : JPEG_Q));
}
const optFmt = () => $('optFmt').value, extOf = fmt => fmt === 'png' ? 'png' : 'jpg';

// ---------- 解析ループ ----------
let lastAna = 0, lastDraw = 0, frameCount = 0, fpsT = performance.now();
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  if (now - fpsT > 1000) { st.fps = frameCount / ((now - fpsT) / 1000); frameCount = 0; fpsT = now; }
  if (st.phase === 'guide' && st.ref && !st.busy && !st.bursting && !st.switching && st.stream && video.videoWidth && now - lastAna > 100) {
    lastAna = now; st.busy = true;
    const r = srcRect();
    const g = grayFrom(video, r.sx, r.sy, r.sw, r.sh);
    work('frame', { gray: g.buffer, w: st.AW, h: st.AH, crop: subjCrop() }, [g.buffer]).then(res => {
      st.busy = false; frameCount++;
      if (res.error) { logErr('frame', res.error); return; }
      st.lastRes = res; st.last = interpret(res); feedSmoothed(st.last);
    });
  }
  if (now - lastDraw > 66) { lastDraw = now; updateSmoothed(); drawOverlay(); renderMetrics(); }
}

// 被写体がありそうな範囲（解析画像の座標）：直前に見つかった位置、なければ基準の枠の位置（目標の位置）。
// 基準の枠の 2.5 倍。この中に特徴点を集めて対応づける
function subjCrop() {
  if (!st.ref) return null;
  const rb = st.ref.box, L = st.last && st.last.subject;
  let c = boxC(rb), sc = 1;
  if (L && L.found && L.corners) { c = boxC(bboxOf(L.corners)); sc = Math.max(.5, Math.min(2, L.scale || 1)); }
  const hw = Math.max(60, (rb[2] - rb[0]) * 1.25 * sc), hh = Math.max(60, (rb[3] - rb[1]) * 1.25 * sc);
  return [Math.max(0, c[0] - hw), Math.max(0, c[1] - hh), Math.min(st.AW, c[0] + hw), Math.min(st.AH, c[1] + hh)];
}
// 対応の採否：内点が少ないか、対応点のうち内点の割合が低いものは偶然の当てはまりとして使わない
const MATCH_MIN_INLIERS = 12, MATCH_MIN_RATIO = 0.35, TEMPLATE_MIN_INLIERS = 15;
const goodMatch = X => !!(X && X.ok && X.inliers >= MATCH_MIN_INLIERS && X.inliers / Math.max(1, X.nMatch) >= MATCH_MIN_RATIO);

// 被写体のずれ（画面上で動かすべき量 mx,my）から、カメラの向きの差で説明できる分を引くと平行移動の分が残る。
// 返り値はカメラを動かすべき量（正：右・下）。dEst（被写体までの距離）があれば m、無ければ距離に対する比
function translationFrom(mx, my, yawDiff, pitchDiff, rCur, dEst) {
  const f = rCur * FWIDE_NORM, d = Math.PI / 180;
  const ex = -mx - (yawDiff == null ? NaN : -Math.tan(yawDiff * d) * f);
  const ey = -my - Math.tan(pitchDiff * d) * f;
  const out = { ratio: [isFinite(ex) ? r2(ex / f, 4) : null, r2(ey / f, 4)] };
  if (dEst) out.m = [isFinite(ex) ? r2(ex / f * dEst, 3) : null, r2(ey / f * dEst, 3)];
  return out;
}
function interpret(res) {
  const R = { nFeat: res.nFeat, ms: res.ms };
  const W = st.AW, ref = st.ref, set = st.set;
  const rCur = rOf(st.lens), rRef = rOf(ref.lens);
  // 基準と直接の対応が十分に取れればそれを使い、取れなければ焦点距離の近い撮影済み画像を経由する
  let S = res.subject, base = st.tmpl ? st.tmpl.refToShot : null, method = st.tmpl && st.tmpl.shotId === ref.id ? 'direct' : 'chain';
  const SR = res.subjectRef;
  if (goodMatch(SR) && SR.inliers >= 15 && (!goodMatch(S) || SR.inliers >= S.inliers * 0.5)) { S = SR; base = IDM; method = 'direct'; }
  R.subject = { found: !!(goodMatch(S) && base), method, inliers: S ? S.inliers : 0, matches: S ? S.nMatch : 0, via: S ? S.via : null };
  if (S && S.ok && !goodMatch(S)) R.subject.rejected = { scale: r2(S.s, 4), rotationDeg: r2(S.theta, 2), reason: `内点 ${S.inliers}/${S.nMatch} が少ない（${MATCH_MIN_INLIERS} 点以上かつ ${MATCH_MIN_RATIO * 100}% 以上で採用）` };
  if (SR) R.subject.directToRef = { ok: goodMatch(SR), inliers: SR.inliers, matches: SR.nMatch, scale: r2(SR.s, 4), via: SR.via };
  let dEst = null;
  if (st.tmpl) R.subject.templateShotId = method === 'direct' ? ref.id : st.tmpl.shotId;
  if (R.subject.found) {
    // 今のフレーム ← 比べた画像 ← 基準 をつないで、基準に対する変換にする
    const M = composeM(S, base);
    const s = Math.hypot(M.a, M.b), theta = Math.atan2(M.b, M.a) * 180 / Math.PI;
    const rc = boxC(ref.box), cur = applyM(M, rc);
    R.subject.scale = r2(s, 4); R.subject.rotationDeg = r2(theta, 2); R.subject.rms = r2(S.rms, 2);
    R.subject.vsTemplate = { scale: r2(S.s, 4), rotationDeg: r2(S.theta, 2) };
    R.subject.refToShot = { a: r2(M.a, 6), b: r2(M.b, 6), tx: r2(M.tx, 3), ty: r2(M.ty, 3) };
    R.subject.corners = quadOf(M, ref.box);
    // 被写体を画面上で動かすべき量（目標 − 現在、画像の幅を 1）
    R.subject.moveOnScreen = [r2((rc[0] - cur[0]) / W, 4), r2((rc[1] - cur[1]) / W, 4)];
    R.subject.center = cur;
    if (set.refDist > 0) {
      const dTarget = set.refDist * rCur / rRef;
      dEst = dTarget / s;
      R.distance = { ref_m: set.refDist, refSource: set.refDistSource || 'unknown', measured_m: (set.annotation && set.annotation.distanceMeasured_m) || null, target_m: r2(dTarget, 3), estimate_m: r2(dEst, 3), move_m: r2(dTarget - dEst, 3) };
    }
  }
  const B = res.bg;
  R.background = { available: false, sourceShotId: st.bg ? st.bg.shotId : null, k: st.bg ? r2(st.bg.k, 4) : null };
  if (!st.bg) R.background.reason = '比べる画像なし';
  else if (!B || !B.ok || B.inliers < 12) R.background.reason = `対応不足（${B ? B.inliers : 0}点）`;
  else {
    const c = [st.AW / 2, st.AH / 2], q = applyM(B, c), dx = (q[0] - c[0]) / W, dy = (q[1] - c[1]) / W, f = rCur * FWIDE_NORM;
    Object.assign(R.background, {
      available: true, inliers: B.inliers, matches: B.nMatch, scale: r2(B.s, 4), rotationDeg: r2(B.theta, 2),
      shift: [r2(dx, 4), r2(dy, 4)],
      // 遠景のずれを消すためにカメラを回す角度（正：右・下）
      turnDeg: [r2(Math.atan(dx / f) * 180 / Math.PI, 3), r2(Math.atan(dy / f) * 180 / Math.PI, 3)],
    });
    if (R.subject.found) {
      // 被写体のずれから回転の分を除くと平行移動の分（正：カメラを右・下へ）
      const es = [-R.subject.moveOnScreen[0], -R.subject.moveOnScreen[1]];
      const et = [es[0] - dx, es[1] - dy];
      R.background.translationOnScreen = [r2(et[0], 4), r2(et[1], 4)];
      if (dEst) R.background.lateral_m = [r2(et[0] / f * dEst, 3), r2(et[1] / f * dEst, 3)];
    }
  }
  const rp = rollPitch();
  if (rp && ref.sensors && ref.sensors.roll != null) R.tilt = { rollDiff: r2(rp.roll - ref.sensors.roll, 2), pitchDiff: r2(rp.pitch - ref.sensors.pitch, 2), note: '重力から' };
  const pd = poseDiff();
  if (pd && !pd.absolute) {
    R.pose = { yawDiff: r2(pd.yaw, 3), pitchDiff: r2(pd.pitch, 3), rollDiff: r2(pd.roll, 3), yawValid: pd.yaw != null, yawSource: pd.yawSource,
      yawAnchor: pd.yawSource === 'anchor' ? st.set.yawAnchor : null,
      note: '基準との向きの差（deviceorientation）。yaw 右・pitch 上・roll 時計回りが正。yaw はジャイロの積算で時間とともにずれる。yawSource: sensor=そのまま / anchor=撮影者が基準の向きに合わせ直した値で補正 / none=不明' };
    if (R.subject.found) {
      const t = translationFrom(R.subject.moveOnScreen[0], R.subject.moveOnScreen[1], pd.yaw, pd.pitch, rCur, dEst);
      if (t) R.translation = { fromSensors: t };
    }
  }
  if (R.background.lateral_m) (R.translation = R.translation || {}).fromBackground = { onScreen: R.background.translationOnScreen, m: R.background.lateral_m };
  return R;
}
const grade = (v, th) => v == null ? 'na' : Math.abs(v) < th[0] ? 'ok' : Math.abs(v) < th[1] ? 'warn' : 'bad';
function setM(id, html, cls) { const v = $(id).querySelector('.v'); v.innerHTML = html; v.className = 'v ' + (cls || ''); }
const sgn = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
let lastText = 0;
const arrowsX = v => v >= 0 ? '→' : '←', arrowsY = v => v >= 0 ? '↓' : '↑';
const cm = v => Math.abs(v) >= 1 ? Math.abs(v).toFixed(2) + 'm' : Math.round(Math.abs(v) * 100) + 'cm';
// 表示用の値（ならした値）。センサーは毎描画、特徴点は結果が来るたびに更新
function updateSmoothed() {
  const pd = poseDiff();
  smooth('yaw', pd && pd.yaw, 0.35); smooth('pitch', pd && pd.pitch, 0.35); smooth('roll', pd && pd.roll, 0.35);
}
function feedSmoothed(R) {
  const S = R.subject;
  smooth('scale', S.found ? S.scale : null, 0.6);
  smooth('mx', S.found ? S.moveOnScreen[0] : null, 0.6); smooth('my', S.found ? S.moveOnScreen[1] : null, 0.6);
  smooth('dmove', R.distance ? R.distance.move_m : null, 0.6);
  const B = R.background;
  smooth('bgx', B.available ? B.turnDeg[0] : null, 0.6); smooth('bgy', B.available ? B.turnDeg[1] : null, 0.6);
}
// 平行移動（ならした値から）：カメラを動かすべき量
function smoothedTranslation() {
  const mx = smoothed('mx'), my = smoothed('my'); if (mx == null || st.phase !== 'guide') return null;
  const d = st.set && st.set.refDist ? st.set.refDist * rOf(st.lens) / rOf(st.ref.lens) : null;
  const sc = smoothed('scale');
  return translationFrom(mx, my, smoothed('yaw'), smoothed('pitch') ?? 0, rOf(st.lens), d && sc ? d / sc : d);
}
function renderMetrics(force) {
  const now = performance.now();
  if (!force && now - lastText < 250) return;
  lastText = now;
  const gm = gyroMag();
  if (st.phase !== 'guide' || !st.ref) {
    setM('mDist', st.phase === 'select' ? (st.pending && st.pending.box ? '指で動かす・2本指で大きさ' : '被写体をタップ') : st.phase === 'noref' ? '基準を撮る' : '—', 'na');
    const pd = poseDiff();
    setM('mPos', '—', 'na'); setM('mBg', '—', 'na');
    setM('mTilt', pd ? `上下 ${sgn(pd.pitch)}° 傾き ${sgn(pd.roll)}°` : '（センサーなし）', pd ? grade(pd.roll, TH.tilt) : 'na');
    setM('mInfo', `${st.lens || ''} ${video.videoWidth}×${video.videoHeight}${st.softZoom !== 1 ? ' 切り出し' + st.softZoom + 'x' : ''}  手ぶれ ${gm != null ? gm.toFixed(1) : '—'}°/s${st.testMode ? '  [代用カメラ]' : ''}`);
    return;
  }
  const R = st.last;
  // 距離
  const sc = smoothed('scale'), dm = smoothed('dmove');
  if (sc == null) setM('mDist', R ? `被写体が見つからない（${R.subject.inliers}/${R.subject.matches}）` : '…', 'bad');
  else if (dm != null) setM('mDist', `${Math.abs(dm) < 0.005 ? 'ちょうど' : `あと ${cm(dm)} ${dm > 0 ? '後ろへ' : '前へ'}`} <small>×${sc.toFixed(3)}</small>`, grade(sc - 1, TH.scale));
  else setM('mDist', `大きさ ×${sc.toFixed(3)}（${sc > 1 ? '後ろへ' : '前へ'}）`, grade(sc - 1, TH.scale));
  // 向き（カメラを回す向き）
  const y = smoothed('yaw'), p = smoothed('pitch'), r = smoothed('roll');
  if (p != null) {
    const parts = [];
    parts.push(y == null ? (refReused() && !(st.set.yawAnchor && st.set.yawAnchor.session === SESSION) ? '左右 要合わせ直し' : '左右 不明') : `${y > 0 ? '←' : '→'}${Math.abs(y).toFixed(1)}°`);
    parts.push(`${p > 0 ? '↓' : '↑'}${Math.abs(p).toFixed(1)}°`);
    parts.push(`${r > 0 ? '⟲' : '⟳'}${Math.abs(r).toFixed(1)}°`);
    setM('mTilt', parts.join(' '), grade(Math.max(Math.abs(y ?? 0), Math.abs(p), Math.abs(r)), TH.tilt));
  } else setM('mTilt', '（センサーなし）', 'na');
  // 平行移動（カメラを動かす向き）
  const T = smoothedTranslation();
  if (T) {
    const v = T.m || T.ratio, fmt = T.m ? cm : (x => (Math.abs(x) * 100).toFixed(1) + '%');
    const sx = v[0] == null ? '左右 不明' : `${arrowsX(v[0])}${fmt(v[0])}`;
    const mag = Math.max(Math.abs(T.ratio[0] ?? 0), Math.abs(T.ratio[1]));
    setM('mPos', `${sx} ${arrowsY(v[1])}${fmt(v[1])}`, grade(mag, [0.01, 0.03]));
  } else setM('mPos', '—', 'na');
  // 被写体の画面上の位置と遠景
  const mx = smoothed('mx'), my = smoothed('my');
  let bs = mx != null ? `画面 ${arrowsX(mx)}${Math.abs(mx * 100).toFixed(1)}% ${arrowsY(my)}${Math.abs(my * 100).toFixed(1)}%` : '画面 —';
  const bx = smoothed('bgx'), by = smoothed('bgy');
  bs += bx != null ? ` 遠景 ${bx >= 0 ? '→' : '←'}${Math.abs(bx).toFixed(1)}° ${by >= 0 ? '↓' : '↑'}${Math.abs(by).toFixed(1)}°` : '';
  setM('mBg', bs, mx != null ? grade(Math.hypot(mx, my), TH.pos) : 'na');
  if (R) {
    const S = R.subject, B = R.background;
    setM('mInfo', `${st.lens}${st.softZoom !== 1 ? '(切り出し)' : ''} 比較 ${S.method === 'direct' ? '基準と直接' : st.tmpl ? st.tmpl.lens + '#' + st.tmpl.shotId.slice(-2) + ' 経由' : '—'} 被写体 ${S.inliers}/${S.matches} 解析 ${st.fps.toFixed(1)}fps ${R.ms}ms` +
      (B.available ? ` 遠景 ${B.inliers}点 ×${B.scale.toFixed(3)}` : ` 遠景 判定不可（${B.reason}）`) +
      (y == null && p != null ? ' ※左右の向きはページを開き直したため不明' : '') +
      ` 手ぶれ ${gm != null ? gm.toFixed(1) : '—'}°/s${st.testMode ? ' [代用カメラ]' : ''}`);
  }
}

// ---------- 描画 ----------
// モデルに入れる中央の正方形（解析座標）
function squareRect() { const sd = Math.min(st.AW, st.AH); return [(st.AW - sd) / 2, (st.AH - sd) / 2, (st.AW + sd) / 2, (st.AH + sd) / 2]; }
function shadeOutsideSquare(c, k, W, H) {
  if (!$('optSquare').checked) return;
  const q = squareRect().map(v => v * k);
  c.fillStyle = 'rgba(0,0,0,.6)';
  c.fillRect(0, 0, W, q[1]); c.fillRect(0, q[3], W, H - q[3]); c.fillRect(0, q[1], q[0], q[3] - q[1]); c.fillRect(q[2], q[1], W - q[2], q[3] - q[1]);
  c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1; c.strokeRect(q[0], q[1], q[2] - q[0], q[3] - q[1]);
}
function stageScale() { return overlay.clientWidth / st.AW; }
function drawOverlay() {
  const dpr = devicePixelRatio || 1, W = overlay.clientWidth, H = overlay.clientHeight;
  if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) { overlay.width = Math.round(W * dpr); overlay.height = Math.round(H * dpr); }
  const c = overlay.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  const k = stageScale();
  const S = p => [p[0] * k, p[1] * k];
  if (st.phase === 'select' && st.pending) {
    c.drawImage(st.pending.mid, 0, 0, W, H);
    shadeOutsideSquare(c, k, W, H);
    // 同じ基準で前に選んだ被写体（別の組）
    for (const ob of st.pending.otherBoxes || []) { c.setLineDash([4, 4]); c.strokeStyle = 'rgba(150,200,255,.8)'; c.lineWidth = 1.5; c.strokeRect(ob[0] * k, ob[1] * k, (ob[2] - ob[0]) * k, (ob[3] - ob[1]) * k); c.setLineDash([]); }
    if (st.pending.box) {
      const b = st.pending.box.map(v => v * k), L = Math.min(16, (b[2] - b[0]) * .3);
      c.strokeStyle = '#ff0'; c.lineWidth = 1.5; c.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      c.lineWidth = 5;   // つかめる四隅
      for (const [x, y, sx, sy] of [[b[0], b[1], 1, 1], [b[2], b[1], -1, 1], [b[2], b[3], -1, -1], [b[0], b[3], 1, -1]]) { c.beginPath(); c.moveTo(x + sx * L, y); c.lineTo(x, y); c.lineTo(x, y + sy * L); c.stroke(); }
    }
    return;
  }
  // 三分割と中心
  c.strokeStyle = 'rgba(255,255,255,.18)'; c.lineWidth = 1;
  if ($('optSquare').checked) { // 正方形の三分割
    const q = squareRect().map(v => v * k), sw = q[2] - q[0];
    for (let i = 1; i < 3; i++) { c.beginPath(); c.moveTo(q[0] + sw * i / 3, q[1]); c.lineTo(q[0] + sw * i / 3, q[3]); c.moveTo(q[0], q[1] + sw * i / 3); c.lineTo(q[2], q[1] + sw * i / 3); c.stroke(); }
  } else for (let i = 1; i < 3; i++) { c.beginPath(); c.moveTo(W * i / 3, 0); c.lineTo(W * i / 3, H); c.moveTo(0, H * i / 3); c.lineTo(W, H * i / 3); c.stroke(); }
  shadeOutsideSquare(c, k, W, H);
  if (st.phase === 'guide' && st.ref) {
    const ref = st.ref, b = ref.box;
    const alpha = $('onion').value / 100;
    if (alpha > 0) {
      c.globalAlpha = alpha;
      if ($('onionMode').value === 'full') c.drawImage(ref.mid, 0, 0, W, H);
      else { const f = ref.mid.width / st.AW; c.drawImage(ref.mid, b[0] * f, b[1] * f, (b[2] - b[0]) * f, (b[3] - b[1]) * f, b[0] * k, b[1] * k, (b[2] - b[0]) * k, (b[3] - b[1]) * k); }
      c.globalAlpha = 1;
    }
    c.setLineDash([6, 4]); c.strokeStyle = '#6cf'; c.lineWidth = 1.5;
    c.strokeRect(b[0] * k, b[1] * k, (b[2] - b[0]) * k, (b[3] - b[1]) * k); c.setLineDash([]);
    const R = st.last, res = st.lastRes;
    if (R && R.subject.found && R.subject.corners) {
      const cls = grade(Math.max(Math.abs((smoothed('scale') ?? R.subject.scale) - 1) / TH.scale[0], Math.hypot(smoothed('mx') ?? 0, smoothed('my') ?? 0) / TH.pos[0]), [1, 2.5]);
      c.strokeStyle = cls === 'ok' ? '#5d5' : cls === 'warn' ? '#fc4' : '#f66'; c.lineWidth = 2.5;
      c.beginPath(); R.subject.corners.forEach((p, i) => { const q = S(p); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.stroke();
      const from = S(R.subject.center), to = S(boxC(b));
      if (Math.hypot(to[0] - from[0], to[1] - from[1]) > 6) arrow(c, from, to, c.strokeStyle, 3);
    }
    if (R && R.background.available) {
      const cc = [W / 2, H / 2], sh = R.background.shift, q = [cc[0] + sh[0] * W, cc[1] + sh[1] * W];
      c.strokeStyle = '#f9f'; c.lineWidth = 1.5;
      cross(c, cc, 10); c.beginPath(); c.arc(q[0], q[1], 6, 0, 7); c.stroke();
      if (Math.hypot(q[0] - cc[0], q[1] - cc[1]) > 3) { c.beginPath(); c.moveTo(cc[0], cc[1]); c.lineTo(q[0], q[1]); c.stroke(); }
    }
  } else {
    c.strokeStyle = 'rgba(255,255,255,.5)'; cross(c, [W / 2, H / 2], 12);
  }
  drawGauges();
}
// 向きと平行移動のゲージ（ならした値）。撮影ボタンの左右に置く。点が中心の円に入れば合っている
function gaugeCtx(id) {
  const cv = $(id), dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  return { c, W, H };
}
function drawGauges() {
  const y = smoothed('yaw'), p = smoothed('pitch'), r = smoothed('roll');
  if ($('gOri').clientWidth < 30) return;
  const A = gaugeCtx('gOri'), B = gaugeCtx('gPos');
  const R0 = Math.min(A.W, A.H) / 2 - 8;
  // 点の位置＝基準に対して今ずれている方向（照準のように、点を中心へ持っていく）。向きは ±3° で円の縁
  if (p != null) gauge(A.c, A.W / 2, A.H / 2 + 5, R0, y == null ? null : y / 3, -p / 3, TH.tilt[0] / 3, '向き', r);
  // 平行移動は被写体までの距離の ±5% で円の縁（1 m 先なら ±5 cm）
  const T = st.phase === 'guide' ? smoothedTranslation() : null;
  gauge(B.c, B.W / 2, B.H / 2 + 5, R0, T ? (T.ratio[0] == null ? null : -T.ratio[0] / 0.05) : undefined, T ? -T.ratio[1] / 0.05 : undefined, 0.01 / 0.05, '位置');
}
// gx,gy：-1..1 で円の縁。null は不明、undefined は点を描かない
function gauge(c, cx, cy, R0, gx, gy, okR, label, roll) {
  c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(cx, cy, R0, 0, 7); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1;
  c.beginPath(); c.arc(cx, cy, R0, 0, 7); c.stroke();
  c.beginPath(); c.arc(cx, cy, R0 * okR, 0, 7); c.stroke();
  cross(c, [cx, cy], R0);
  if (roll != null) { // 傾きは線で
    const a = -roll * Math.PI / 180 * 5; // 5 倍に強調
    c.strokeStyle = Math.abs(roll) < TH.tilt[0] ? 'rgba(90,220,90,.9)' : 'rgba(255,110,110,.9)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx - R0 * Math.cos(a), cy - R0 * Math.sin(a)); c.lineTo(cx + R0 * Math.cos(a), cy + R0 * Math.sin(a)); c.stroke();
  }
  const lab = () => { c.fillStyle = '#fff'; c.font = '11px sans-serif'; c.textAlign = 'center'; c.fillText(label, cx, cy - R0 - 3); c.textAlign = 'start'; };
  if (gx === undefined) { lab(); return; }
  const clamp = v => Math.max(-1, Math.min(1, v));
  const x = gx == null ? 0 : clamp(gx), yv = gy == null ? 0 : clamp(gy);
  const ok = Math.hypot(gx ?? 0, gy ?? 0) < okR;
  c.fillStyle = gx == null ? '#999' : ok ? '#5d5' : Math.hypot(x, yv) < .5 ? '#fc4' : '#f66';
  c.beginPath(); c.arc(cx + x * R0, cy + yv * R0, 6, 0, 7); c.fill();
  if (gx == null) { c.strokeStyle = '#999'; c.beginPath(); c.moveTo(cx - R0, cy + yv * R0); c.lineTo(cx + R0, cy + yv * R0); c.stroke(); }
  c.fillStyle = '#fff'; c.font = '11px sans-serif'; c.textAlign = 'center'; c.fillText(label, cx, cy - R0 - 3); c.textAlign = 'start';
}
function arrow(c, a, b, col, w) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), h = 12;
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = w;
  c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
  c.beginPath(); c.moveTo(b[0], b[1]); c.lineTo(b[0] - h * Math.cos(ang - .45), b[1] - h * Math.sin(ang - .45)); c.lineTo(b[0] - h * Math.cos(ang + .45), b[1] - h * Math.sin(ang + .45)); c.closePath(); c.fill();
}
function cross(c, p, s) { c.beginPath(); c.moveTo(p[0] - s, p[1]); c.lineTo(p[0] + s, p[1]); c.moveTo(p[0], p[1] - s); c.lineTo(p[0], p[1] + s); c.stroke(); }

// ---------- UI：レンズ ----------
function renderLensBar() {
  const bar = $('lensBar'); bar.innerHTML = '';
  for (const k of ORDER) {
    if (!st.enabled.includes(k)) continue;
    const b = document.createElement('button');
    const n = st.set ? st.set.shots.filter(s => s.meta.lens === k).length : 0;
    b.innerHTML = k + (n ? `<span class="done">✓${n > 1 ? n : ''}</span>` : '');
    if (k === st.lens) b.classList.add('on');
    if (st.ref && st.ref.lens === k) b.classList.add('ref');
    b.disabled = st.phase === 'start' || st.phase === 'select';
    b.onclick = async () => {
      if (st.lens === k || st.switching || st.lensWait) return;
      if (st.shootP) {   // 保存中に切り替えると、別のレンズとして記録されてしまう
        st.queued = false; st.lensWait = true; b.classList.add('wait');
        await st.shootP; st.lensWait = false;
      }
      busy('レンズ切り替え中');
      try { await openLens(k); } catch (e) { toastErr('レンズを切り替えられませんでした。もう一度押してください', logErr('openLens', e)); }
      busy();
      updateShutter();
    };
    bar.appendChild(b);
  }
  $('setCount').textContent = st.set ? st.set.shots.length : 0;
}
function updateShutter() {
  const b = $('btnShutter'), l = $('shutterLabel');
  b.disabled = st.phase === 'start' || st.phase === 'select' || st.switching;
  b.classList.toggle('ref', st.phase === 'noref');
  b.classList.toggle('wait', !!st.shootP);
  l.textContent = st.queued ? '次を撮る' : st.bursting ? '撮影中' : st.shootP ? '保存中' : st.phase === 'noref' ? '基準を撮る' : '撮影';
  const onlyRef = st.phase === 'guide' && st.set && st.set.shots.length === 1;
  $('btnReselect').hidden = !(onlyRef && !refReused()); $('btnYaw').hidden = !$('btnReselect').hidden;
  $('btnConfirm').disabled = $('boxSize').disabled = !(st.pending && st.pending.box);
  $('selectCtl').style.display = st.phase === 'select' ? 'block' : 'none';
  $('shootCtl').style.display = st.phase === 'select' ? 'none' : 'block';
  $('hint').textContent = st.phase === 'noref' ? `${st.lens} で基準を撮る` : st.phase === 'select' && !(st.pending && st.pending.box) ? '被写体をタップ' : '';
}

// ---------- 撮影 ----------
$('btnShutter').onclick = () => {
  if (st.switching || st.lensWait) return;
  if (st.shootP) {   // 連写中の押し直しは無視。保存中なら、終わりしだい次を撮る
    if (st.phase === 'guide' && !st.bursting) { st.queued = true; updateShutter(); }
    return;
  }
  st.shootP = runShoot().finally(() => { st.shootP = null; st.queued = false; busy(); updateShutter(); renderLensBar(); });
  updateShutter();
};
async function runShoot() {
  do {
    st.queued = false;
    try {
      if (st.phase === 'noref') await shootRef();
      else if (st.phase === 'guide') await shootShot();
    } catch (e) { st.queued = false; st.bursting = false; toastErr('撮影できませんでした。もう一度押してください', logErr('shoot', e)); }
  } while (st.queued);
}

async function shootRef() {
  $('btnRetake').textContent = '撮り直す';
  busy('撮影中…動かさないで');
  const cap = await burstCapture(+$('optBurst').value, null);
  busy('処理中'); updateShutter();
  const fmt = optFmt();
  const blob = await toBlob(cap.canvas, fmt);
  const mid = makeMid(cap.canvas);
  st.pending = { cap, blob, fmt, mid, lens: st.lens, box: null, settings: cap.settings, device: st.devMap[LENSES[st.lens].dev], hwZoom: st.hwZoom, softZoom: st.softZoom };
  st.phase = 'select';
  busy();
  if (!$('refDist').value) {
    const z = planZ(); $('refDist').value = (z * rOf(st.lens)).toFixed(2);
  }
  st.refDistPrefill = $('refDist').value;
  updateShutter(); renderLensBar();
}
// 枠の中心を決める。画面の端では枠がはみ出さない位置に寄せる（want は寄せる前の希望の中心）
function setPendingBox(cx, cy) {
  const f = $('boxSize').value / 100, s = f * Math.min(st.AW, st.AH) / 2, first = !st.pending.box;
  const x0 = Math.max(0, Math.min(st.AW - 2 * s, cx - s)), y0 = Math.max(0, Math.min(st.AH - 2 * s, cy - s));
  st.pending.want = [cx, cy];
  st.pending.box = [x0, y0, x0 + 2 * s, y0 + 2 * s];
  st.pending.tap = boxC(st.pending.box);
  if (first) updateShutter();
}
function setPendingSize(pct) {
  $('boxSize').value = Math.max(+$('boxSize').min, Math.min(+$('boxSize').max, pct));
  if (st.pending && st.pending.want) setPendingBox(...st.pending.want);
}
// 枠の操作：触れた所に枠が来て、そのまま動かせる。枠の中をつかむと、指で隠れないようその場から相対的に動く。
// 四隅で大きさ、2本指でつまんでも大きさ
const sel = { ptrs: new Map(), mode: null };
const selPt = e => { const b = overlay.getBoundingClientRect(), k = stageScale(); return [(e.clientX - b.left) / k, (e.clientY - b.top) / k]; };
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function selStart() {
  const P = [...sel.ptrs.values()], pd = st.pending;
  if (!pd || !P.length) { sel.mode = null; return; }
  if (P.length >= 2) {
    if (!pd.box) setPendingBox((P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2);
    sel.mode = 'pinch'; sel.d0 = Math.max(10, dist2(P[0], P[1])); sel.v0 = +$('boxSize').value; pd.want = boxC(pd.box);
    return;
  }
  const p = P[0], k = stageScale(), b = pd.box;
  if (b) {
    const c = boxC(b), half = (b[2] - b[0]) / 2, r = Math.min(26 / k, half * .6 + 8 / k);
    const corner = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].some(q => dist2(q, p) < r);
    pd.want = c;
    if (corner) { sel.mode = 'size'; sel.off = half - Math.max(Math.abs(p[0] - c[0]), Math.abs(p[1] - c[1])); return; }
    const m = 14 / k;
    if (p[0] > b[0] - m && p[0] < b[2] + m && p[1] > b[1] - m && p[1] < b[3] + m) { sel.mode = 'move'; sel.off = [c[0] - p[0], c[1] - p[1]]; return; }
  }
  setPendingBox(p[0], p[1]); sel.mode = 'move'; sel.off = [0, 0];
}
overlay.addEventListener('pointerdown', e => {
  if (st.phase !== 'select' || !st.pending) return;
  e.preventDefault();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // 数字キーボードを閉じる
  try { overlay.setPointerCapture(e.pointerId); } catch (err) {}
  sel.ptrs.set(e.pointerId, selPt(e)); selStart();
});
overlay.addEventListener('pointermove', e => {
  if (!sel.ptrs.has(e.pointerId) || !st.pending) return;
  sel.ptrs.set(e.pointerId, selPt(e));
  const P = [...sel.ptrs.values()], p = P[0];
  if (sel.mode === 'move') setPendingBox(p[0] + sel.off[0], p[1] + sel.off[1]);
  else if (sel.mode === 'size') { const c = st.pending.want; setPendingSize((Math.max(Math.abs(p[0] - c[0]), Math.abs(p[1] - c[1])) + sel.off) * 200 / Math.min(st.AW, st.AH)); }
  else if (sel.mode === 'pinch' && P.length >= 2) setPendingSize(sel.v0 * dist2(P[0], P[1]) / sel.d0);
});
for (const t of ['pointerup', 'pointercancel']) overlay.addEventListener(t, e => {
  if (!sel.ptrs.delete(e.pointerId)) return;
  if (sel.mode === 'pinch' || !sel.ptrs.size) saveUi('boxSize');
  sel.mode = null; if (sel.ptrs.size && st.pending) selStart();   // 残った指でそのまま動かせる
});
$('boxSize').oninput = () => { if (st.pending && st.pending.want) setPendingBox(...st.pending.want); };
function clearPending() {
  releaseCanvas(st.pending && st.pending.cap.canvas); st.pending = null; sel.ptrs.clear(); sel.mode = null;
  $('btnRetake').textContent = '撮り直す';
}
$('btnRetake').onclick = () => {
  const back = st.pending && (st.pending.reuse || st.pending.replace);
  clearPending();
  st.phase = back && st.set && st.ref ? 'guide' : 'noref';   // 選び直しをやめたときは元の組に戻る
  updateShutter(); renderLensBar();
};
$('btnReselect').onclick = $('btnReselect2').onclick = () => st.set && startReuse(setRecord(), st.set.shots, true);
// 同じ基準写真で、別の被写体を選んで新しい組を始める（同じシーンを被写体ごとにドリーズームする）
// replace：基準しか撮っていない今の組の被写体を選び直す（決定すると今の組と置き換わる）
async function startReuse(setRec, shots, replace = false) {
  if (st.phase === 'start') { toast('先に開始してください'); return; }
  await st.shootP;
  if (st.switching) return;
  if (replace && shots.length > 1) { toast('ほかの倍率も撮ったあとは「同じ基準で別の被写体」を使ってください'); return; }
  clearPending();
  const ref = shots.find(x => x.id === setRec.refShotId) || shots.find(x => x.meta.isRef);
  if (!ref) { toast('基準写真が見つかりません'); return; }
  busy('基準写真を読み込み中');
  try {
    const m = ref.meta;
    const bmp = await createImageBitmap(ref.blob);
    const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    cv.getContext('2d', { colorSpace: 'srgb' }).drawImage(bmp, 0, 0); bmp.close && bmp.close();
    if (setRec.AW) { st.AW = setRec.AW; st.AH = setRec.AH; }
    const cap = {
      canvas: cv, frames: (m.burst && m.burst.list) || [], settings: m.trackSettings, colorSpace: (m.color && m.color.canvasColorSpace) || 'srgb',
      best: { i: m.burst && m.burst.bestIndex, gyro: m.burst && m.burst.bestGyro, sharp: m.burst && m.burst.bestSharp, time: m.time, sensors: m.sensors },
    };
    const sceneId = (setRec.scene && setRec.scene.sceneId) || setRec.id;
    let sib = [];
    try { sib = (await idbAll('sets')).filter(x => ((x.scene && x.scene.sceneId) || x.id) === sceneId && x.refBox); } catch (e) {}
    st.pending = {
      cap, blob: ref.blob, fmt: /png/.test(m.format || '') ? 'png' : 'jpeg', mid: makeMid(cv), lens: m.lens, box: null, settings: m.trackSettings,
      device: m.device, hwZoom: m.zoom ? m.zoom.hardware : 1, softZoom: m.zoom ? m.zoom.softwareCrop : 1,
      reuse: replace ? null : { sceneId, setId: setRec.id, shotId: ref.id, meta: m },
      replace: replace ? { setRec, meta: m, shotIds: shots.map(x => x.id) } : null,
      otherBoxes: sib.filter(x => !replace || x.id !== setRec.id).map(x => x.refBox),
    };
    st.phase = 'select';
    const z = planZ(), planned = (z * rOf(m.lens)).toFixed(2);
    $('refDist').value = replace && setRec.refDist ? setRec.refDist : planned;
    st.refDistPrefill = replace && setRec.refDistSource === 'user-entered' ? null : $('refDist').value;
    if (replace) {   // 今の枠から始める
      const b = setRec.refBox; setPendingSize((b[2] - b[0]) * 100 / Math.min(st.AW, st.AH)); setPendingBox(...boxC(b));
    }
    $('btnRetake').textContent = 'やめる';
    $('setPanel').hidden = true;
    if (!replace) toast(`${m.lens} の基準写真で、別の被写体をタップ（点線は選んだことのある被写体）`, 3000);
  } catch (e) { toastErr('基準写真を読み込めませんでした', logErr('reuse', e)); }
  busy(); updateShutter(); renderLensBar();
}
$('btnConfirm').onclick = async () => {
  const p = st.pending;
  if (!p || !p.box) { toast('被写体をタップしてください'); return; }
  const old = p.replace;
  busy('基準を登録中');
  try {
    const refDist = parseFloat($('refDist').value);
    const setId = 'S' + stamp();
    st.set = { id: setId, created: new Date().toISOString(), refLens: p.lens, refBox: p.box.map(v => r2(v, 2)), refTap: p.tap ? p.tap.map(v => r2(v, 2)) : null,
      refDist: isFinite(refDist) && refDist > 0 ? refDist : null, refDistSource: !(refDist > 0) ? null : $('refDist').value === st.refDistPrefill ? 'plan-suggestion' : 'user-entered',
      annotation: old ? old.setRec.annotation || {} : {}, yawAnchor: old ? old.setRec.yawAnchor : null, AW: st.AW, AH: st.AH, shots: [],
      scene: p.reuse ? { sceneId: p.reuse.sceneId, refSourceSetId: p.reuse.setId, refSourceShotId: p.reuse.shotId }
        : old && old.setRec.scene && old.setRec.scene.refSourceSetId ? old.setRec.scene : { sceneId: setId } };
    const shot = await buildShot(p.cap, p.blob, p.fmt, p.mid, { isRef: true, box: p.box, res: null, device: p.device, hwZoom: p.hwZoom, softZoom: p.softZoom, lens: p.lens, reuse: p.reuse });
    if (old) for (const k of ['camera', 'color', 'refReusedFrom']) if (old.meta[k]) shot.meta[k] = old.meta[k];
    clearPending();
    await setReference(shot);
    st.set.refShotId = shot.id;
    const saved = await addShot(shot);
    await idbPut('sets', setRecord());
    if (saved && old && old.setRec.id !== setId) { for (const id of old.shotIds) await idbDel('shots', id); await idbDel('sets', old.setRec.id); }
    st.phase = 'guide';
    await updateBg(); await updateTemplate();
    if (p.reuse) toast('基準を登録しました（別の被写体）', 2000);
    else toast(`基準を登録しました（特徴点 ${st.ref.nFeat}）。${st.ref.nFeat < 40 ? '\n少ないので、うまく合わないときは「選び直す」で枠を変えてください' : ''}`, 3000);
  } catch (e) { toastErr('基準を登録できませんでした', logErr('confirm', e)); }
  busy(); updateShutter(); renderLensBar();
};
function releaseCanvas(cv) { if (cv) { cv.width = 0; cv.height = 0; } }
async function setReference(shot) {
  st.ref = { id: shot.id, lens: shot.meta.lens, box: shot.meta.subject.box, mid: shot.mid, sensors: shot.meta.sensors, nFeat: 0 };
}
// 被写体の対応づけの相手：今のレンズと焦点距離がいちばん近い、被写体の対応が取れている撮影済み画像（同じなら新しいほう）。
// 0.5x と 4x のように距離が大きく違うと立体の見え方が変わって対応が取れないため、隣のレンズの画像を経由して基準につなぐ。
async function updateTemplate() {
  st.tmpl = null;
  if (!st.set || !st.ref || !st.lens) return;
  const rc = rOf(st.lens);
  // 弱い対応で撮った写真を経由すると誤りが次のレンズへ引き継がれるので、内点が十分なものだけ
  const cands = st.set.shots.filter(x => x.mid && x.meta.subject && x.meta.subject.found && r2sOf(x.meta.subject) && (x.meta.isRef || (x.meta.subject.inliers || 0) >= TEMPLATE_MIN_INLIERS));
  cands.sort((a, b) => Math.abs(Math.log(rOf(a.meta.lens) / rc)) - Math.abs(Math.log(rOf(b.meta.lens) / rc)) || b.meta.index - a.meta.index);
  const pick = cands[0]; if (!pick) return;
  const refToShot = r2sOf(pick.meta.subject);
  const q = bboxOf(quadOf(refToShot, st.ref.box)), c = boxC(q), h = [(q[2] - q[0]) / 2 * 1.2, (q[3] - q[1]) / 2 * 1.2];
  const box = [c[0] - h[0], c[1] - h[1], c[0] + h[0], c[1] + h[1]];
  const g = grayFrom(pick.mid, 0, 0, pick.mid.width, pick.mid.height);
  const r = await work('setRef', { gray: g.buffer, w: st.AW, h: st.AH, box }, [g.buffer]);
  st.tmpl = { shotId: pick.id, lens: pick.meta.lens, refToShot, n: r.n };
  if (pick.id === st.ref.id) { st.ref.nFeat = r.n; await work('setRef', { slot: 'ref0', gray: null }); }
  else {
    const rb = st.ref.box, rc0 = boxC(rb), hh = [(rb[2] - rb[0]) / 2 * 1.2, (rb[3] - rb[1]) / 2 * 1.2];
    const g0 = grayFrom(st.ref.mid, 0, 0, st.ref.mid.width, st.ref.mid.height);
    await work('setRef', { slot: 'ref0', gray: g0.buffer, w: st.AW, h: st.AH, box: [rc0[0] - hh[0], rc0[1] - hh[1], rc0[0] + hh[0], rc0[1] + hh[1]] }, [g0.buffer]);
  }
}

async function buildShot(cap, blob, fmt, mid, o) {
  const set = st.set, idx = set.shots.reduce((a, x) => Math.max(a, x.meta.index), -1) + 1;   // 枚数で決めると、削除したあとに残っている写真を上書きする
  const lens = o.lens || st.lens;
  const id = `${set.id}_${String(idx).padStart(2, '0')}`;
  const name = `${String(idx).padStart(2, '0')}_${o.isRef ? 'ref_' : ''}${lens}`;
  const W = cap.canvas.width, H = cap.canvas.height;
  // 解析で失敗しても写真は残す（失敗の内容はメタデータに書く）
  let R = null, anaErr = null;
  if (o.res) { try { R = interpret(o.res); } catch (e) { anaErr = logErr('interpret', e); } }
  const box = o.box || (R && R.subject.found ? bboxOf(R.subject.corners) : set.refBox);
  const bs = [box[0] * W / st.AW, box[1] * H / st.AH, (box[2] - box[0]) * W / st.AW, (box[3] - box[1]) * H / st.AH];
  const meta = {
    app: VERSION, id, setId: set.id, index: idx, isRef: !!o.isRef, refShotId: o.isRef ? id : set.refShotId,
    schemaVersion: SCHEMA,
    lens, focalRatioToWide: r2(rOf(lens), 4), focalRatioToRef: r2(rOf(lens) / rOf(set.refLens), 4), nominalFocalRatioToWide: r2(LENSES[lens].nominal, 4),
    measuredFocalRatioToWide: st.calib && st.calib.r[lens] != null ? r2(st.calib.r[lens], 5) : null,
    focalRatioSource: st.calib && st.calib.r[lens] != null ? `calibration ${st.calib.time}` : 'nominal',
    device: { label: o.device.label, deviceId: o.device.deviceId, substitute: !!o.device.substitute },
    zoom: { hardware: o.hwZoom, softwareCrop: o.softZoom },
    file: `${name}.${extOf(fmt)}`, format: blob.type, bytes: blob.size, resolution: [W, H],
    color: { canvasColorSpace: cap.colorSpace || 'srgb', jpegQuality: fmt === 'png' ? null : JPEG_Q, note: '映像を sRGB の canvas に描いて書き出した（Display P3 の映像は sRGB に変換される）' },
    camera: cameraRecord(cap.settings),
    squareCrop: { x: Math.round((W - Math.min(W, H)) / 2), y: Math.round((H - Math.min(W, H)) / 2), size: Math.min(W, H), note: 'モデル入力用の中央の正方形（元画像の画素）' },
    time: cap.best.time, sensors: cap.best.sensors,
    burst: { ms: cap.frames.length ? cap.frames[cap.frames.length - 1].t : 0, frames: cap.frames.length, bestIndex: cap.best.i, bestGyro: cap.best.gyro, bestSharp: cap.best.sharp, score: 'sharp/(1+(gyro/10)^2)', list: cap.frames },
    sharpness: { subject256: r2(lapVar(cap.canvas, ...bs), 2), note: '被写体の枠を長辺256pxに縮小したラプラシアン分散' },
    trackSettings: cap.settings,
    subject: { box: box.map(v => r2(v, 2)), boxSpace: `analysis ${st.AW}x${st.AH}`, analysisToImage: [r2(W / st.AW, 5), r2(H / st.AH, 5)], ...(o.isRef ? { found: true, refToShot: { ...IDM } } : {}) },
  };
  if (R) {
    Object.assign(meta.subject, R.subject); delete meta.subject.center;
    if (meta.subject.corners) meta.subject.corners = meta.subject.corners.map(p => p.map(v => r2(v, 2)));
    meta.distance = R.distance || null; meta.background = R.background; meta.tilt = R.tilt || null; meta.pose = R.pose || null; meta.translation = R.translation || null;
    meta.analysis = { features: R.nFeat, ms: R.ms };
  }
  if (anaErr) meta.analysisError = anaErr;
  addSubjectGeometry(meta.subject, o.isRef ? set.refTap : null, W, H);
  if (o.reuse) {   // 別の組の基準写真をそのまま使った（画像は同じもの）
    const rm = o.reuse.meta;
    if (rm.camera) meta.camera = rm.camera;
    if (rm.color) meta.color = rm.color;
    meta.refReusedFrom = { setId: o.reuse.setId, shotId: o.reuse.shotId, file: rm.file, note: '同じシーンの別の組の基準写真と同じ画像。被写体の枠だけ違う' };
  }
  const thumb = document.createElement('canvas'); thumb.width = 120; thumb.height = 160; thumb.getContext('2d').drawImage(mid, 0, 0, 120, 160);
  return { id, setId: set.id, name, meta, blob, extras: [], mid, thumbURL: thumb.toDataURL('image/jpeg', .7) };
}
// 被写体の位置を元画像の正規化座標（0〜1、左上原点）と画素でも残し、変換を両向き・両座標系で書く
function addSubjectGeometry(sub, tap, W, H) {
  const AW = st.AW, AH = st.AH, n = p => [r2(p[0] / AW, 5), r2(p[1] / AH, 5)];
  sub.boxNorm = [r2(sub.box[0] / AW, 5), r2(sub.box[1] / AH, 5), r2(sub.box[2] / AW, 5), r2(sub.box[3] / AH, 5)];
  if (tap) sub.tapNorm = n(tap);
  const M = r2sOf(sub);
  if (!sub.found || !M) return;
  const rb = st.set.refBox;
  sub.refToShot = roundM(M);
  sub.shotToRef = roundM(invSim(M));
  // 解析画像と元画像は縦横同じ倍率（analysisToImage）。違うときは Px の変換は近似
  const k = W / AW;
  sub.refToShotPx = roundM(M, k);
  sub.shotToRefPx = roundM(invSim(M), k);
  sub.transformDef = TRANSFORM_DEF;
  sub.scale = r2(Math.hypot(M.a, M.b), 4); sub.rotationDeg = r2(Math.atan2(M.b, M.a) * 180 / Math.PI, 3);
  const cs = sub.corners || quadOf(M, rb);
  sub.cornersNorm = cs.map(n);
  sub.centerNorm = n(applyM(M, boxC(rb)));
  if (st.set.refTap) sub.tapInShotNorm = n(applyM(M, st.set.refTap));
  delete sub.toRef;
}
// カメラの制御：使えるもの（capabilities）、要求したもの、実際の値（getSettings）
const CAM_KEYS = ['whiteBalanceMode', 'colorTemperature', 'exposureMode', 'exposureCompensation', 'exposureTime', 'iso', 'focusMode', 'focusDistance', 'zoom', 'torch'];
function cameraRecord(settings) {
  const caps = st.caps || {}, out = { capabilities: {}, requested: { ...(st.camReq || {}) }, settings: {}, notAvailable: [] };
  for (const k of CAM_KEYS) {
    if (caps[k] !== undefined) out.capabilities[k] = caps[k]; else out.notAvailable.push(k);
    if (settings && settings[k] !== undefined) out.settings[k] = settings[k];
  }
  out.wbLock = st.wbLock || null;
  return out;
}
const bboxOf = cs => { const xs = cs.map(p => p[0]), ys = cs.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };

async function shootShot() {
  const lens = st.lens, ms = +$('optBurst').value;
  busy('撮影中…動かさないで');
  const cap = await burstCapture(ms, curSubjectBox());
  busy('処理中'); updateShutter();
  const g = grayFrom(cap.canvas, 0, 0, cap.canvas.width, cap.canvas.height);
  const gMain = g.slice();
  const res = await work('frame', { gray: g.buffer, w: st.AW, h: st.AH, crop: subjCrop() }, [g.buffer]);
  const fmt = optFmt();
  const blob = await toBlob(cap.canvas, fmt);
  const mid = makeMid(cap.canvas);
  const dev = st.devMap[LENSES[lens].dev];
  const shot = await buildShot(cap, blob, fmt, mid, { res, device: dev, hwZoom: st.hwZoom, softZoom: st.softZoom });
  const box = shot.meta.subject.box;
  releaseCanvas(cap.canvas);
  // 追加の撮影（2x の写真処理・切り出し）
  const wantPhoto = 'ImageCapture' in window && ((lens === '2x' && $('opt2xPhoto').checked) || (lens !== '2x' && $('optAllPhoto').checked));
  if (wantPhoto) {
    busy('takePhoto 撮影中…動かさないで');
    try { shot.extras.push(await extraTakePhoto(shot, gMain, box)); } catch (e) { shot.extras.push({ meta: { variant: 'takePhoto', error: logErr('takePhoto', e) } }); }
  }
  if (lens === '2x' && $('opt2xCrop').checked && st.softZoom === 1) {
    busy('1x 切り出しを撮影中…動かさないで');
    try { shot.extras.push(await extraCrop(shot, gMain, box, ms)); } catch (e) { shot.extras.push({ meta: { variant: 'crop1x', error: logErr('crop', e) } }); }
  }
  shot.meta.extras = shot.extras.map(x => x.meta);
  const saved = await addShot(shot);
  await updateBg(); await updateTemplate();
  const m = shot.meta;
  if (saved) toast(`${lens} を保存（${shot.name}）\n` +
    (m.subject.found ? `大きさ ×${m.subject.scale} 位置 ${(Math.hypot(...m.subject.moveOnScreen) * 100).toFixed(1)}%` : '被写体の対応が取れませんでした') +
    (m.background && m.background.available ? `\n遠景 向き ${m.background.turnDeg.join(', ')}°` : '') +
    (m.extras.length ? '\n' + m.extras.map(x => x.error ? `${x.variant}: 失敗` : `${x.variant}: ${x.vsMain && x.vsMain.scale != null ? '倍率×' + x.vsMain.scale : '本番と対応なし'} 鮮明度 ${x.sharpness && x.sharpness.subject256} ${x.resolution.join('×')}`).join('\n') : ''), 2000);
}
async function compareToMain(srcCanvas, gMain, box, variant) {
  const g = grayFrom(srcCanvas, 0, 0, srcCanvas.width, srcCanvas.height);
  const m = await work('pair', { src: g.buffer, sw: st.AW, sh: st.AH, dst: gMain.slice().buffer, dw: st.AW, dh: st.AH });
  const out = { variant, resolution: [srcCanvas.width, srcCanvas.height] };
  if (m.ok) {
    out.vsMain = { scale: r2(m.s, 4), rotationDeg: r2(m.theta, 2), shiftAtCenter: [r2((applyM(m, [st.AW / 2, st.AH / 2])[0] - st.AW / 2) / st.AW, 4), r2((applyM(m, [st.AW / 2, st.AH / 2])[1] - st.AH / 2) / st.AW, 4)], inliers: m.inliers, note: 'この画像の点 → 本番画像の点の相似変換。scale=1 なら同じ画角' };
    const c = [[box[0], box[1]], [box[2], box[3]]].map(p => invM(m, p));
    const fx = srcCanvas.width / st.AW, fy = srcCanvas.height / st.AH;
    const x0 = Math.min(c[0][0], c[1][0]) * fx, y0 = Math.min(c[0][1], c[1][1]) * fy, x1 = Math.max(c[0][0], c[1][0]) * fx, y1 = Math.max(c[0][1], c[1][1]) * fy;
    out.sharpness = { subject256: r2(lapVar(srcCanvas, x0, y0, x1 - x0, y1 - y0), 2) };
  } else {
    out.vsMain = { ok: false, inliers: m.inliers };
    out.sharpness = { subject256: r2(lapVar(srcCanvas, ...[box[0], box[1], box[2] - box[0], box[3] - box[1]].map((v, i) => v * (i % 2 ? srcCanvas.height / st.AH : srcCanvas.width / st.AW))), 2), note: '対応が取れないため本番と同じ位置で測定' };
  }
  return out;
}
async function extraTakePhoto(shot, gMain, box) {
  const t0 = performance.now(), sens0 = sensorSnapshot();
  const ic = new ImageCapture(st.track);
  const blob = await ic.takePhoto();
  const ms = Math.round(performance.now() - t0);
  const bmp = await createImageBitmap(blob);
  const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0); bmp.close && bmp.close();
  const meta = await compareToMain(cv, gMain, box, 'takePhoto');
  releaseCanvas(cv);
  Object.assign(meta, { file: `${shot.name}_takePhoto.${blob.type.includes('png') ? 'png' : 'jpg'}`, format: blob.type, bytes: blob.size, takeMs: ms, sensorsBefore: sens0, sensorsAfter: sensorSnapshot(), trackSettings: st.track.getSettings() });
  return { meta, blob };
}
async function extraCrop(shot, gMain, box, ms) {
  await setZoom(2, true); // ハードのズームを 1 に戻し、ソフトで 2 倍に切り出す
  await sleep(350);
  const cap = await burstCapture(Math.min(ms, 600), box);
  const meta = await compareToMain(cap.canvas, gMain, box, 'crop1x');
  const fmt = optFmt();
  const blob = await toBlob(cap.canvas, fmt);
  Object.assign(meta, { file: `${shot.name}_crop1x.${extOf(fmt)}`, format: blob.type, bytes: blob.size, sensors: cap.best.sensors, burst: { frames: cap.frames.length, bestIndex: cap.best.i, bestGyro: cap.best.gyro }, note: '1x の映像（ズームなし）の中央を半分の大きさで切り出したもの。拡大はしていない' });
  releaseCanvas(cap.canvas);
  await setZoom(LENSES[st.lens].zoom);
  return { meta, blob };
}

// ---------- 組 ----------
function setRecord() {
  const s = st.set;
  return { id: s.id, created: s.created, refLens: s.refLens, refBox: s.refBox, refTap: s.refTap, refDist: s.refDist, refDistSource: s.refDistSource, annotation: s.annotation || {}, scene: s.scene || { sceneId: s.id }, yawAnchor: s.yawAnchor || null, refShotId: s.refShotId, AW: s.AW, AH: s.AH, exportedAt: s.exportedAt, exportedShots: s.exportedShots, selection: s.selection, selectionAt: s.selectionAt, calib: st.calib, app: VERSION, userAgent: navigator.userAgent };
}
async function addShot(shot) {
  st.set.shots.push(shot);
  const saved = await idb('shots', 'readwrite', o => o.put({ id: shot.id, setId: shot.setId, name: shot.name, meta: shot.meta, blob: shot.blob, extras: shot.extras.map(x => ({ meta: x.meta, blob: x.blob })), thumbURL: shot.thumbURL })).then(() => true, e => { toastErr('写真を端末に保存できませんでした。空き容量を確かめ、「組」から ZIP を保存してください', logErr('idb put', e)); return false; });
  renderLensBar();
  return saved;
}
// 遠景の比較に使う画像：今のレンズより広角で、焦点比がいちばん近い撮影済み画像
async function updateBg() {
  st.bg = null;
  if (!st.set || !st.ref || !st.lens) { await work('setBg', { gray: null }); return; }
  const rc = rOf(st.lens);
  const cands = st.set.shots.filter(s => Math.abs(Math.log(rOf(s.meta.lens) / rc)) > 0.05 && s.mid);
  let pick = cands.filter(s => rOf(s.meta.lens) < rc).sort((a, b) => rOf(b.meta.lens) - rOf(a.meta.lens))[0];
  if (!pick) pick = cands.sort((a, b) => rOf(a.meta.lens) - rOf(b.meta.lens))[0];
  if (!pick) { await work('setBg', { gray: null }); return; }
  const k = rc / rOf(pick.meta.lens);
  const P = predictGray(pick.mid, k, oOf(pick.meta.lens), oOf(st.lens));
  const sb = pick.meta.subject.box, c0 = P.T([sb[0], sb[1]]), c1 = P.T([sb[2], sb[3]]);
  const ex = [[c0[0] - (c1[0] - c0[0]) * .15, c0[1] - (c1[1] - c0[1]) * .15, c1[0] + (c1[0] - c0[0]) * .15, c1[1] + (c1[1] - c0[1]) * .15]];
  const r = await work('setBg', { gray: P.gray.buffer, w: st.AW, h: st.AH, valid: P.valid, exclude: ex }, [P.gray.buffer]);
  st.bg = { shotId: pick.id, k, n: r.n };
}

// ---------- 組パネル ----------
$('btnSet').onclick = () => { renderSetPanel(); $('setPanel').hidden = false; };
$('btnMenu').onclick = () => { renderPlan(); renderCalib(); $('menuPanel').hidden = false; };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { $(b.dataset.close).hidden = true; });
function fmtShot(m) {
  const p = [];
  if (m.isRef) p.push('<span class="ok">基準</span>');
  if (m.isRef) {}
  else if (m.subject && m.subject.found) p.push(`大きさ×${m.subject.scale} 位置${(Math.hypot(...m.subject.moveOnScreen) * 100).toFixed(1)}%`);
  else if (!m.isRef) p.push('<span class="bad">被写体の対応なし</span>');
  if (m.distance) p.push(`推定${m.distance.estimate_m}m/目標${m.distance.target_m}m`);
  if (m.pose) p.push(`向き差 左右${m.pose.yawDiff ?? '不明'}° 上下${m.pose.pitchDiff}° 傾き${m.pose.rollDiff}°`);
  if (m.translation && m.translation.fromSensors) { const t = m.translation.fromSensors, v = t.m || t.ratio; p.push(`平行移動 右${v[0] ?? '?'} 下${v[1]}${t.m ? 'm' : '(比)'}`); }
  if (m.background) p.push(m.background.available ? `遠景 ${m.background.turnDeg.join(',')}°` : '遠景 判定不可');
  p.push(`鮮明度 ${m.sharpness.subject256} 回転 ${m.burst.bestGyro}°/s`);
  if (m.extras && m.extras.length) p.push(m.extras.map(x => `${x.variant}${x.error ? ' 失敗' : ` ${x.vsMain && x.vsMain.scale != null ? '×' + x.vsMain.scale : '対応なし'} 鮮明度${x.sharpness && x.sharpness.subject256}`}`).join(' / '));
  return p.join('<br>');
}
function renderSetPanel() {
  const s = st.set;
  $('curSetInfo').textContent = s ? `${s.id}  基準 ${s.refLens}  距離 ${s.refDist ?? '未入力'} m  ${s.shots.length} 枚` : 'まだ組がありません（基準を撮ると始まります）';
  const list = $('shotList'); list.innerHTML = '';
  if (s) for (const sh of s.shots) {
    const d = document.createElement('div'); d.className = 'shot';
    d.innerHTML = `<img src="${sh.thumbURL}"><div class="info"><b>${sh.meta.lens}</b> ${sh.name}<br>${fmtShot(sh.meta)}</div>`;
    d.querySelector('img').onclick = () => openViewer(setRecord(), s.shots, sh.id);
    if (!sh.meta.isRef) {
      const del = document.createElement('button'); del.textContent = '削除';
      del.onclick = async () => { if (!confirm(`${sh.name} を削除しますか？`)) return; await st.shootP; s.shots = s.shots.filter(x => x !== sh); await idbDel('shots', sh.id); await updateBg(); await updateTemplate(); renderSetPanel(); renderLensBar(); };
      d.appendChild(del);
    }
    list.appendChild(d);
  }
  $('btnZip').disabled = $('btnZipShare').disabled = $('btnView').disabled = $('btnReuse').disabled = !s || !s.shots.length;
  $('btnReselect2').hidden = !(s && s.shots.length === 1 && st.phase === 'guide');
  renderAnnotation();
  if (s) $('curSetInfo').innerHTML = `${$('curSetInfo').innerHTML}<br>${zipName(s.id)} ・ ${exportNote(s, s.shots.length)}`;
  renderPastSets();
}
const zipName = id => `dolly_${id}.zip`;
function fmtStamp(iso) { const d = new Date(iso); return isNaN(d) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function exportNote(s, n) {
  if (!s.exportedAt) return '<span class="warn">ZIP 未作成</span>';
  const more = s.exportedShots != null && n > s.exportedShots;
  const resel = s.selectionAt && s.selectionAt > s.exportedAt;
  return `<span class="${more || resel ? 'warn' : 'ok'}">ZIP 作成 ${fmtStamp(s.exportedAt)}（${s.exportedShots ?? '?'} 枚）${more ? ' ・ その後に追加あり' : ''}${resel ? ' ・ その後に選択を変更' : ''}</span>`;
}
function lensSummary(shots) {
  return ORDER.filter(k => shots.some(x => x.meta.lens === k)).join(' ');
}
async function renderPastSets() {
  const box = $('pastSets');
  let sets = [];
  try { sets = await idbAll('sets'); } catch (e) { box.textContent = '読めません: ' + e.message; return; }
  sets.sort((a, b) => b.id.localeCompare(a.id));
  box.innerHTML = sets.length ? '' : '<div class="note">なし</div>';
  const sceneCount = {};
  for (const s of sets) { const k = (s.scene && s.scene.sceneId) || s.id; sceneCount[k] = (sceneCount[k] || 0) + 1; }
  for (const s of sets) {
    const shots = await idbShotsOf(s.id);
    const sid = (s.scene && s.scene.sceneId) || s.id;
    const ref = shots.find(x => x.id === s.refShotId) || shots.find(x => x.meta.isRef) || shots[0];
    const d = document.createElement('div'); d.className = 'setRow';
    d.innerHTML = `${ref && ref.thumbURL ? `<img src="${ref.thumbURL}">` : '<img>'}<div class="info"><b>${fmtStamp(s.created)}</b>${st.set && st.set.id === s.id ? ' <span class="ok">使用中</span>' : ''}<br>${zipName(s.id)}${sceneCount[sid] > 1 ? `<br><span class="acc">シーン ${sid}（${sceneCount[sid]} 組）${s.scene && s.scene.refSourceSetId ? ' ・ 基準を共有' : ' ・ 最初の組'}</span>` : ''}<br>${shots.length} 枚 ・ ${lensSummary(shots) || '-'}<br>${exportNote(s, shots.length)}</div>`;
    d.querySelector('img').onclick = () => openViewer(s, shots);
    const bt = document.createElement('div'); bt.className = 'btns';
    const bv = document.createElement('button'); bv.textContent = '確認'; bv.onclick = () => openViewer(s, shots);
    const bz = document.createElement('button'); bz.textContent = 'ZIP'; bz.onclick = () => downloadZip(s, shots.map(dbShot => ({ ...dbShot })), false);
    const br = document.createElement('button'); br.textContent = '続ける'; br.onclick = () => resumeSet(s, shots);
    const bo = document.createElement('button'); bo.textContent = '別の被写体'; bo.onclick = () => startReuse(s, shots);
    const bd = document.createElement('button'); bd.textContent = '削除'; bd.className = 'del';
    bd.onclick = async () => {
      if (!confirm(`${fmtStamp(s.created)} の組（${zipName(s.id)}、${shots.length} 枚）を端末から削除しますか？${s.exportedAt ? '' : '\nまだ ZIP を作っていません。'}`)) return;
      for (const x of shots) await idbDel('shots', x.id);
      await idbDel('sets', s.id);
      if (st.set && st.set.id === s.id) newSet();
      renderSetPanel();
    };
    bt.append(bv, bz, br, bo, bd); d.appendChild(bt); box.appendChild(d);
  }
}
function deviceInfo() {
  const ua = navigator.userAgent, m = ua.match(/OS (\d+)_(\d+)(?:_(\d+))? like Mac OS X/);
  return {
    model: ($('devModel').value || '').trim() || null, modelSource: 'user-entered',
    iosVersion: m ? [m[1], m[2], m[3]].filter(Boolean).join('.') : null, iosVersionSource: 'userAgent',
    browser: /CriOS\/([\d.]+)/.test(ua) ? 'Chrome ' + RegExp.$1 : /Version\/([\d.]+).*Safari/.test(ua) ? 'Safari ' + RegExp.$1 : null,
    standalone: !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches),
    userAgent: ua, screen: [screen.width, screen.height], devicePixelRatio: devicePixelRatio,
    app: VERSION, schemaVersion: SCHEMA,
  };
}
// 組の情報
const ANN = { annMemo: 'memo', annEnv: 'environment', annPeople: 'people', annConsent: 'consent', annRating: 'selfRating', annDist: 'distanceMeasured_m' };
function renderAnnotation() {
  const s = st.set, a = (s && s.annotation) || {};
  $('annSec').style.opacity = s ? 1 : .4;
  for (const [id, k] of Object.entries(ANN)) { $(id).disabled = !s; $(id).value = a[k] ?? ''; }
  $('annNote').textContent = s ? `基準の距離 ${s.refDist ?? '未入力'} m（${({ 'plan-suggestion': '距離の目安から自動で入った値', 'user-entered': '撮影前に入力した値' })[s.refDistSource] || '入力元不明'}）。実測した値は上の欄へ。` : '組を始めると入力できます';
}
for (const [id, k] of Object.entries(ANN)) $(id).onchange = async () => {
  const s = st.set; if (!s) return;
  let v = $(id).value;
  if (id === 'annDist') v = parseFloat(v) > 0 ? parseFloat(v) : null;
  else if (v === '') v = null;
  s.annotation = { ...(s.annotation || {}), [k]: v, updatedAt: new Date().toISOString() };
  if (id === 'annPeople' && v === 'no' && !s.annotation.consent) { s.annotation.consent = 'not-applicable'; $('annConsent').value = 'not-applicable'; }
  try {
    const rec = await idb('sets', 'readonly', x => x.get(s.id));
    if (rec) { rec.annotation = s.annotation; await idbPut('sets', rec); }
  } catch (e) { logErr('annotation', e); }
};
$('devModel').value = localStorage.getItem('dollyguide.model') || 'iPhone 17 Pro';
$('devModel').onchange = () => localStorage.setItem('dollyguide.model', $('devModel').value.trim());
$('optWbLock').checked = localStorage.getItem('dollyguide.wblock') !== '0';
$('optWbLock').onchange = async () => { localStorage.setItem('dollyguide.wblock', $('optWbLock').checked ? '1' : '0'); if (st.track) { busy('ホワイトバランス'); await lockWb(); busy(); } };

// 倍率ごとに使う1枚。画像確認で選んだもの、選んでいない倍率はいちばん新しいもの
function selectionOf(setRec, shots) {
  const groups = {};
  for (const x of shots.slice().sort((a, b) => a.meta.index - b.meta.index)) (groups[x.meta.lens] = groups[x.meta.lens] || []).push(x);
  const lenses = {}, sel = setRec.selection || {};
  for (const k of ORDER) {
    const g = groups[k]; if (!g) continue;
    let i = g.findIndex(x => x.id === sel[k]), source = 'user';
    if (i < 0) { i = g.length - 1; source = 'default-latest'; }
    const x = g[i];
    lenses[k] = { shotId: x.id, file: x.meta.file, name: x.name, take: `v${i + 1}`, takes: g.length, takeFiles: g.map(y => y.meta.file), source };
  }
  return {
    note: '倍率ごとに使う1枚。source=user は画像確認で選んだもの、default-latest は選んでいないのでいちばん新しいもの。vN はその倍率の中で撮った順',
    chosenAt: setRec.selectionAt || null,
    sequence: ORDER.filter(k => lenses[k]).map(k => lenses[k].file),
    lenses,
  };
}
async function buildZip(setRec, shots) {
  const files = [], dir = setRec.id + '/';
  const all = [], sel = selectionOf(setRec, shots), chosen = new Set(Object.values(sel.lenses).map(v => v.shotId));
  for (const sh of shots) {
    const L = sel.lenses[sh.meta.lens];
    const m0 = { ...sh.meta };
    if (!m0.schemaVersion) {   // v7 までの写真：toRef の名前を直して出す（値は基準→この写真）
      m0.schemaVersion = 1;
      if (m0.subject && m0.subject.toRef) { m0.subject = { ...m0.subject, refToShot: m0.subject.toRef, toRefNote: 'schemaVersion 1 の toRef は名前と逆で、実際は基準写真の点 → この写真の点（refToShot と同じ値）' }; }
    }
    const m = { ...m0, selection: { selected: chosen.has(sh.id), take: L ? `v${L.takeFiles.indexOf(sh.meta.file) + 1}` : null, takes: L ? L.takes : 1, source: L ? L.source : null } };
    files.push({ name: dir + sh.meta.file, data: sh.blob });
    files.push({ name: dir + sh.name + '.json', data: JSON.stringify(m, null, 1) });
    for (const x of sh.extras || []) if (x.blob) files.push({ name: dir + x.meta.file, data: x.blob });
    all.push(m);
  }
  const { exportedAt, exportedShots, selection, selectionAt, calib, annotation, userAgent, ...setOut } = setRec;
  if (setOut.refTap && setOut.AW) setOut.refTapNorm = [r2(setOut.refTap[0] / setOut.AW, 5), r2(setOut.refTap[1] / setOut.AH, 5)];
  if (setOut.refBox && setOut.AW) setOut.refBoxNorm = [setOut.refBox[0] / setOut.AW, setOut.refBox[1] / setOut.AH, setOut.refBox[2] / setOut.AW, setOut.refBox[3] / setOut.AH].map(v => r2(v, 5));
  const selected = Object.fromEntries(Object.entries(sel.lenses).map(([k, v]) => [k, v.file]));
  const dev = deviceInfo();
  files.unshift(
    { name: dir + 'README.md', data: README_MD },
    { name: dir + 'calibration.json', data: JSON.stringify({ schemaVersion: SCHEMA, calibrated: !!calib, calibration: calib || null, nominal: Object.fromEntries(ORDER.map(k => [k, r2(LENSES[k].nominal, 5)])), note: calib ? '各レンズの 1x に対する焦点距離の比（r）と光軸のずれ（o、画像の幅を1）。この組を書き出した時点の値' : 'キャリブレーション未実施。写真の focalRatioToWide は公称値' }, null, 1) },
    { name: dir + 'set.json', data: JSON.stringify({ schemaVersion: SCHEMA, app: VERSION, set: setOut, annotation: annotation || {}, device: dev, exportDeviceNote: 'device は ZIP を書き出した時点の端末の情報', selected, selection: sel, shots: all, errors, exportedAt: new Date().toISOString() }, null, 1) },
  );
  return ZipStore.build(files);
}
async function downloadZip(setRec, shots, share) {
  $('zipMsg').textContent = 'ZIP を作成中…';
  try {
    const zip = await buildZip(setRec, shots), name = zipName(setRec.id);
    $('zipMsg').textContent = `${name}（${(zip.size / 1e6).toFixed(1)} MB）`;
    if (share) {
      const file = new File([zip], name, { type: 'application/zip' });
      await navigator.share({ files: [file] });
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(zip); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }
    await markExported(setRec.id, shots.length);
    toast(`${name} を作りました（${shots.length} 枚）`);
    if (!$('setPanel').hidden) renderSetPanel();
  } catch (e) { if (e.name !== 'AbortError') $('zipMsg').textContent = logErr('zip', e); }
}
async function saveSelection(setRec, lens, shotId) {
  const at = new Date().toISOString();
  const apply = r => { r.selection = { ...(r.selection || {}), [lens]: shotId }; r.selectionAt = at; };
  apply(setRec);
  if (st.set && st.set.id === setRec.id) apply(st.set);
  try {
    const rec = await idb('sets', 'readonly', s => s.get(setRec.id));
    if (rec) { apply(rec); await idbPut('sets', rec); }
  } catch (e) { logErr('saveSelection', e); }
}
async function markExported(id, n) {
  const at = new Date().toISOString();
  if (st.set && st.set.id === id) { st.set.exportedAt = at; st.set.exportedShots = n; }
  try {
    const rec = await idb('sets', 'readonly', s => s.get(id));
    if (rec) { rec.exportedAt = at; rec.exportedShots = n; await idbPut('sets', rec); }
  } catch (e) { logErr('markExported', e); }
}
$('btnZip').onclick = () => st.set && downloadZip(setRecord(), st.set.shots, false);
$('btnZipShare').onclick = () => st.set && downloadZip(setRecord(), st.set.shots, true);
$('btnNewSet').onclick = async () => { if (st.set && !confirm('新しい組を始めますか？（今の組は端末に保存されたままです）')) return; await st.shootP; newSet(); $('setPanel').hidden = true; };
function newSet() {
  clearPending();
  st.set = null; st.ref = null; st.last = null; st.lastRes = null; st.bg = null;
  work('setBg', { gray: null }); work('setRef', { slot: 'ref0', gray: null }); resetSmooth();
  st.phase = 'noref'; $('refDist').value = '';
  updateShutter(); renderLensBar();
}
async function resumeSet(s, shots) {
  if (st.phase === 'start') { toast('先に開始してください'); return; }
  await st.shootP; clearPending();
  busy('組を読み込み中');
  try {
    shots.sort((a, b) => a.meta.index - b.meta.index);
    st.set = { id: s.id, created: s.created, refLens: s.refLens, refBox: s.refBox, refTap: s.refTap, refDist: s.refDist, refDistSource: s.refDistSource, annotation: s.annotation || {}, scene: s.scene || { sceneId: s.id }, yawAnchor: s.yawAnchor || null, refShotId: s.refShotId, AW: s.AW, AH: s.AH, exportedAt: s.exportedAt, exportedShots: s.exportedShots, selection: s.selection, selectionAt: s.selectionAt, shots: [] };
    for (const x of shots) {
      const bmp = await createImageBitmap(x.blob);
      const mid = document.createElement('canvas'); mid.width = s.AW * 2.25; mid.height = s.AH * 2.25;
      mid.getContext('2d').drawImage(bmp, 0, 0, mid.width, mid.height); bmp.close && bmp.close();
      st.set.shots.push({ id: x.id, setId: x.setId, name: x.name, meta: x.meta, blob: x.blob, extras: x.extras || [], mid, thumbURL: x.thumbURL });
    }
    const ref = st.set.shots.find(x => x.id === s.refShotId) || st.set.shots[0];
    st.AW = s.AW; st.AH = s.AH;
    await setReference(ref);
    st.phase = 'guide';
    await updateBg(); await updateTemplate();
    $('setPanel').hidden = true;
    toast(`${s.id} を続けます`);
  } catch (e) { toastErr('組を読み込めませんでした', logErr('resume', e)); }
  busy(); updateShutter(); renderLensBar();
}

// ---------- 画像確認 ----------
// 撮った画像を焦点距離の順に並べ、スライダーで切り替える（途中の位置では隣どうしを重ねて表示）
// 同じ倍率を何回か撮ったときは、倍率ごとにどれを並べるか選べる（v1, v2, …）
const vw = { shots: [], all: [], groups: {}, pick: {}, ref: null, set: null, cache: new Map(), pos: 0, showRef: false, token: 0 };
const vcv = $('vCanvas');
$('btnYaw').onclick = anchorYaw;
$('btnReuse').onclick = () => st.set && startReuse(setRecord(), st.set.shots);
$('btnView').onclick = () => st.set && openViewer(setRecord(), st.set.shots);
async function openViewer(setRec, shots, startId) {
  closeViewer();
  const all = shots.slice().sort((a, b) => ORDER.indexOf(a.meta.lens) - ORDER.indexOf(b.meta.lens) || a.meta.index - b.meta.index);
  if (!all.length) return;
  const token = ++vw.token;
  vw.set = setRec; vw.all = all; vw.pos = 0; vw.groups = {}; vw.pick = {};
  for (const x of all) (vw.groups[x.meta.lens] = vw.groups[x.meta.lens] || []).push(x);
  const saved = setRec.selection || {};
  for (const k in vw.groups) {   // 前に選んだもの。なければいちばん新しいもの
    const i = vw.groups[k].findIndex(x => x.id === saved[k]);
    vw.pick[k] = i >= 0 ? i : vw.groups[k].length - 1;
  }
  vw.ref = all.find(x => x.id === setRec.refShotId) || all.find(x => x.meta.isRef) || null;
  $('vSquare').checked = $('optSquare').checked;
  $('viewer').hidden = false; vz.s = 1; vz.x = vz.y = 0;
  const from = startId && all.find(x => x.id === startId);
  if (from) vw.pick[from.meta.lens] = vw.groups[from.meta.lens].indexOf(from);
  applyPick();
  if (from) setVPos(vw.shots.indexOf(from));
  // 今並んでいるものを先に、残りの撮り直し分を後で読み込む
  const order = [...vw.shots, ...all.filter(x => !vw.shots.includes(x))];
  for (let i = 0; i < order.length; i++) {
    const x = order[i];
    if (vw.cache.has(x.id)) continue;
    if (i < vw.shots.length) $('vTitle').textContent = `読み込み中 ${i + 1}/${vw.shots.length}`;
    let c = null;
    try {
      const bmp = await createImageBitmap(x.blob);
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
    } catch (e) { logErr('viewer decode', e); }
    if (vw.token !== token) { c0close(c); return; }   // 読み込み中に閉じた
    vw.cache.set(x.id, c);
    drawViewer();
  }
}
function takeLabel(x) {
  const g = vw.groups[x.meta.lens] || [x];
  return x.meta.isRef ? '基準' : g.length > 1 ? `v${g.indexOf(x) + 1}` : '';
}
function applyPick() {
  vw.shots = ORDER.filter(k => vw.groups[k]).map(k => vw.groups[k][vw.pick[k]]);
  const sl = $('vSlider'); sl.max = Math.max(0, vw.shots.length - 1);
  vw.pos = Math.min(vw.pos, vw.shots.length - 1); sl.value = vw.pos;
  $('vTicks').innerHTML = vw.shots.map(x => `<span>${x.meta.lens}${takeLabel(x) ? ' ' + takeLabel(x) : ''}</span>`).join('');
  [...$('vTicks').children].forEach((e, i) => { e.onclick = () => setVPos(i); });
  const box = $('vTakes'); box.innerHTML = '';
  for (const k of ORDER) {
    const g = vw.groups[k]; if (!g || g.length < 2) continue;
    const row = document.createElement('div'); row.className = 'takeRow';
    row.innerHTML = `<span class="k">${k}</span>`;
    g.forEach((x, i) => {
      const b = document.createElement('button'); b.textContent = takeLabel(x);
      if (i === vw.pick[k]) b.className = 'on';
      b.onclick = () => {
        vw.pick[k] = i; vw.pos = vw.shots.findIndex(y => y.meta.lens === k); applyPick();
        if (vw.set) saveSelection(vw.set, k, x.id).then(() => { if (!$('setPanel').hidden) renderSetPanel(); });
        toast(`${k} は ${takeLabel(x)} を使う（ZIP に記録します）`, 1500);
      };
      row.appendChild(b);
    });
    box.appendChild(row);
  }
  if (box.childElementCount) box.insertAdjacentHTML('beforeend', '<div class="note" style="flex-basis:100%">押したものを使う1枚として ZIP の set.json に記録します（選んでいない倍率はいちばん新しいもの）</div>');
  drawViewer();
}
function c0close(c) { if (c) c.width = c.height = 0; }
function closeViewer() {
  vw.token++;
  for (const c of vw.cache.values()) c0close(c);
  vw.cache = new Map(); vw.all = []; vw.shots = []; vw.groups = {}; vw.pick = {}; vw.ref = null; vw.set = null;
  $('viewer').hidden = true;
}
$('vClose').onclick = closeViewer;
$('vZip').onclick = () => vw.set && downloadZip(vw.set, vw.all.map(x => ({ ...x })).sort((a, b) => a.meta.index - b.meta.index), false);
$('vSlider').oninput = e => { vw.pos = +e.target.value; drawViewer(); };
$('vSlider').onchange = e => { vw.pos = Math.round(+e.target.value); e.target.value = vw.pos; drawViewer(); };
for (const id of ['vSquare', 'vGrid', 'vBox']) $(id).onchange = drawViewer;
const vRef = $('vRef');
vRef.onpointerdown = e => { e.preventDefault(); vw.showRef = true; drawViewer(); };
vRef.onpointerup = vRef.onpointerleave = vRef.onpointercancel = () => { if (vw.showRef) { vw.showRef = false; drawViewer(); } };
vRef.oncontextmenu = e => e.preventDefault();
// 写真アプリと同じ操作：左へ払うと次、2本指で拡大、拡大中は1本指で動かす、2回タップで拡大・元に戻す
const vz = { s: 1, x: 0, y: 0 }, vg = { ptrs: new Map(), mode: null, lastTap: 0 };
function setVPos(p) { vw.pos = Math.max(0, Math.min(vw.shots.length - 1, p)); $('vSlider').value = vw.pos; drawViewer(); }
const vPt = e => { const b = vcv.getBoundingClientRect(), r = devicePixelRatio || 1; return [(e.clientX - b.left - b.width / 2) * r, (e.clientY - b.top - b.height / 2) * r]; };
// 画面上の点 c を動かさずに倍率を変える
function vZoomAt(s, c, from) { const n = Math.max(1, Math.min(8, s)), q = n / from.s; vz.s = n; vz.x = c[0] - (c[0] - from.x) * q; vz.y = c[1] - (c[1] - from.y) * q; if (n === 1) vz.x = vz.y = 0; }
function vStart() {
  const P = [...vg.ptrs.values()];
  vg.z0 = { ...vz }; vg.p0 = P[0]; vg.pos0 = vw.pos; vg.moved = false;
  if (P.length >= 2) { vg.mode = 'pinch'; vg.d0 = Math.max(10, dist2(P[0], P[1])); vg.c0 = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2]; }
  else vg.mode = P.length ? (vz.s > 1 ? 'pan' : 'swipe') : null;
}
vcv.onpointerdown = e => { e.preventDefault(); try { vcv.setPointerCapture(e.pointerId); } catch (err) {} vg.ptrs.set(e.pointerId, vPt(e)); if (vg.ptrs.size > 1) vg.lastTap = 0; vStart(); };
vcv.onpointermove = e => {
  if (!vg.ptrs.has(e.pointerId)) return;
  vg.ptrs.set(e.pointerId, vPt(e));
  const P = [...vg.ptrs.values()], dx = P[0][0] - vg.p0[0], dy = P[0][1] - vg.p0[1];
  if (Math.hypot(dx, dy) > 8 * (devicePixelRatio || 1)) vg.moved = true;
  if (vg.mode === 'pinch' && P.length >= 2) {
    vg.moved = true;
    const c = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2];
    vZoomAt(vg.z0.s * dist2(P[0], P[1]) / vg.d0, vg.c0, vg.z0);
    if (vz.s > 1) { vz.x += c[0] - vg.c0[0]; vz.y += c[1] - vg.c0[1]; }
    drawViewer();
  } else if (vg.mode === 'pan') { vz.x = vg.z0.x + dx; vz.y = vg.z0.y + dy; drawViewer(); }
  else if (vg.mode === 'swipe' && vg.moved) setVPos(Math.max(vg.pos0 - 1, Math.min(vg.pos0 + 1, vg.pos0 - dx / (vcv.width * .6))));
};
vcv.onpointerup = vcv.onpointercancel = e => {
  const p = vg.ptrs.get(e.pointerId); if (!p) return;
  const mode = vg.mode, moved = vg.moved, dx = p[0] - vg.p0[0];
  vg.ptrs.delete(e.pointerId);
  if (mode === 'swipe' && moved) setVPos(Math.abs(dx) > vcv.width * .12 ? vg.pos0 - Math.sign(dx) : vg.pos0);
  if (!moved && mode !== 'pinch' && e.type === 'pointerup') {
    const now = performance.now();
    if (now - vg.lastTap < 320) { vg.lastTap = 0; vz.s > 1 ? (vz.s = 1, vz.x = vz.y = 0) : vZoomAt(3, p, { ...vz }); drawViewer(); }
    else vg.lastTap = now;
  }
  vStart();
};
window.addEventListener('resize', () => { if (!$('viewer').hidden) drawViewer(); });

function vShortInfo(m) {
  const p = [];
  if (m.isRef) p.push('<span class="ok">基準</span>');
  else if (m.subject && m.subject.found) {
    const sc = m.subject.scale, mv = Math.hypot(...(m.subject.moveOnScreen || [0, 0])) * 100;
    const c = (v, t) => v < t[0] ? 'ok' : v < t[1] ? 'warn' : 'bad';
    p.push(`大きさ <span class="${c(Math.abs(Math.log(sc)), TH.scale)}">×${sc}</span>`, `位置 <span class="${c(mv / 100, TH.pos)}">${mv.toFixed(1)}%</span>`);
  } else p.push('<span class="bad">被写体の対応なし</span>');
  if (m.pose) p.push(`向き差 左右${m.pose.yawDiff ?? '?'}° 上下${m.pose.pitchDiff}° 傾き${m.pose.rollDiff}°`);
  if (m.distance) p.push(`距離 推定${m.distance.estimate_m}m/目標${m.distance.target_m}m`);
  if (m.sharpness) p.push(`鮮明度 ${m.sharpness.subject256}`);
  return p.join(' ・ ');
}
function drawViewer() {
  if ($('viewer').hidden) return;
  const n = vw.shots.length; if (!n) return;
  const dpr = devicePixelRatio || 1, W = Math.round(vcv.clientWidth * dpr), H = Math.round(vcv.clientHeight * dpr);
  if (vcv.width !== W || vcv.height !== H) { vcv.width = W; vcv.height = H; }
  const g = vcv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const i0 = Math.floor(vw.pos), i1 = Math.min(n - 1, i0 + 1);
  let s0 = vw.shots[i0], s1 = vw.shots[i1], f = vw.pos - i0;
  if (vw.showRef && vw.ref) { s0 = s1 = vw.ref; f = 0; }
  const near = f < .5 ? s0 : s1, m = near.meta, tl = takeLabel(near);
  $('vTitle').textContent = `${m.lens}${tl ? ' ' + tl : ''}  ${near.name}${vw.showRef ? '（基準を表示中）' : ''}`;
  $('vInfo').innerHTML = vShortInfo(m);
  const base = vw.cache.get(s0.id); if (!base) return;
  // 表示する範囲（画像の画素）
  const iw = base.width, ih = base.height, sq = $('vSquare').checked;
  const sr = sq ? [(iw - Math.min(iw, ih)) / 2, (ih - Math.min(iw, ih)) / 2, Math.min(iw, ih), Math.min(iw, ih)] : [0, 0, iw, ih];
  const k = Math.min(W / sr[2], H / sr[3]) * vz.s, dw = sr[2] * k, dh = sr[3] * k;
  const lx = Math.max(0, (dw - W) / 2), ly = Math.max(0, (dh - H) / 2);   // 画像の外まで動かさない
  vz.x = Math.max(-lx, Math.min(lx, vz.x)); vz.y = Math.max(-ly, Math.min(ly, vz.y));
  const dx = (W - dw) / 2 + vz.x, dy = (H - dh) / 2 + vz.y;
  const put = (c, a) => { if (!c) return; g.globalAlpha = a; g.drawImage(c, sr[0] * c.width / iw, sr[1] * c.height / ih, sr[2] * c.width / iw, sr[3] * c.height / ih, dx, dy, dw, dh); };
  put(base, 1);
  if (f > 0.001 && s1 !== s0) put(vw.cache.get(s1.id), f);
  g.globalAlpha = 1;
  // 画像の座標 → 画面
  const toS = (x, y) => [dx + (x - sr[0]) * k, dy + (y - sr[1]) * k];
  if ($('vGrid').checked) {
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1 * dpr; g.beginPath();
    for (const t of [1 / 3, 2 / 3]) { g.moveTo(dx + dw * t, dy); g.lineTo(dx + dw * t, dy + dh); g.moveTo(dx, dy + dh * t); g.lineTo(dx + dw, dy + dh * t); }
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.beginPath(); const cx = dx + dw / 2, cy = dy + dh / 2, L = 10 * dpr;
    g.moveTo(cx - L, cy); g.lineTo(cx + L, cy); g.moveTo(cx, cy - L); g.lineTo(cx, cy + L); g.stroke();
  }
  if ($('vBox').checked && vw.set && vw.set.refBox && vw.set.AW) {
    const sx = iw / vw.set.AW, sy = ih / vw.set.AH, b = vw.set.refBox;
    const p0 = toS(b[0] * sx, b[1] * sy), p1 = toS(b[2] * sx, b[3] * sy);
    g.setLineDash([8 * dpr, 6 * dpr]); g.strokeStyle = '#6cf'; g.lineWidth = 2 * dpr;
    g.strokeRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); g.setLineDash([]);
  }
  if (!sq && $('optSquare').checked) {   // 正方形の外を暗く
    const s0 = Math.min(iw, ih), a = toS((iw - s0) / 2, (ih - s0) / 2), b = toS((iw + s0) / 2, (ih + s0) / 2);
    g.fillStyle = 'rgba(0,0,0,.5)';
    g.fillRect(dx, dy, dw, a[1] - dy); g.fillRect(dx, b[1], dw, dy + dh - b[1]);
    g.fillRect(dx, a[1], a[0] - dx, b[1] - a[1]); g.fillRect(b[0], a[1], dx + dw - b[0], b[1] - a[1]);
  }
}

// ---------- 距離の目安 ----------
function planZ() {
  let z = 0;
  for (const k of st.enabled) z = Math.max(z, minFocusOf(k) * 1.1 / rOf(k));
  return z;
}
function renderPlan() {
  const lc = $('lensCheck'); lc.innerHTML = '';
  for (const k of ORDER) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" ${st.enabled.includes(k) ? 'checked' : ''}> ${k}`;
    l.querySelector('input').onchange = e => {
      st.enabled = ORDER.filter(x => x === k ? e.target.checked : st.enabled.includes(x));
      localStorage.setItem('dollyguide.enabled', JSON.stringify(st.enabled));
      renderPlan(); renderLensBar();
    };
    lc.appendChild(l);
  }
  const z = planZ(), s = st.set;
  let h = '<table><tr><th>レンズ</th><th>焦点比</th><th>最短撮影</th><th>最低距離</th>' + (s && s.refDist ? '<th>この組の目標</th>' : '') + '</tr>';
  for (const k of ORDER) {
    if (!st.enabled.includes(k)) continue;
    h += `<tr><td>${k}</td><td>${rOf(k).toFixed(3)}${st.calib && st.calib.r[k] ? '' : '（名目）'}</td><td>${minFocusOf(k).toFixed(2)} m</td><td><b>${(z * rOf(k)).toFixed(2)} m</b></td>` +
      (s && s.refDist ? `<td>${(s.refDist * rOf(k) / rOf(s.refLens)).toFixed(2)} m${s.refDist * rOf(k) / rOf(s.refLens) < minFocusOf(k) ? ' <span class="bad">近すぎ</span>' : ''}</td>` : '') + '</tr>';
  }
  $('planTable').innerHTML = h + '</table>';
}

// ---------- キャリブレーション ----------
function renderCalib() {
  const c = st.calib;
  $('calibOut').textContent = c ? `保存済み（${c.time}）\n` + ORDER.map(k => `${k}: 焦点比 ${(c.r[k] ?? LENSES[k].nominal).toFixed(4)}  光軸 ${(c.o[k] || [0, 0]).map(v => (v * 100).toFixed(2) + '%').join(', ')}`).join('\n') + (c.detail ? '\n\n' + c.detail : '') : '未実施（名目値を使用中）\n' + ORDER.map(k => `${k}: ${LENSES[k].nominal.toFixed(4)}`).join('\n');
}
$('btnCalibReset').onclick = () => { if (!confirm('キャリブレーションを消して名目値に戻しますか？')) return; localStorage.removeItem('dollyguide.calib'); st.calib = null; renderCalib(); renderPlan(); updateBg(); updateTemplate(); };
$('btnCalib').onclick = async () => {
  if (st.phase === 'start') { toast('先に開始してください'); return; }
  const out = $('calibOut'), keepLens = st.lens;
  const keys = ORDER.filter(k => !(st.devMap[LENSES[k].dev] || {}).substitute || k === '1x' || k === '2x');
  $('btnCalib').disabled = true;
  const mids = {};
  try {
    for (const k of keys) {
      out.textContent = `${k} を撮影中…動かさないで`;
      await openLens(k); await sleep(900);
      const cap = await burstCapture(500, null);
      mids[k] = makeMid(cap.canvas); releaseCanvas(cap.canvas);
    }
    out.textContent = '対応づけ中…';
    const r = { '1x': 1 }, o = { '1x': [0, 0] }, lines = [], pairsOut = [];
    const pairs = [['0.5x', '1x'], ['1x', '2x'], ['2x', '4x']].filter(([a, b]) => mids[a] && mids[b]);
    let allOk = true;
    for (const [A, B] of pairs) {
      const q = rOf(B) / rOf(A);
      const P = predictGray(mids[A], q, [0, 0], [0, 0]);
      const gB = grayFrom(mids[B], 0, 0, mids[B].width, mids[B].height);
      const m = await work('pair', { src: gB.buffer, sw: st.AW, sh: st.AH, dst: P.gray.buffer, dw: st.AW, dh: st.AH, dstInclude: P.valid });
      if (!m.ok || m.inliers < 15) { allOk = false; lines.push(`${A}→${B}: 対応不足（${m.inliers}点）`); continue; }
      const c = [st.AW / 2, st.AH / 2], mc = applyM(m, c), tn = [(mc[0] - c[0]) / st.AW, (mc[1] - c[1]) / st.AW], s = m.s;
      if (A === '0.5x') { r[A] = s * r[B] / q; o[A] = [tn[0] / q, tn[1] / q]; }
      else { r[B] = q * r[A] / s; o[B] = [(q * o[A][0] - tn[0]) / s, (q * o[A][1] - tn[1]) / s]; }
      pairsOut.push({ from: B, to: A, nominalRatio: r2(q, 5), residualScale: r2(s, 5), rotationDeg: r2(m.theta, 3), inliers: m.inliers, matches: m.nMatch, centerShiftNorm: tn.map(v => r2(v, 5)) });
      lines.push(`${A}→${B}: 名目比 ${q.toFixed(4)} 残差倍率 ${s.toFixed(4)} 回転 ${m.theta.toFixed(2)}° 内点 ${m.inliers}/${m.nMatch}`);
    }
    if (!r['2x'] && mids['2x']) allOk = false;
    if (allOk) {
      st.calib = { r, o, time: new Date().toISOString(), detail: lines.join('\n'), pairs: pairsOut, device: deviceInfo(), method: '同じ位置から各レンズを0.5秒連写し、隣のレンズどうしを特徴点で対応づけた（解析画像 ' + st.AW + 'x' + st.AH + '）' };
      localStorage.setItem('dollyguide.calib', JSON.stringify(st.calib));
      renderCalib(); renderPlan();
      out.textContent += '\n\n保存しました。';
    } else out.textContent = '失敗（保存していません）\n' + lines.join('\n') + '\n\n遠くの模様の多い景色に向けて、動かさずにもう一度試してください。';
  } catch (e) { out.textContent = logErr('calib', e); }
  try { await openLens(keepLens); } catch (e) {}
  $('btnCalib').disabled = false; updateShutter();
};

// ---------- 開始 ----------
async function start() {
  const msg = [];
  const pm = typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission ? DeviceMotionEvent.requestPermission().catch(e => 'error ' + e) : Promise.resolve('not-needed');
  const po = typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission ? DeviceOrientationEvent.requestPermission().catch(e => 'error ' + e) : Promise.resolve('not-needed');
  const [a, b] = await Promise.all([pm, po]);
  if (a !== 'granted' && a !== 'not-needed') msg.push('モーションセンサーが許可されていません（傾きの表示ができません）');
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    s.getTracks().forEach(t => t.stop());
    findDevices(await navigator.mediaDevices.enumerateDevices());
    const first = st.enabled[0] || '1x';
    await openLens(first);
    st.phase = 'noref';
    $('startPanel').hidden = true;
    try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch (e) {}
    if (st.testMode) toast('実機のレンズ名が見つからないため、代用カメラで動いています', 4000);
  } catch (e) { msg.push('カメラ: ' + logErr('start', e)); }
  $('startMsg').textContent = msg.join('\n');
  updateShutter(); renderLensBar(); renderPlan();
  return st.phase !== 'start';
}
$('btnStart').onclick = start;
// アプリが閉じられても、前回の組の続きからすぐ撮れるようにする
(async () => {
  try {
    const last = (await idbAll('sets')).sort((a, b) => b.id.localeCompare(a.id))[0]; if (!last) return;
    const shots = await idbShotsOf(last.id); if (!shots.length) return;
    const ref = shots.find(x => x.id === last.refShotId) || shots[0], b = $('btnStartResume');
    b.innerHTML = `<img src="${ref.thumbURL}"><span>前回の組の続きから<br><small>${fmtStamp(last.created)} ・ ${shots.length} 枚 ・ ${lensSummary(shots)}</small></span>`;
    b.hidden = false;
    b.onclick = async () => { if (await start()) await resumeSet(last, shots); };
  } catch (e) { logErr('last set', e); }
})();
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && st.phase !== 'start' && st.lens && (!st.track || st.track.readyState !== 'live')) {
    try { stopStream(); await openLens(st.lens); } catch (e) { logErr('resume camera', e); }
    try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch (e) {}
  }
});

renderLensBar(); updateShutter(); renderPlan(); renderCalib();
requestAnimationFrame(loop);

$('optSquare').checked = localStorage.getItem('dollyguide.square') !== '0';
$('optSquare').onchange = e => localStorage.setItem('dollyguide.square', e.target.checked ? '1' : '0');

// ---------- 版の表示と、新しい版の確認 ----------
// 表示している版（このファイル）と、サーバーの version.json（キャッシュを使わずに取る）を比べる
document.querySelectorAll('.verTag').forEach(e => { e.textContent = VERSION.replace('DollyGuide ', ''); });
async function checkVersion() {
  const show = h => document.querySelectorAll('.verMsg').forEach(e => { e.innerHTML = h; });
  try {
    const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    const latest = (await r.json()).version;
    if (latest && latest !== VERSION) {
      show(`<span class="warn">いま開いているのは ${VERSION.replace('DollyGuide ', '')}、最新は ${latest.replace('DollyGuide ', '')} です。</span> <button class="btnReload">最新にする</button>`);
      document.querySelectorAll('.btnReload').forEach(b => { b.onclick = () => { location.replace(location.pathname + '?r=' + Date.now()); }; });
    } else show(`<span class="ok">${VERSION.replace('DollyGuide ', '')}（最新）</span>`);
  } catch (e) { show(`${VERSION.replace('DollyGuide ', '')}（最新か確かめられませんでした）`); }
}
checkVersion();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
// 古い版が残らないよう、ページとスクリプトを毎回サーバーに確かめる（sw.js）
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(e => logErr('sw', e));
// 重ねの表示（被写体だけ / 全体）は撮影者の選んだものを覚えておく
{ const v = localStorage.getItem('dollyguide.onionMode'); if (v === 'box' || v === 'full') $('onionMode').value = v; }
$('onionMode').addEventListener('change', () => localStorage.setItem('dollyguide.onionMode', $('onionMode').value));
// 画面で変えた設定は、開き直しても残す
function saveUi(id) { const e = $(id); localStorage.setItem('dollyguide.ui.' + id, e.type === 'checkbox' ? (e.checked ? '1' : '0') : e.value); }
for (const id of ['optFmt', 'optBurst', 'opt2xPhoto', 'opt2xCrop', 'optAllPhoto', 'onion', 'boxSize', 'vGrid', 'vBox']) {
  const e = $(id), v = localStorage.getItem('dollyguide.ui.' + id);
  if (v != null) { if (e.type === 'checkbox') e.checked = v === '1'; else e.value = v; }
  e.addEventListener('change', () => saveUi(id));
}
// iPhone はキーボードを閉じたあと、画面が上にずれたままになることがある
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) window.scrollTo(0, 0); }, 50));
renderErrLog();

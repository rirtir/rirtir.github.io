"use strict";
// Googleログインして、データを Firebase（Firestore）に置き、端末どうしで同期する。
// 1人＝1件（mabimo/{uid}）に、state を JSON 文字列にして丸ごと入れる。
// 同時に開いている端末へは onSnapshot で1秒ほどで届く。食い違ったら新しいほうを使う。
// FB_CONFIG が空のあいだは、同期のボタンを出さない（今まで通りこの端末だけに保存）。

// 公開してよい値（守りは Firestore のルール：本人の mabimo/{uid} だけ読み書きできる）
const FB_CONFIG = {
  apiKey: "AIzaSyAZXkLXgiPNFEtyyDK_A4G2YLykBmGnH9o",
  authDomain: "mabimoba-todo.firebaseapp.com",
  projectId: "mabimoba-todo",
  storageBucket: "mabimoba-todo.firebasestorage.app",
  messagingSenderId: "884071806860",
  appId: "1:884071806860:web:d55528456bea4e72e888a9",
};
const FB_VER = "12.6.0";
const SYNC_KEY = "mabimo-sync-v1";       // { dirty, base }：未送信の変更があるか、最後に合わせたクラウドの時刻
const NO_SYNC = ["tab"];                  // 端末ごとに違ってよいもの

const sync = { user: null, fb: null, unsub: null, timer: 0, lastStr: "", status: "", applying: false };
const syncMeta = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch { return {}; } };
const setSyncMeta = m => localStorage.setItem(SYNC_KEY, JSON.stringify({ ...syncMeta(), ...m }));
const syncDevice = Math.random().toString(36).slice(2);   // 開いたページごと（自分の書き込みが返ってきたのを見分ける）

function syncData() {
  const o = {};
  for (const [k, v] of Object.entries(state)) if (!NO_SYNC.includes(k)) o[k] = v;
  return JSON.stringify(o);
}

// app.js の save() から呼ばれる
function syncNotify() {
  if (sync.applying || !FB_CONFIG) return;
  const s = syncData();
  if (s === sync.lastStr) return;
  setSyncMeta({ dirty: true });
  if (!sync.user) return;
  clearTimeout(sync.timer);
  setSyncStatus("保存待ち…");
  sync.timer = setTimeout(syncPush, 800);
}

async function syncPush() {
  if (!sync.user) return;
  const s = syncData();
  const { doc, setDoc } = sync.fb;
  const updated = Date.now();
  try {
    await setDoc(doc(sync.fb.db, "mabimo", sync.user.uid), { data: s, updated, device: syncDevice });
    sync.lastStr = s;
    setSyncMeta({ dirty: false, base: updated });
    setSyncStatus("同期済み");
  } catch (e) {
    console.error(e);
    setSyncStatus("保存できませんでした（あとで再送）");
    sync.timer = setTimeout(syncPush, 15000);
  }
}

function syncApply(str, updated) {
  let remote;
  try { remote = JSON.parse(str); } catch { remote = null; }
  if (!remote || !Array.isArray(remote.tasks) || !Array.isArray(remote.chars)) { setSyncStatus("クラウドのデータが壊れています"); return; }
  sync.applying = true;
  try {
    state = { ...defaults(), ...remote, tab: state.tab };
    save();
    render();
  } finally { sync.applying = false; }
  sync.lastStr = syncData();
  setSyncMeta({ dirty: false, base: updated });
  setSyncStatus("同期済み");
}

function setSyncStatus(t) { sync.status = t; renderSyncBar(); }

async function syncLoadFb() {
  if (sync.fb) return sync.fb;
  const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
  const [app, auth, fs] = await Promise.all([
    import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js"),
  ]);
  const a = app.initializeApp(FB_CONFIG);
  sync.fb = { ...auth, ...fs, auth: auth.getAuth(a), db: fs.getFirestore(a) };
  return sync.fb;
}

// どちらのデータを使うか選んでもらう
function syncAsk(remoteUpdated) {
  return new Promise(res => {
    const d = document.createElement("dialog");
    d.className = "syncAsk";
    d.innerHTML = `<h2>どちらのデータを使いますか？</h2>
      <p>クラウドとこの端末で、中身が違います。</p>
      <p class="hint">クラウド：${fmtDate(Number(remoteUpdated) || 0)} に保存</p>
      <div class="row"><button class="cloud">クラウドのデータを使う</button>
      <button class="local small">この端末のデータでクラウドを上書き</button></div>`;
    document.body.append(d);
    const done = v => { d.close(); d.remove(); res(v); };
    d.querySelector(".cloud").onclick = () => done("cloud");
    d.querySelector(".local").onclick = () => done("local");
    d.oncancel = e => e.preventDefault();
    d.showModal();
  });
}

async function syncStart(user) {
  sync.user = user;
  setSyncStatus("読み込み中…");
  const { doc, getDoc, onSnapshot } = sync.fb;
  const ref = doc(sync.fb.db, "mabimo", user.uid);
  try {
    const snap = await getDoc(ref);
    const meta = syncMeta();
    const local = syncData();
    if (!snap.exists()) await syncPush();
    else {
      const r = snap.data();
      if (r.data === local) { sync.lastStr = local; setSyncMeta({ dirty: false, base: r.updated }); setSyncStatus("同期済み"); }
      else if (!meta.dirty && meta.base) syncApply(r.data, r.updated);           // この端末は何も変えていない
      else if (meta.dirty && meta.base && meta.base >= r.updated) await syncPush(); // クラウドは前のまま
      else if ((await syncAsk(r.updated)) === "cloud") syncApply(r.data, r.updated);
      else await syncPush();
    }
  } catch (e) {
    console.error(e);
    setSyncStatus("読み込めませんでした");
    return;
  }
  sync.unsub = onSnapshot(ref, snap => {
    if (!snap.exists() || snap.metadata.hasPendingWrites) return;
    const r = snap.data();
    if (r.data === sync.lastStr || r.device === syncDevice) return;
    clearTimeout(sync.timer);   // 届いたほうが新しい
    syncApply(r.data, r.updated);
  }, e => { console.error(e); setSyncStatus("つながっていません"); });
}

let syncWatching = false;
async function syncWatchAuth() {
  const fb = await syncLoadFb();
  if (syncWatching) return fb;
  syncWatching = true;
  fb.onAuthStateChanged(fb.auth, u => {
    if (u) { localStorage.setItem(SYNC_KEY + ":on", "1"); syncStart(u); }
    else if (sync.user) syncStop();
  });
  return fb;
}

function syncStop() {
  sync.unsub?.(); sync.unsub = null;
  clearTimeout(sync.timer);
  sync.user = null;
  setSyncMeta({ base: 0 });
  setSyncStatus("");
}

async function syncLogin() {
  try {
    const fb = await syncWatchAuth();
    await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
  } catch (e) {
    console.error(e);
    if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") alert("ログインできませんでした：" + (e.code || e.message));
  }
}

async function syncLogout() {
  if (!confirm("ログアウトします。データはこの端末にも残ります。")) return;
  localStorage.removeItem(SYNC_KEY + ":on");
  await sync.fb.signOut(sync.fb.auth);
}

function renderSyncBar() {
  const bar = document.getElementById("syncBar");
  if (!bar) return;
  bar.hidden = !FB_CONFIG;
  if (!FB_CONFIG) return;
  bar.textContent = "";
  if (sync.user) {
    const who = el("span", "syncWho", `☁ ${sync.user.email || sync.user.displayName || "ログイン中"}`);
    const st = el("span", "syncStat", sync.status);
    const out = el("button", "small", "ログアウト");
    out.onclick = syncLogout;
    bar.append(who, st, out);
  } else {
    const b = el("button", "small syncIn", "☁ Googleでログインして端末どうしで同期");
    b.onclick = syncLogin;
    bar.append(b);
    if (sync.status) bar.append(el("span", "syncStat", sync.status));
  }
}

async function syncInit() {
  renderSyncBar();
  if (!FB_CONFIG) return;
  window.addEventListener("online", () => { if (sync.user && syncMeta().dirty) syncPush(); });
  // 前にログインしたことがある端末だけ、開いたときに自動で読み込む
  if (!localStorage.getItem(SYNC_KEY + ":on")) return;
  try { await syncWatchAuth(); } catch (e) { console.error(e); setSyncStatus("同期の読み込みに失敗"); }
}

syncInit();

"use strict";

const STORE_KEY = "mabimo-todo-v1";
const DAY = 86400000;
const OFFSET = 3 * 3600000; // 日本時間(+9h) で 6:00 区切り → UTC基準で +3h ずらす

// ---------- 時刻（端末のタイムゾーンに関係なく日本時間で計算） ----------
function periodStart(reset, now = Date.now()) {
  const t = now + OFFSET;
  const dayIdx = Math.floor(t / DAY);
  const wd = new Date(dayIdx * DAY).getUTCDay(); // 0=日
  let start = dayIdx;
  if (reset === "mon") start -= (wd + 6) % 7;
  else if (reset === "wed") start -= (wd + 4) % 7;
  return start * DAY - OFFSET;
}
function periodKey(reset, now) {
  return reset === "none" ? "-" : String(periodStart(reset, now));
}
function nextReset(reset, now = Date.now()) {
  return periodStart(reset, now) + (reset === "daily" ? 1 : 7) * DAY;
}
function untilMs(until) {
  return until ? Date.parse(until + ":00+09:00") : Infinity;
}
function fmtLeft(ms) {
  if (ms <= 0) return "終了";
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  if (d > 0) return `あと${d}日${h}時間`;
  return `あと${h}時間${m % 60}分`;
}
function fmtDate(ms) {
  const d = new Date(ms + 9 * 3600000);
  const w = "日月火水木金土"[d.getUTCDay()];
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${w}) ${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// ---------- 状態 ----------
let uid = Date.now();
const newId = () => (uid++).toString(36);

function defaults() {
  return {
    sections: DEFAULT_SECTIONS.map(s => ({ ...s })),
    tasks: DEFAULT_TASKS.map(t => ({ max: 1, scope: "char", off: [], ...t, id: newId() })),
    chars: DEFAULT_CHARS.map(c => ({ ...c, id: newId() })),
    progress: {},
    hideDone: false,
  };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.tasks && s.chars) return { ...defaults(), ...s };
  } catch (e) { /* 壊れていたら初期値 */ }
  return defaults();
}
// 古い形のデータを今の形に直す（この端末のデータにも、クラウドや貼り付けで受け取ったデータにも使う）
function upgrade(s) {
  s = { ...defaults(), ...s };
  // 物々交換は「街めぐり」タブに移した
  s.tasks = s.tasks.filter(t => t.section !== "barter");
  s.sections = s.sections.filter(x => x.id !== "barter");
  // 全キャラが1つのアカウントで、サブは5人まで（初期のまま使っていた場合だけ直す）
  if (!s.v2) {
    s.v2 = true;
    if (s.chars.map(c => c.name).join() === "メイン,サブ1,サブ2") {
      for (const n of ["サブ3", "サブ4", "サブ5"]) s.chars.push({ id: newId(), name: n, acct: "アカウント" });
    }
    for (const c of s.chars) if (["メイン垢", "サブ1垢", "サブ2垢"].includes(c.acct)) c.acct = "アカウント";
  }
  // 宝石ボックスは10個まとめて、宝石ボックス・キャッシュショップの無料品はサーバー共通
  if (!s.v3) {
    s.v3 = true;
    for (const t of s.tasks) {
      const d = DEFAULT_TASKS.find(x => x.name === t.name);
      if (!d || (t.name !== "砕けた宝石ボックス" && t.name !== "キャッシュショップの無料アイテム")) continue;
      t.scope = d.scope;
      if (d.step) t.step = d.step;
    }
  }
  // イベントの情報は更新が追いつかないのでやめた（自分で足したイベントの項目も一緒に消す）
  s.tasks = s.tasks.filter(t => t.section !== "event");
  s.sections = s.sections.filter(x => x.id !== "event");
  s.classLv ||= {};
  delete s.faces;   // 顔を自分で登録する機能はやめた（作者が集めた顔を使う）
  s.todoPins ||= {};
  return s;
}
let state = upgrade(load());
const save = () => { localStorage.setItem(STORE_KEY, JSON.stringify(state)); if (typeof syncNotify === "function") syncNotify(); };

// slot … 別の店でも同じ枠の品（片方で買うともう片方も減る）。進み具合を1つにまとめる
function progKey(task, ch, own) {
  const id = (!own && task.slot) ? "slot:" + task.slot : task.id;
  return task.scope === "account" ? `a:${ch.acct}:${id}` : `c:${ch.id}:${id}`;
}
function getVal(task, ch) {
  const p = state.progress[progKey(task, ch)] || (task.slot && state.progress[progKey(task, ch, true)]);
  return p && p.k === periodKey(task.reset) ? p.v : 0;
}
function setVal(task, ch, v) {
  state.progress[progKey(task, ch)] = { k: periodKey(task.reset), v };
  save();
}

// ---------- 描画 ----------
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const RESET_LABEL = { daily: "毎日", mon: "月曜", wed: "水曜", none: "" };

function renderResetInfo() {
  const now = Date.now();
  const parts = [["毎日", "daily"], ["月曜", "mon"], ["水曜", "wed"]].map(([n, r]) =>
    `<span><b>${n}更新</b> ${fmtDate(nextReset(r, now))}（${fmtLeft(nextReset(r, now) - now)}）</span>`);
  $("#resetInfo").innerHTML = parts.join("");
}

// オフにしたキャラは表にも合計にも出さない（チェックは消さずに残す）
const activeChars = () => state.chars.filter(c => !c.off);
// 表の上のキャラ名。押すとオフ（灰色）にして、数え上げと合計から外す（チェックは残る）
function charHead(ch) {
  const th = el("th", "charHead" + (ch.off ? " charOff" : ""), ch.name);
  th.title = ch.off ? "押すと戻す" : "押すと灰色にして合計から外す";
  th.onclick = () => {
    if (!ch.off && activeChars().length <= 1) return;
    ch.off = !ch.off; save(); render();
  };
  return th;
}
// 終わった行を隠すか: 隠さない / 全員終わった行 / そのキャラが終わった（または対象外の）行
function hideMode() {
  if (!state.hideDone || $("#editMode").checked) return null;
  return state.chars.some(c => c.id === state.hideFor) ? state.hideFor : "all";
}
function fillHideFor() {
  const sel = $("#hideFor");
  sel.innerHTML = "";
  sel.append(new Option("しない", ""), new Option("全員終わった行", "all"));
  for (const ch of state.chars) sel.append(new Option(`${ch.name}が終わった行`, ch.id));
  sel.value = !state.hideDone ? "" : state.chars.some(c => c.id === state.hideFor) ? state.hideFor : "all";
}
function render() {
  const edit = $("#editMode").checked;
  const hideM = hideMode();
  fillHideFor();
  const now = Date.now();
  const root = $("#lists");
  root.innerHTML = "";
  document.body.classList.toggle("editing", edit);
  const tab = state.tab || "todo";
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  root.hidden = tab !== "todo";
  $("#shopView").hidden = tab !== "shop";
  $("#itemView").hidden = tab !== "items";
  $("#lvView").hidden = tab !== "lv";
  $("#toolbar").style.display = tab === "items" || tab === "lv" ? "none" : "";
  $("#taskAdd").hidden = tab !== "todo";
  if (tab === "items") { $("#editPanel").hidden = true; renderItems(); return; }
  if (tab === "lv") { $("#editPanel").hidden = true; renderClassLv(); return; }
  if (tab === "shop") { renderShop(); renderEditor(); return; }

  const pinOnly = state.todoPinOnly && !edit;
  const nPin = state.tasks.filter(t => state.todoPins[t.id]).length;
  const seg = el("div", "seg todoSeg");
  for (const [v, label] of [[true, `★ ピン止め（${nPin}）`], [false, "全部"]]) {
    const b = el("button", !!state.todoPinOnly === v ? "on" : "", label);
    b.onclick = () => { state.todoPinOnly = v; save(); render(); };
    seg.append(b);
  }
  root.append(seg);
  if (pinOnly && !nPin) root.append(el("p", "empty", "ピン止めした項目はありません。「全部」で ☆ を押すと、ここに出ます。"));

  for (const sec of state.sections) {
    const tasks = state.tasks.filter(t => t.section === sec.id && (!pinOnly || state.todoPins[t.id]));
    if (!tasks.length && !edit) continue;

    const box = el("section", "sec");
    const head = el("h2", null, sec.name);
    const count = el("span", "secCount");
    head.append(count);
    box.append(head);

    const table = el("table");
    table.style.setProperty("--n", state.chars.length + (edit ? 1 : 0));
    const tr0 = el("tr");
    tr0.append(el("th", "taskName", ""));
    for (const ch of state.chars) tr0.append(charHead(ch));
    if (edit) tr0.append(el("th"));
    table.append(tr0);

    let done = 0, total = 0;
    tasks.forEach(task => {
      const expired = untilMs(task.until) <= now;
      const tr = el("tr");
      if (expired) tr.classList.add("expired");
      const nameTd = el("td", "taskName");
      const nm = el("div", "tName");
      const pin = el("button", "pin" + (state.todoPins[task.id] ? " on" : ""), state.todoPins[task.id] ? "★" : "☆");
      pin.title = "ピン止め";
      pin.onclick = () => { if (state.todoPins[task.id]) delete state.todoPins[task.id]; else state.todoPins[task.id] = true; save(); render(); };
      nm.append(pin, task.name);
      nameTd.append(nm);
      const meta = el("div", "meta");
      if (task.max > 1) meta.append(el("span", "badge", task.step > 1 ? `${task.step}個まとめて` : `×${task.max}`));
      if (task.scope === "account") meta.append(el("span", "badge acct", "サーバー共通"));
      if (task.reset !== sec.reset && RESET_LABEL[task.reset])
        meta.append(el("span", "badge", RESET_LABEL[task.reset] + "更新"));
      if (task.until) meta.append(el("span", "badge until", expired ? "終了" : `〜${fmtDate(untilMs(task.until))}`));
      if (task.note) meta.append(el("span", "note", task.note));
      nameTd.append(meta);
      tr.append(nameTd);

      let rowDone = true;
      const doneBy = new Set();   // 終わった（または対象外の）キャラ
      for (const ch of state.chars) {
        const td = el("td", "cell" + (ch.off ? " charOff" : ""));
        const off = task.off.includes(ch.id);
        if (off) {
          doneBy.add(ch.id);
          td.classList.add("off");
          td.textContent = edit ? "対象外" : "—";
        } else {
          const v = getVal(task, ch);
          const b = el("button", "chk");
          b.textContent = task.max > 1 ? `${v}/${task.max}` : (v ? "✓" : "");
          if (v >= task.max) { b.classList.add("done"); doneBy.add(ch.id); }
          else if (v > 0) b.classList.add("part");
          if (!expired && !ch.off) { total++; if (v >= task.max) done++; else rowDone = false; }
          if (!edit) {
            const st = task.step || 1;
            b.onclick = () => { setVal(task, ch, v >= task.max ? 0 : Math.min(task.max, v + st)); render(); };
            b.oncontextmenu = e => { e.preventDefault(); setVal(task, ch, Math.max(0, v - st)); render(); };
          }
          td.append(b);
        }
        if (edit) td.onclick = () => {
          task.off = off ? task.off.filter(x => x !== ch.id) : [...task.off, ch.id];
          save(); render();
        };
        tr.append(td);
      }
      if (edit) {
        const td = el("td", "ops");
        const up = el("button", "small", "▲"), dn = el("button", "small", "▼"), del = el("button", "small danger", "削除");
        up.onclick = () => moveTask(task, -1);
        dn.onclick = () => moveTask(task, 1);
        del.onclick = () => { if (confirm(`「${task.name}」を削除しますか？`)) { state.tasks = state.tasks.filter(t => t !== task); save(); render(); } };
        td.append(up, dn, del);
        tr.append(td);
      }
      if (hideM && (expired || (hideM === "all" ? rowDone : doneBy.has(hideM)))) return;
      table.append(tr);
    });
    count.textContent = total ? ` ${done}/${total}` : "";
    if (total && done === total) box.classList.add("allDone");
    const wrap = el("div", "tableWrap");
    wrap.append(table);
    box.append(wrap);
    root.append(box);
  }
  renderEditor();
}

function moveTask(task, dir) {
  const same = state.tasks.filter(t => t.section === task.section);
  const i = same.indexOf(task), j = i + dir;
  if (j < 0 || j >= same.length) return;
  const a = state.tasks.indexOf(task), b = state.tasks.indexOf(same[j]);
  [state.tasks[a], state.tasks[b]] = [state.tasks[b], state.tasks[a]];
  save(); render();
}

// ---------- 編集パネル ----------
function renderEditor() {
  const edit = $("#editMode").checked;
  $("#editPanel").hidden = !edit;
  if (!edit) return;
  const box = $("#charEditor");
  box.innerHTML = "";
  state.chars.forEach((ch, i) => {
    const row = el("div", "row");
    const n = el("input"); n.value = ch.name; n.placeholder = "キャラ名";
    const a = el("input"); a.value = ch.acct; a.placeholder = "アカウント";
    n.onchange = () => { ch.name = n.value; save(); render(); };
    a.onchange = () => { ch.acct = a.value; save(); render(); };
    const del = el("button", "small danger", "削除");
    del.onclick = () => {
      if (!confirm(`「${ch.name}」を削除しますか？`)) return;
      state.chars.splice(i, 1); save(); render();
    };
    row.append(n, a, del);
    box.append(row);
  });
  const sel = $("#taskForm select[name=section]");
  if (!sel.options.length) for (const s of state.sections) sel.append(new Option(s.name, s.id));
}

$("#addChar").onclick = () => {
  const n = state.chars.length + 1;
  state.chars.push({ id: newId(), name: `キャラ${n}`, acct: `垢${n}` });
  save(); render();
};
$("#taskForm").onsubmit = e => {
  e.preventDefault();
  const f = new FormData(e.target);
  state.tasks.push({
    id: newId(), name: f.get("name").trim(), section: f.get("section"), reset: f.get("reset"),
    max: Math.max(1, +f.get("max") || 1), scope: f.get("scope"),
    note: f.get("note").trim() || undefined, off: [],
  });
  e.target.reset();
  save(); render();
};
$("#exportBtn").onclick = () => { $("#jsonBox").value = JSON.stringify(state, null, 1); $("#jsonBox").select(); };
$("#importBtn").onclick = () => {
  try {
    const s = JSON.parse($("#jsonBox").value);
    if (!s.tasks || !s.chars) throw 0;
    state = upgrade(s); save(); render();
  } catch { alert("読み込めませんでした"); }
};
$("#resetDefaults").onclick = () => {
  if (!confirm("項目を初期値に戻します（キャラとチェックは残します）")) return;
  const d = defaults();
  state.tasks = d.tasks; state.sections = d.sections; save(); render();
};

$("#hideFor").onchange = () => {
  const v = $("#hideFor").value;
  state.hideDone = !!v;
  if (v) state.hideFor = v;
  save(); render();
};
$("#editMode").onchange = render;
document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => { state.tab = b.dataset.tab; save(); render(); });

// 期間が切り替わったら描き直す
let lastKey = periodKey("daily") + periodKey("wed");
setInterval(() => {
  renderResetInfo();
  const k = periodKey("daily") + periodKey("wed");
  if (k !== lastKey) { lastKey = k; render(); }
}, 30000);
renderResetInfo();
render();

// 画像をこの端末に残す仕組み（sw.js）。file:// では動かない
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("./sw.js").catch(e => console.warn(e));

"use strict";
// 「街めぐり」タブ: 街ごとの物々交換・購入。app.js の state / getVal / setVal / el / $ を使う

const SHOP_CATS = ["強化", "生産", "デコ", "設計図", "掲示板", "消耗品", "食材", "その他"];
const SHOP_CATS_ON = ["強化", "生産", "デコ", "設計図", "掲示板"];

const SHOP = SHOP_ITEMS.map(it => ({
  ...it,
  id: "s:" + [it.t, it.n, it.g, it.c || "", it.cq || ""].join("|"),
  reset: it.r,
  scope: it.s,
}));

const SHOP_MIGRATE_VER = SHOP.reduce((n, it) => n + (it.old || []).length, 0);
function shopState() {
  state.shop ||= {};
  const s = state.shop;
  s.sort ||= "town";
  s.cats ||= [...SHOP_CATS_ON];
  s.hidden ||= {};
  s.off ||= {};
  s.pins ||= {};
  if (s.pinOnly === undefined) s.pinOnly = true;
  s.period ||= "all";
  // 名前を直した品は、前のIDのチェック・ピンを新しいIDへ移す
  if (s.migrated !== SHOP_MIGRATE_VER) {
    for (const it of SHOP) for (const o of it.old || []) {
      for (const k of Object.keys(state.progress)) {
        if (!k.endsWith(":" + o)) continue;
        const nk = k.slice(0, -o.length) + it.id;
        if (!state.progress[nk]) state.progress[nk] = state.progress[k];
        delete state.progress[k];
      }
      for (const m of [s.pins, s.hidden, s.off]) if (o in m) { if (!(it.id in m)) m[it.id] = m[o]; delete m[o]; }
    }
    s.migrated = SHOP_MIGRATE_VER;
  }
  s.towns = [...(s.towns || []).filter(t => SHOP_TOWNS.includes(t)), ...SHOP_TOWNS.filter(t => !(s.towns || []).includes(t))];
  return s;
}

function itemIcon(g) {
  const src = (typeof ITEM_ICONS !== "undefined") && (ITEM_ICONS[g] || (/スクロール/.test(g) ? ITEM_ICONS["スクロール"] : null));
  if (!src) return null;
  const im = el("img", "itemIcon");
  im.src = src; im.alt = ""; im.loading = "lazy";
  return im;
}

// まだ買っていない分の支払い（通貨・交換品ごと）。サーバー共通の品は1回分だけ数える
function remainCost(list, ss) {
  const m = new Map();
  for (const it of list) {
    if (!it.c || ss.hidden[it.id]) continue;
    const off = ss.off[it.id] || [];
    const chars = activeChars().filter(ch => !off.includes(ch.id));
    const targets = it.scope === "account" ? chars.slice(0, 1) : chars;
    let n = 0;
    for (const ch of targets) n += Math.max(0, it.max - getVal(it, ch));
    if (n) m.set(it.c, (m.get(it.c) || 0) + n * it.cq);
  }
  return m;
}
const fmtN = n => n.toLocaleString("ja-JP");
// 料理（1回で1個）と加工品（1回で y 個）の材料
const PROC = typeof PROCESS !== "undefined" ? PROCESS : {};
const recipeOf = name => (typeof RECIPES !== "undefined" && RECIPES[name]) || PROC[name]?.m || null;
const yieldOf = name => PROC[name]?.y || 1;
const crafts = (name, n) => Math.ceil(n / yieldOf(name));  // n 個そろえるのに要る回数
function allRecipes() {
  const out = Object.entries(PROC).map(([k, v]) => [k, v.m]);
  if (typeof RECIPES !== "undefined") out.unshift(...Object.entries(RECIPES));
  return out;
}

// アイコン付きの「品名 ×数」
function chip(name, n) {
  const s = el("span", "cchip");
  const ic = itemIcon(name);
  if (ic) s.append(ic);
  s.append(document.createTextNode(name === "ゴールド" ? `${fmtN(n)}G` : `${name} ×${fmtN(n)}`));
  if (recipeOf(name)) s.classList.add("dish");
  if (name !== "ゴールド") {
    s.classList.add("link");
    s.title = `${name}を逆引き`;
    s.onclick = e => { e.preventDefault(); e.stopPropagation(); openFind(name); };
  }
  return s;
}

// ---- 逆引き: 品名から、それを払う交換・それを使う料理・それで払う交換・手に入る店を探す ----
function findNames() {
  const set = new Set();
  SHOP.forEach(it => { set.add(it.g); if (it.c && it.c !== "ゴールド") set.add(it.c); });
  for (const [d, r] of allRecipes()) { set.add(d); r.forEach(([k]) => set.add(k)); }
  return [...set];
}

function openFind(name) {
  const ss = shopState();
  ss.find = name;
  save();
  if ($("#shopView").hidden) { render(); return; }
  const inp = $("#findInput");
  if (inp) inp.value = name;
  fillFind();
  $("#findBox")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

// 交換1件を1行で（人の顔・手に入る品・払う品のアイコンを同じ大きさで）
function bigItem(name, n, cls) {
  const s = el("span", "fItem" + (cls ? " " + cls : ""));
  const ic = itemIcon(name);
  if (ic) s.append(ic); else if (name !== "ゴールド") s.append(el("span", "itemIcon noIcon"));
  s.append(document.createTextNode(name === "ゴールド" ? `${fmtN(n)}G` : `${name} ×${fmtN(n)}`));
  if (name !== "ゴールド") {
    s.classList.add("link");
    s.title = `${name}を逆引き`;
    s.onclick = e => { e.stopPropagation(); openFind(name); };
  }
  return s;
}
function findItemLine(it) {
  const ss = shopState();
  const li = el("li", "fLine");
  li.append(npcAvatar(it.n, 40));
  const body = el("div", "fBody");
  const row = el("div", "fRow");
  row.append(bigItem(it.g, it.gq, "get"));
  if (it.c) { row.append(el("span", "fArrow", "←")); row.append(bigItem(it.c, it.cq, recipeOf(it.c) ? "dish" : "")); }
  body.append(row);
  const meta = el("div", "meta");
  const rl = { daily: "毎日", mon: "週", wed: "水曜", none: "1回きり" }[it.reset];
  meta.append(el("span", "badge npc", `${it.t}・${it.n}`), el("span", "badge", it.reset === "none" ? rl : `${rl}${it.max}回`));
  if (it.scope === "account") meta.append(el("span", "badge acct", "サーバー共通"));
  body.append(meta);
  li.append(body);
  const pinned = !!ss.pins[it.id];
  const pin = el("button", "pin" + (pinned ? " on" : ""), pinned ? "★" : "☆");
  pin.title = pinned ? "ピンを外す" : "ピン止め";
  pin.onclick = () => { if (pinned) delete ss.pins[it.id]; else ss.pins[it.id] = true; save(); render(); };
  li.append(pin);
  return li;
}

function fillFind() {
  const ss = shopState();
  const box = $("#findBox");
  if (!box) return;
  box.innerHTML = "";
  const q = (ss.find || "").trim();
  if (!q) { box.hidden = true; return; }
  box.hidden = false;
  const head = el("div", "fHead");
  const ic = itemIcon(q);
  if (ic) head.append(ic);
  head.append(el("b", null, q));
  const x = el("button", "small", "閉じる");
  x.onclick = () => { ss.find = ""; save(); $("#findInput").value = ""; fillFind(); };
  head.append(x);
  box.append(head);

  const names = findNames();
  if (!names.includes(q)) {
    const cand = names.filter(n => n.includes(q)).sort((a, b) => a.length - b.length).slice(0, 30);
    box.append(el("p", "hint", cand.length ? "候補（押すと逆引き）:" : "見つかりませんでした。"));
    const row = el("div", "cRow");
    cand.forEach(n => { const c = chip(n, 0); c.lastChild.textContent = n; row.append(c); });
    box.append(row);
    return;
  }
  const sec = (title, n) => { const d = el("div", "fSec"); d.append(el("h3", null, n == null ? title : `${title}（${n}）`)); return d; };
  const list = items => { const ul = el("ul", "fList"); items.forEach(it => ul.append(findItemLine(it))); return ul; };
  const townIdx = t => ss.towns.indexOf(t);
  const byTown = (a, b) => townIdx(a.t) - townIdx(b.t);
  let any = false;

  // 料理・加工品の名前 → 1回作るのに要る q の数
  const per = new Map();
  for (const [dn, r] of allRecipes()) {
    const hit = r.find(([k]) => k === q);
    const key = dn.replace(/（.*）$/, "");
    if (hit && !per.has(key)) per.set(key, hit[1]);
  }
  const dishes = [...per.keys()];
  // 1. それを使う料理・加工品
  if (dishes.length) {
    const d = sec(`${q}を使う料理・加工品`, dishes.length);
    const row = el("div", "cRow");
    dishes.forEach(dn => { const c = chip(dn, 0); c.lastChild.textContent = `${dn}（${q}×${fmtN(per.get(dn))}）`; row.append(c); });
    d.append(row);
    if (dishes.some(dn => yieldOf(dn) > 1)) d.append(el("p", "hint", "加工品は1回の加工でできる分の数です。"));
    box.append(d); any = true;
  }
  // 2. それで手に入る交換（そのまま払う＋それを使う料理で払う）
  const direct = SHOP.filter(it => it.c === q).sort(byTown);
  const via = SHOP.filter(it => per.has(it.c)).sort(byTown);
  if (direct.length || via.length) {
    const d = sec(`${q}で手に入る交換`, direct.length + via.length);
    if (direct.length) d.append(list(direct));
    if (via.length) {
      d.append(el("p", "fSub", `${q}を使う料理・加工品で払う交換`));
      const ul = el("ul", "fList");
      via.forEach(it => {
        const li = findItemLine(it);
        const n = crafts(it.c, it.cq) * per.get(it.c);
        li.querySelector(".fRow").append(el("span", "fNeed", `＝ ${q} 計×${fmtN(n)}`));
        ul.append(li);
      });
      d.append(ul);
    }
    box.append(d); any = true;
  }
  // 3. 料理ならレシピ
  const own = recipeOf(q);
  if (own) {
    const y = yieldOf(q);
    const d = sec(y > 1 ? `作るのに要る材料（1回の加工で${y}個できる）` : "作るのに要る材料（1個分）");
    const row = el("div", "cRow");
    own.forEach(([k, n]) => row.append(chip(k, n)));
    d.append(row);
    if (PROC[q]?.alt) d.append(el("p", "hint", PROC[q].alt));
    box.append(d); any = true;
  }
  // 4. 手に入る店
  const src = SHOP.filter(it => it.g === q).sort(byTown);
  if (src.length) {
    const d = sec(`${q}が手に入る店`, src.length);
    d.append(list(src));
    box.append(d); any = true;
  }
  if (!any) box.append(el("p", "hint", "このデータの中では使い道が見つかりませんでした。"));
}


// 支払いに料理があれば、作るのに要る材料を合計する
function recipeNeeds(m) {
  const need = new Map();
  for (const [k, v] of m) {
    const r = recipeOf(k);
    if (!r) continue;
    const n = crafts(k, v);  // 加工品は1回で何個かできるので、回数に切り上げる
    for (const [ing, q] of r) need.set(ing, (need.get(ing) || 0) + q * n);
  }
  return need;
}

function costBlock(m, title, cls) {
  const box = el("div", cls);
  const row = el("div", "cRow");
  if (title) row.append(el("b", "cLab", title));
  [...m].sort((a, b) => (b[0] === "ゴールド") - (a[0] === "ゴールド")).forEach(([k, v]) => row.append(chip(k, v)));
  box.append(row);
  const need = recipeNeeds(m);
  if (need.size) {
    const r2 = el("div", "cRow sub");
    r2.append(el("span", "cLab", "料理・加工品の材料:"));
    [...need].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => r2.append(chip(k, v)));
    box.append(r2);
  }
  return box;
}

function shopClick(it, ch, v, back) {
  // 左クリック1回で買い切り（もう一度で0に戻す）。右クリックで1つ減らす
  const nv = back ? Math.max(0, v - 1) : (v >= it.max ? 0 : it.max);
  setVal(it, ch, nv);
  render();
}

// その品で払える交換の数（料理・加工品の材料として使う分も含む）
let USE_CNT = null;
function useCount(g) {
  if (!USE_CNT) {
    USE_CNT = new Map();
    for (const x of SHOP) {
      if (!x.c || x.c === "ゴールド") continue;
      const names = new Set([x.c, ...(recipeOf(x.c) || []).map(([k]) => k)]);
      for (const n of names) USE_CNT.set(n, (USE_CNT.get(n) || 0) + 1);
    }
  }
  return USE_CNT.get(g) || 0;
}
function itemRow(it, edit, ss, showAv) {
  const tr = el("tr");
  const off = ss.off[it.id] || [];
  if (ss.hidden[it.id]) tr.classList.add("hiddenRow");
  const name = el("td", "taskName");
  const wrap = el("div", "itemLine");
  if (showAv) {
    const av = npcAvatar(it.n);
    wrap.append(av);
  } else wrap.append(el("div", "avatarSpace"));
  const txt = el("div");
  const t1 = el("div", "tName");
  const gl = el("span", "findLink");
  const ic = itemIcon(it.g);
  if (ic) gl.append(ic);
  gl.append(document.createTextNode(it.g));
  gl.title = `${it.g}の使い道を調べる`;
  gl.onclick = e => { e.stopPropagation(); openFind(it.g); };
  t1.append(gl, el("span", "qty", ` ×${it.gq}`));
  const uses = useCount(it.g);
  if (uses) t1.append(el("span", "useCnt", `交換に使える ${uses}`));
  txt.append(t1);
  const meta = el("div", "meta");
  if (it.c) {
    const cs = el("span", "cost", "← ");
    const ci = it.c !== "ゴールド" && itemIcon(it.c);
    if (ci) cs.append(ci);
    cs.append(document.createTextNode(it.c === "ゴールド" ? `${fmtN(it.cq)}G` : `${it.c} ×${it.cq}`));
    if (it.c !== "ゴールド") {
      cs.classList.add("findLink");
      cs.title = `${it.c}の使い道・手に入る所を調べる`;
      cs.onclick = e => { e.stopPropagation(); openFind(it.c); };
    }
    meta.append(cs);
  }
  meta.append(el("span", "badge npc", ss.sort === "town" ? it.n : `${it.t}・${it.n}`));
  const rl = { daily: "毎日", mon: "週", wed: "水曜", none: "1回きり" }[it.reset];
  meta.append(el("span", "badge", it.reset === "none" ? rl : `${rl}${it.max}回`));
  if (it.scope === "account") meta.append(el("span", "badge acct", "サーバー共通"));
  if (it.ok) { const b = el("span", "badge ok", "録画で確認"); b.title = `${it.ok} にゲーム画面で確かめた個数・回数・値段`; meta.append(b); }
  if (it.note) meta.append(el("span", "note", it.note));
  txt.append(meta);
  const rcp = it.c && recipeOf(it.c);
  if (rcp) {
    const rl = el("div", "cRow recipeLine");
    const n = crafts(it.c, it.cq), y = yieldOf(it.c);
    rl.append(el("span", "cLab", `${it.c}${it.cq > 1 ? ` ×${it.cq}` : ""}の材料${y > 1 ? `（加工${n}回）` : ""}:`));
    rcp.forEach(([k, q]) => rl.append(chip(k, q * n)));
    txt.append(rl);
  }
  wrap.append(txt);
  const pinned = !!ss.pins[it.id];
  const pin = el("button", "pin" + (pinned ? " on" : ""), pinned ? "★" : "☆");
  pin.title = pinned ? "ピンを外す" : "ピン止め";
  pin.onclick = e => { e.stopPropagation(); if (pinned) delete ss.pins[it.id]; else ss.pins[it.id] = true; save(); render(); };
  wrap.append(pin);
  name.append(wrap);
  tr.append(name);

  let doneAll = true, cnt = 0, done = 0;
  for (const ch of state.chars) {
    const td = el("td", "cell" + (ch.off ? " charOff" : ""));
    if (off.includes(ch.id)) {
      td.classList.add("off");
      td.textContent = edit ? "対象外" : "—";
    } else {
      const v = getVal(it, ch);
      const b = el("button", "chk");
      b.textContent = it.max > 1 ? `${v}/${it.max}` : (v ? "✓" : "");
      if (v >= it.max) b.classList.add("done");
      else { if (!ch.off) doneAll = false; if (v > 0) b.classList.add("part"); }
      if (!ch.off) { cnt++; if (v >= it.max) done++; }
      if (!edit) {
        b.onclick = () => shopClick(it, ch, v, false);
        b.oncontextmenu = e => { e.preventDefault(); shopClick(it, ch, v, true); };
      }
      td.append(b);
    }
    if (edit) td.onclick = () => {
      ss.off[it.id] = off.includes(ch.id) ? off.filter(x => x !== ch.id) : [...off, ch.id];
      save(); render();
    };
    tr.append(td);
  }
  if (edit) {
    const td = el("td", "ops");
    const h = el("button", "small" + (ss.hidden[it.id] ? "" : " danger"), ss.hidden[it.id] ? "表示" : "隠す");
    h.onclick = () => { if (ss.hidden[it.id]) delete ss.hidden[it.id]; else ss.hidden[it.id] = true; save(); render(); };
    td.append(h);
    tr.append(td);
  }
  return { tr, doneAll, cnt, done };
}

function renderShop() {
  const ss = shopState();
  const edit = $("#editMode").checked;
  const hideDone = $("#hideDone").checked && !edit;
  const view = $("#shopView");
  view.innerHTML = "";

  // 操作
  const bar = el("div", "shopBar");
  const sortSel = el("select");
  sortSel.append(new Option("街ごと（移動順）", "town"), new Option("種類ごと", "cat"));
  sortSel.value = ss.sort;
  sortSel.onchange = () => { ss.sort = sortSel.value; save(); render(); };
  const pinBtn = el("div", "seg");
  for (const [v, label] of [[true, `★ ピン止め（${Object.keys(ss.pins).length}）`], [false, "全品"]]) {
    const b = el("button", ss.pinOnly === v ? "on" : "", label);
    b.onclick = () => { ss.pinOnly = v; save(); render(); };
    pinBtn.append(b);
  }
  bar.append(pinBtn);
  const perBtn = el("div", "seg");
  for (const [v, label] of [["all", "すべて"], ["daily", "毎日"], ["weekly", "毎週"], ["once", "1回きり"]]) {
    const b = el("button", ss.period === v ? "on" : "", label);
    b.onclick = () => { ss.period = v; save(); render(); };
    perBtn.append(b);
  }
  bar.append(perBtn);
  const lab = el("label", null, "並び ");
  lab.append(sortSel);
  bar.append(lab);
  const chips = el("div", "chips");
  for (const c of SHOP_CATS) {
    const on = ss.cats.includes(c);
    const b = el("button", "chip" + (on ? " on" : ""), c);
    b.onclick = () => { ss.cats = on ? ss.cats.filter(x => x !== c) : [...ss.cats, c]; save(); render(); };
    chips.append(b);
  }
  if (!ss.pinOnly) bar.append(chips);
  view.append(bar);
  const fbar = el("div", "findBar");
  const inp = el("input");
  inp.id = "findInput"; inp.type = "search"; inp.placeholder = "逆引き: 材料・品の名前（例: リンゴ）";
  inp.setAttribute("list", "findNames");
  inp.value = ss.find || "";
  inp.oninput = () => { ss.find = inp.value; save(); fillFind(); };
  const dl = el("datalist"); dl.id = "findNames";
  findNames().sort((a, b) => a.localeCompare(b, "ja")).forEach(n => dl.append(new Option(n)));
  fbar.append(el("span", "cLab", "🔍"), inp, dl);
  view.append(fbar);
  const fbox = el("div", "findBox"); fbox.id = "findBox";
  view.append(fbox);
  fillFind();
  view.append(el("p", "hint", "「サーバー共通」の品は、1人が買うと全キャラ分にチェックが付きます（メインが買うとサブは買えない品）。印のない品はキャラごとに買えます。「録画で確認」の品は、ゲーム画面で個数・回数・値段を確かめています。品名や払う品、材料のチップを押すと、その使い道（どの交換に使えるか）と手に入る所を調べられます。人のアイコンを押すと、スクリーンショットから顔を登録できます。表の上のキャラ名を押すと、そのキャラを灰色にして合計から外せます。"));
  if (edit) view.append(el("p", "hint", "編集モード: マスを押すとそのキャラを対象外にします。「隠す」でその行を普段は出さないようにします。街の並び（移動順）は ▲▼ で変えられます。"));

  const PERIOD = { daily: ["daily"], weekly: ["mon", "wed"], once: ["none"] };
  const perOk = it => ss.period === "all" || PERIOD[ss.period].includes(it.reset);
  const items = (ss.pinOnly
    ? SHOP.filter(it => ss.pins[it.id])
    : SHOP.filter(it => ss.cats.includes(it.cat) && (edit || !ss.hidden[it.id]))).filter(perOk);
  const total = remainCost(items, ss);
  if (total.size) view.append(costBlock(total, (ss.pinOnly ? "ピン止めの残り支払い" : "表示中の品の残り支払い") + "（表示中のキャラ分）:", "costTotal"));
  if (ss.pinOnly && !items.length) {
    view.append(el("p", "empty", Object.keys(ss.pins).length
      ? "この更新周期のピン止めはありません。"
      : "まだピン止めした品がありません。「全品」に切り替えて、欲しい品の ☆ を押してください。"));
  }
  const townIdx = t => ss.towns.indexOf(t);
  const npcOrder = new Map();
  SHOP.forEach(it => { const k = it.t + it.n; if (!npcOrder.has(k)) npcOrder.set(k, npcOrder.size); });
  const byNpc = (a, b) => npcOrder.get(a.t + a.n) - npcOrder.get(b.t + b.n);

  let groups;
  if (ss.sort === "town") {
    groups = ss.towns.map(t => ({ name: t, town: t, items: items.filter(it => it.t === t).sort(byNpc) }));
  } else {
    groups = SHOP_CATS.filter(c => ss.pinOnly || ss.cats.includes(c)).map(c => ({
      name: c, items: items.filter(it => it.cat === c).sort((a, b) => townIdx(a.t) - townIdx(b.t) || byNpc(a, b)),
    }));
  }

  let current = null;
  groups.forEach((g, gi) => {
    if (!g.items.length) return;
    const rows = g.items.map((it, i) => {
      const prev = g.items[i - 1];
      return itemRow(it, edit, ss, !prev || prev.t + prev.n !== it.t + it.n);
    });
    const cnt = rows.reduce((s, r) => s + r.cnt, 0), done = rows.reduce((s, r) => s + r.done, 0);
    const complete = cnt > 0 && done === cnt;
    const box = el("details", "sec shopSec");
    box.open = !complete || edit;
    if (complete) box.classList.add("allDone");
    if (!complete && !current && g.town) { current = g; box.classList.add("current"); }
    const sum = el("summary");
    const h = el("h2", null, g.name);
    if (box.classList.contains("current")) h.append(el("span", "here", "いまここ"));
    // キャラごとの進み具合
    const per = el("span", "perChar");
    activeChars().forEach(ch => {
      let c = 0, d = 0;
      g.items.forEach(it => {
        if ((ss.off[it.id] || []).includes(ch.id) || ss.hidden[it.id]) return;
        c++; if (getVal(it, ch) >= it.max) d++;
      });
      if (c) per.append(el("span", "pc" + (c === d ? " ok" : ""), `${ch.name} ${d}/${c}`));
    });
    h.append(per);
    sum.append(h);
    const gc = remainCost(g.items, ss);
    if (edit && g.town) {
      const up = el("button", "small", "▲"), dn = el("button", "small", "▼");
      const mv = d => e => {
        e.preventDefault();
        const i = ss.towns.indexOf(g.town), j = i + d;
        if (j < 0 || j >= ss.towns.length) return;
        [ss.towns[i], ss.towns[j]] = [ss.towns[j], ss.towns[i]];
        save(); render();
      };
      up.onclick = mv(-1); dn.onclick = mv(1);
      sum.append(up, dn);
    }
    box.append(sum);
    if (gc.size) box.append(costBlock(gc, "残り:", "costLine"));

    const table = el("table");
    table.style.setProperty("--n", state.chars.length + (edit ? 1 : 0));
    const tr0 = el("tr");
    tr0.append(el("th", "taskName"));
    for (const ch of state.chars) tr0.append(charHead(ch));
    if (edit) tr0.append(el("th"));
    table.append(tr0);
    rows.forEach(r => { if (!(hideDone && r.doneAll)) table.append(r.tr); });
    const wrap = el("div", "tableWrap");
    wrap.append(table);
    box.append(wrap);
    view.append(box);
  });
}

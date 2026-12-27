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
  s.matDepth ||= "first";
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
  s.towns = (s.towns || []).map(t => t === "ドゥガルドアイル" ? "トゥガルドアイル" : t);  // 街の名前の誤りを直した
  s.towns = [...s.towns.filter(t => SHOP_TOWNS.includes(t)), ...SHOP_TOWNS.filter(t => !(s.towns || []).includes(t))];
  return s;
}

// アイコンを差し替えたら上げる（ブラウザに残った古い画像を読み直させる）
const ICON_VER = "20261228b";
function itemIcon(g) {
  const src = (typeof ITEM_ICONS !== "undefined") && (ITEM_ICONS[g] || (/スクロール/.test(g) ? ITEM_ICONS["スクロール"] : null));
  if (!src) return null;
  const im = el("img", "itemIcon" + (g === "ゴールド" ? " gold" : ""));
  im.src = src + "?v=" + ICON_VER; im.alt = ""; im.loading = "lazy";
  return im;
}

// まだ買っていない分の支払い（通貨・交換品ごと）。サーバー共通の品は1回分だけ数える
function remainCost(list, ss, full = false) {
  const m = new Map();
  for (const it of list) {
    if (!it.c || ss.hidden[it.id]) continue;
    const off = ss.off[it.id] || [];
    const chars = activeChars().filter(ch => !off.includes(ch.id));
    const targets = it.scope === "account" ? chars.slice(0, 1) : chars;
    let n = 0;
    for (const ch of targets) n += full ? it.max : Math.max(0, it.max - getVal(it, ch));
    if (n) m.set(it.c, (m.get(it.c) || 0) + n * it.cq);
  }
  return m;
}
const fmtN = n => n.toLocaleString("ja-JP");
// 料理（1回で1個）と加工品（1回で y 個）の材料
const PROC = { ...(typeof PROCESS !== "undefined" ? PROCESS : {}), ...(typeof CRAFT !== "undefined" ? CRAFT : {}) };
const baseName = d => PROC[d]?.of || d;  // 別の作り方（アイアンインゴット（鉄鉱）など）は元の品にまとめる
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
    s.onclick = e => { e.preventDefault(); e.stopPropagation(); openItem(name); };
  }
  return s;
}

// 一度にもらえる数が2個以上なら、アイコンの右下に数を載せる（ゲームの店の表示と同じ）
function qtyIcon(icon, n) {
  if (!(n > 1)) return icon;
  const w = el("span", "qIcon");
  w.append(icon, el("span", "qNum", fmtN(n)));
  return w;
}

// 交換1件を1行で（人の顔・手に入る品・払う品のアイコンを同じ大きさで）
function bigItem(name, n, cls) {
  const s = el("span", "fItem" + (cls ? " " + cls : ""));
  const ic = itemIcon(name);
  const icon = ic || el("span", "itemIcon noIcon");
  s.append(cls === "get" ? qtyIcon(icon, n) : icon);
  s.append(document.createTextNode(name === "ゴールド" ? `${fmtN(n)}G` : `${name} ×${fmtN(n)}`));
  if (name !== "ゴールド") {
    s.classList.add("link");
    s.title = `${name}を逆引き`;
    s.onclick = e => { e.stopPropagation(); openItem(name); };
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
  body.append(lineMeta(it));
  li.append(body);
  li.append(pinButton(it, ss));
  return li;
}

// 支払いに料理があれば、作るのに要る材料を合計する。
// 「最小単位」のときは、材料のうち作れるもの（生クリームなど）もさらに分解する
const deepMats = () => shopState().matDepth === "base";
function recipeNeeds(m, deep = deepMats()) {
  if (deep) return baseNeeds(m);
  const need = new Map();
  for (const [k, v] of m) {
    const r = recipeOf(k);
    if (!r) continue;
    const n = crafts(k, v);  // 加工品は1回で何個かできるので、回数に切り上げる
    for (const [ing, q] of r) need.set(ing, (need.get(ing) || 0) + q * n);
  }
  return need;
}

// 作れる品を、作れない品（最小単位）になるまで分解する。
// 上の段の品から順に分解する（同じ中間品をまとめてから回数を切り上げる）
const HEIGHT = new Map();
function craftHeight(k, seen = new Set()) {
  if (HEIGHT.has(k)) return HEIGHT.get(k);
  const r = recipeOf(k);
  if (!r || seen.has(k)) return 0;
  seen.add(k);
  const h = 1 + Math.max(0, ...r.map(([i]) => craftHeight(i, seen)));
  seen.delete(k);
  HEIGHT.set(k, h);
  return h;
}
function baseNeeds(m) {
  const dem = new Map(), out = new Map();
  const add = (mp, k, v) => mp.set(k, (mp.get(k) || 0) + v);
  for (const [k, v] of m) if (recipeOf(k)) add(dem, k, v);
  for (let guard = 0; dem.size && guard < 1000; guard++) {
    let top = null;
    for (const k of dem.keys()) if (!top || craftHeight(k) > craftHeight(top)) top = k;
    const v = dem.get(top); dem.delete(top);
    const n = crafts(top, v);
    for (const [ing, q] of recipeOf(top)) add(recipeOf(ing) && craftHeight(ing) < craftHeight(top) ? dem : out, ing, q * n);
  }
  return out;
}

// 材料を「一次 / 最小単位」で出すかの切り替え（材料を出しているところに置く）
function depthToggle() {
  const ss = shopState();
  const seg = el("div", "seg mini depthSeg");
  for (const [v, label] of [["first", "一次"], ["base", "最小単位"]]) {
    const b = el("button", ss.matDepth === v ? "on" : "", label);
    b.title = v === "first" ? "料理・加工品の材料をそのまま出す（生クリームなど）" : "材料のうち作れるものも分解して出す（生クリーム→牛乳・砂糖など）";
    b.onclick = e => { e.stopPropagation(); ss.matDepth = v; save(); render(); };
    seg.append(b);
  }
  return seg;
}

function costBlock(m, title, cls, needs = true) {
  const box = el("div", cls);
  const row = el("div", "cRow");
  if (title) row.append(el("b", "cLab", title));
  [...m].sort((a, b) => (b[0] === "ゴールド") - (a[0] === "ゴールド")).forEach(([k, v]) => row.append(chip(k, v)));
  box.append(row);
  const need = needs ? recipeNeeds(m) : new Map();
  if (need.size) {
    const r2 = el("div", "cRow sub");
    r2.append(el("span", "cLab", "作るのに要る材料:"), depthToggle());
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
  let av = null;
  if (showAv) {
    av = npcAvatar(it.n);
    wrap.append(av);
  } else wrap.append(el("div", "avatarSpace"));
  // 品のアイコンは顔と同じ大きさで横に並べ、名前と値段はその右にまとめる
  const big = qtyIcon(itemIcon(it.g) || el("span", "itemIcon noIcon"), it.gq);
  big.classList.add("rowIcon", "findLink");
  big.title = `${it.g}の使い道・手に入れ方`;
  big.onclick = e => { e.stopPropagation(); openItem(it.g, useCount(it.g) ? "use" : "get"); };
  wrap.append(big);
  const txt = el("div", "itxt");
  const t1 = el("div", "tName");
  const gl = el("span", "findLink");
  gl.append(document.createTextNode(it.g));
  gl.title = `${it.g}の使い道・手に入れ方`;
  gl.onclick = e => { e.stopPropagation(); openItem(it.g, useCount(it.g) ? "use" : "get"); };
  t1.append(gl, el("span", "qty", ` ×${it.gq}`));
  const uses = useCount(it.g);
  if (uses) t1.append(el("span", "useCnt", `使い道 ${uses}`));
  txt.append(t1);
  const meta = el("div", "meta");
  if (it.c) {
    const cs = el("span", "cost", "← ");
    const ci = itemIcon(it.c);
    if (ci) cs.append(ci);
    cs.append(document.createTextNode(it.c === "ゴールド" ? `${fmtN(it.cq)}G` : `${it.c} ×${it.cq}`));
    if (it.c !== "ゴールド") {
      cs.classList.add("findLink");
      cs.title = `${it.c}の手に入れ方`;
      cs.onclick = e => { e.stopPropagation(); openItem(it.c, "get"); };
    }
    meta.append(cs);
  }
  if (ss.sort !== "town") meta.append(el("span", "badge npc", `${it.t}・${it.n}`));
  else if (showAv) meta.append(el("span", "badge npc", it.n));
  const rl = { daily: "毎日", mon: "週", wed: "水曜", none: "1回きり" }[it.reset];
  meta.append(el("span", "badge", it.reset === "none" ? rl : `${rl}${it.max}回`));
  if (it.scope === "account") meta.append(el("span", "badge acct", "サーバー共通"));
  if (it.ok && edit) { const b = el("span", "badge ok", "録画で確認"); b.title = `${it.ok} にゲーム画面で確かめた個数・回数・値段`; meta.append(b); }
  if (it.note) meta.append(el("span", "note", it.note));
  txt.append(meta);
  const rcp = it.c && recipeOf(it.c);
  if (rcp) {
    const rl = el("div", "recipeLine");
    const n = crafts(it.c, it.cq), y = yieldOf(it.c);
    const deep = deepMats();
    const mats = deep ? [...baseNeeds(new Map([[it.c, it.cq]]))] : rcp.map(([k, q]) => [k, q * n]);
    const lb = el("button", "cLab depthMini", (deep ? "最小単位" : y > 1 ? `材料（加工${n}回）` : "材料") + " ⇄");
    lb.title = deep ? "押すと一次の材料（生クリームなど）に戻す" : "押すと作れない材料まで分解して出す";
    lb.onclick = e => { e.stopPropagation(); const s = shopState(); s.matDepth = deep ? "first" : "base"; save(); render(); };
    rl.append(lb);
    mats.forEach(([k, q]) => {
      const m = el("span", "rMat findLink");
      const ic = itemIcon(k);
      if (ic) m.append(ic);
      m.append(document.createTextNode(`${k}${fmtN(q)}`));
      m.onclick = e => { e.stopPropagation(); openItem(k, "get"); };
      rl.append(m);
    });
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
  const doneBy = new Set();   // 終わった（または対象外の）キャラ
  for (const ch of state.chars) {
    const td = el("td", "cell" + (ch.off ? " charOff" : ""));
    if (off.includes(ch.id)) {
      doneBy.add(ch.id);
      td.classList.add("off");
      td.textContent = edit ? "対象外" : "—";
    } else {
      const v = getVal(it, ch);
      const b = el("button", "chk");
      b.textContent = it.max > 1 ? `${v}/${it.max}` : (v ? "✓" : "");
      if (v >= it.max) { b.classList.add("done"); doneBy.add(ch.id); }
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
  return { tr, doneAll, doneBy, cnt, done, it, av };
}

// 同じ人のところで交換する品（2つ以上）は、顔を押すとキャラごとにまとめてチェックできる小窓を出す
function bulkAvatar(av, list, ss) {
  const w = el("span", "bulkAv");
  av.replaceWith(w);
  const mark = el("span", "bulkMark", "✓");
  w.append(av, mark);
  w.title = `${list[0].n}の${list.length}品をキャラごとにまとめてチェック`;
  w.onclick = e => { e.stopPropagation(); openBulk(w, list, ss); };
  return w;
}
function openBulk(anchor, list, ss) {
  closeBulk();
  const pop = el("div", "bulkPop");
  pop.id = "bulkPop";
  const fill = () => {
    pop.innerHTML = "";
    pop.append(el("div", "bpHead", `${list[0].n}の${list.length}品をまとめて`));
    const grid = el("div", "bpGrid");
    for (const ch of state.chars) {
      const mine = list.filter(it => !(ss.off[it.id] || []).includes(ch.id));
      const d = mine.filter(it => getVal(it, ch) >= it.max).length;
      const all = mine.length && d === mine.length;
      const b = el("button", "bpBtn" + (all ? " done" : d ? " part" : "") + (ch.off ? " charOff" : ""));
      b.append(el("span", null, ch.name), el("small", null, mine.length ? (all ? "✓ 済み" : `${d}/${mine.length}`) : "—"));
      b.disabled = !mine.length;
      b.title = all ? `${ch.name}の分を全部未チェックに戻す` : `${ch.name}の分を全部チェック`;
      b.onclick = e => {
        e.stopPropagation();
        for (const it of mine) setVal(it, ch, all ? 0 : it.max);
        render(); fill();
      };
      grid.append(b);
    }
    pop.append(grid);
  };
  fill();
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const left = Math.min(r.left + scrollX, scrollX + document.documentElement.clientWidth - pop.offsetWidth - 8);
  pop.style.left = Math.max(8, left) + "px";
  pop.style.top = (r.bottom + scrollY + 4) + "px";
  pop.onclick = e => e.stopPropagation();
  setTimeout(() => document.addEventListener("click", closeBulk, { once: true }));
}
function closeBulk() { document.getElementById("bulkPop")?.remove(); }
document.addEventListener("keydown", e => { if (e.key === "Escape") closeBulk(); });

function renderShop() {
  const ss = shopState();
  const edit = $("#editMode").checked;
  const hideM = hideMode();
  const hidden = r => hideM && (hideM === "all" ? r.doneAll : r.doneBy.has(hideM));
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
  const help = el("details", "help");
  help.append(el("summary", null, "使い方"));
  for (const t of [
    "☆ を押すと「ピン止め」に入ります。ふだんはピン止めした品だけを見て、残りの支払いを合計できます。",
    "マスを押すと買い切り、右クリックで1つ戻します。",
    "「サーバー共通」は1人が買うと全員分が埋まる品です（メインが買うとサブは買えない）。",
    "品名・払う品・材料を押すと、手に入れ方と使い道が出ます。品物を一覧で見るときは「アイテム」タブへ。",
    "材料の横の「一次 / 最小単位」（品の行では「材料 ⇄」）で、料理・加工品の材料をそのまま出すか、作れないものまで分解して出すかを切り替えます。いちばん下に、ピン止めした品に要るもの全部の一覧があります。",
    "表の上のキャラ名を押すと、そのキャラを灰色にして合計から外します。",
    "同じ人の品が2つ以上並ぶところは、顔（右下に ✓ の印）を押すと、キャラごとにその人の分をまとめてチェックできます（全部済みなら全部戻します）。",
    "上の「終わった行を隠す」でキャラを選ぶと、そのキャラが終わった行だけを隠します（例：サブ3がまだの行だけを見る）。",
  ]) help.append(el("p", null, t));
  view.append(help);
  if (edit) view.append(el("p", "hint", "編集モード: マスを押すとそのキャラを対象外にします。「隠す」でその行を普段は出さないようにします。街の並び（移動順）は ▲▼ で変えられます。"));

  const PERIOD = { daily: ["daily"], weekly: ["mon", "wed"], once: ["none"] };
  const perOk = it => ss.period === "all" || PERIOD[ss.period].includes(it.reset);
  const items = (ss.pinOnly
    ? SHOP.filter(it => ss.pins[it.id])
    : SHOP.filter(it => ss.cats.includes(it.cat) && (edit || !ss.hidden[it.id]))).filter(perOk);
  const total = remainCost(items, ss);
  // 残りの支払いの合計はピン止めのときだけ（全品だと長くなりすぎる）
  if (ss.pinOnly && total.size) view.append(costBlock(total, "残りの支払い（ピン止め）:", "costTotal"));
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
  // 目次: 街（または種類）の名前を押すとそこへ飛ぶ。画面の上に出しっぱなしにする
  const toc = el("nav", "toc");
  const tocLinks = [];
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
    const doneChars = new Set();   // この街（今の絞り込みで見えている品）を全部終えたキャラ
    activeChars().forEach(ch => {
      let c = 0, d = 0;
      g.items.forEach(it => {
        if ((ss.off[it.id] || []).includes(ch.id) || ss.hidden[it.id]) return;
        c++; if (getVal(it, ch) >= it.max) d++;
      });
      if (c && c === d) doneChars.add(ch.id);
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
    if (gc.size) box.append(costBlock(gc, "残り:", "costLine", false));

    const table = el("table");
    table.style.setProperty("--n", state.chars.length + (edit ? 1 : 0));
    const tr0 = el("tr");
    tr0.append(el("th", "taskName"));
    for (const ch of state.chars) {
      const th = charHead(ch);
      if (doneChars.has(ch.id)) { th.classList.add("colDone"); th.title = `${ch.name}はこの街の分が全部終わり（${th.title}）`; }
      tr0.append(th);
    }
    if (edit) tr0.append(el("th"));
    table.append(tr0);
    // 終えたキャラの列は薄い緑にする
    state.chars.forEach((ch, i) => {
      if (doneChars.has(ch.id)) rows.forEach(r => r.tr.children[i + 1]?.classList.add("colDone"));
    });
    // 同じ人の品が2つ以上続くところは、顔を押すとまとめてチェックできる
    for (let i = 0; i < rows.length;) {
      let j = i;
      while (j < rows.length && rows[j].it.t + rows[j].it.n === rows[i].it.t + rows[i].it.n) j++;
      const run = rows.slice(i, j), shown = run.filter(r => !hidden(r));
      let head = run[0].av;
      if (head && !edit && run.length >= 2) head = bulkAvatar(head, run.map(r => r.it), ss);
      // 先頭の行が隠れたときは、顔を最初に見えている行へ移す
      if (head && shown.length && shown[0] !== run[0]) {
        const sp = shown[0].tr.querySelector(".avatarSpace");
        if (sp) { run[0].tr.querySelector(".itemLine")?.prepend(el("div", "avatarSpace")); sp.replaceWith(head); }
      }
      shown.forEach(r => table.append(r.tr));
      i = j;
    }
    const wrap = el("div", "tableWrap");
    wrap.append(table);
    box.append(wrap);
    view.append(box);
    const a = el("button", "tocLink" + (complete ? " done" : "") + (box.classList.contains("current") ? " cur" : ""), g.name);
    a.onclick = () => { box.open = true; box.scrollIntoView({ behavior: "smooth", block: "start" }); };
    tocLinks.push([a, box]);
  });
  if (tocLinks.length > 1) {
    toc.append(...tocLinks.map(([a]) => a));
    tocLinks[0][1].before(toc);
  }
  const pinned = SHOP.filter(it => ss.pins[it.id]).filter(perOk);
  if (pinned.length) view.append(pinnedNeeds(pinned, ss));
  tocSpy = tocLinks.length > 1 ? tocLinks : [];   // 目次を出さないときは見張らない
  spyToc();
}
// 目次: いま画面に出ている街（種類）の名前を色付けする
let tocSpy = [];
function spyToc() {
  if (!tocSpy.length || !tocSpy[0][1].isConnected) return;
  const navH = (document.querySelector("nav.toc")?.offsetHeight || 0) + 8;
  let cur = tocSpy[0];
  for (const t of tocSpy) if (t[1].getBoundingClientRect().top <= navH + 4) cur = t;
  for (const t of tocSpy) t[0].classList.toggle("vis", t === cur);
  if (cur[0].classList.contains("vis")) {
    const nav = cur[0].parentElement, a = cur[0];
    if (a.offsetLeft < nav.scrollLeft || a.offsetLeft + a.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = a.offsetLeft - 8;
  }
}
addEventListener("scroll", () => requestAnimationFrame(spyToc), { passive: true });

// ピン止めした品をそろえるのに要るもの全部（買った分も含む）を、種類ごとに分けて出す
const NEED_GROUPS = [["料理", "料理"], ["加工品", "加工品"], ["材料", "材料"], ["通貨", "ゴールド・通貨"], ["", "そのほか"]];
function pinnedNeeds(list, ss) {
  const full = remainCost(list, ss, true), rem = remainCost(list, ss);
  const all = new Map(full), left = new Map(rem);
  for (const [k, v] of recipeNeeds(full)) all.set(k, (all.get(k) || 0) + v);
  for (const [k, v] of recipeNeeds(rem)) left.set(k, (left.get(k) || 0) + v);
  const box = el("section", "sec needList");
  const h = el("h2", "needHead", "ピン止めした品に要るもの（全部）");
  h.append(depthToggle());
  box.append(h);
  box.append(el("p", "hint", deepMats()
    ? "料理・加工品の材料は、作れないもの（最小単位）まで分解しています。"
    : "料理・加工品の材料はそのまま出しています（生クリームなど）。「最小単位」で分解できます。"));
  needRows(box, all, left);
  return box;
}

// 要るものを、料理・加工品・材料（小分類ごと）・通貨に分けて行にする。left があれば、そろった分を薄く出す
function needRows(box, all, left = null) {
  const cat = catalog();
  const groupOf = k => {
    if (k === "ゴールド") return "通貨";
    const x = cat.get(k);
    if (recipeOf(k) && !PROC[k]) return "料理";
    const g = x?.major || "";
    return NEED_GROUPS.some(([n]) => n === g) ? g : "";
  };
  // 加工品・材料は小分類（食材・丸太など）ごとに行を分ける
  const rowsOf = g => {
    const keys = [...all.keys()].filter(k => groupOf(k) === g);
    if (g !== "加工品" && g !== "材料") return keys.length ? [[null, keys]] : [];
    return (ITEM_SUBS[g] || []).map(sub => [sub, keys.filter(k => cat.get(k)?.sub === sub)])
      .concat([[g, keys.filter(k => !(ITEM_SUBS[g] || []).includes(cat.get(k)?.sub))]]).filter(([, L]) => L.length);
  };
  for (const [g, label] of NEED_GROUPS) {
    rowsOf(g).forEach(([sub, keys], i) => {
      keys.sort((a, b) => (b === "ゴールド") - (a === "ゴールド") || a.localeCompare(b, "ja"));
      const row = el("div", "needGroup g-" + (g || "other") + (i ? " cont" : ""));
      const lab = el("div", "needLab");
      if (!i) lab.append(el("b", null, label));
      if (sub && sub !== g && sub !== label) lab.append(el("span", "needSub", sub));
      row.append(lab);
      const wrap = el("div", "needItems");
      for (const k of keys) {
        const c = chip(k, all.get(k));
        if (left) {
          const l = left.get(k) || 0;
          if (!l) c.classList.add("got");
          else if (l < all.get(k)) c.append(el("span", "needLeft", `残り${fmtN(l)}`));
        }
        wrap.append(c);
      }
      row.append(wrap);
      box.append(row);
    });
  }
}

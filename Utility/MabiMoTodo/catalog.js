"use strict";
// 「アイテム」タブ（品物の一覧）と、品物を押したときに開く詳細（手に入れ方・使い道）。
// shop.js の SHOP / recipeOf / yieldOf / crafts / allRecipes / chip / itemIcon と app.js の el / $ を使う

// ---- 分類 ----
const ITEM_MAJORS = ["加工品", "料理", "材料", "強化", "消耗品", "デコ・設計図", "交換用の品", "通貨", "その他"];
const CURRENCIES = new Set(["ハートトークン", "魔物退治の証", "グラスギブネンの証", "昇級結晶（赤）", "昇級結晶（紫）", "クラスマスターメダル"]);
const BUGS_EXTRA = new Set(["白氷コガネムシ"]);
const FISH = new Set(["ブリフネ鯉", "銀鮒", "虹色マス", "アユ", "サバ", "サケ", "ナマズ", "スズキ", "真愛魚", "闇の幽霊魚", "チョウチンアンコウ"]);
const DISH_EXTRA = new Set(["ケイティンの特製全粒粉パン", "グリニスの手作りケーキ", "グリニスのアップルミルクティー", "チーズパン", "エッグサンドイッチ", "ポテトスープ", "健康ドリンク"]);
// 小分類の並び
const ITEM_SUBS = {
  加工品: ["金属", "木材", "革", "生地・シルク", "ポーションの材料", "食材の加工品"],
  料理: ["料理"],
  材料: ["鉱石", "丸太・樹液", "生皮", "羊毛・糸", "キノコ・草花", "虫", "魚", "食材", "そのほかの材料"],
  強化: ["強化"],
  消耗品: ["消耗品", "キャンプファイア"],
  "デコ・設計図": ["設計図", "デコ"],
  交換用の品: ["交換用の品"],
  通貨: ["通貨"],
  その他: ["掲示板のスクロール", "その他"],
};

// 品物ごとの情報（手に入る交換・作り方・使い道）をまとめて作る
let CATALOG = null;
function catalog() {
  if (CATALOG) return CATALOG;
  const items = new Map();
  const get = n => {
    if (!items.has(n)) items.set(n, { name: n, src: [], uses: [], madeOf: null, partOf: [] });
    return items.get(n);
  };
  for (const it of SHOP) {
    get(it.g).src.push(it);
    if (it.c && it.c !== "ゴールド") get(it.c).uses.push(it);
  }
  for (const [d, r] of allRecipes()) {
    const base = baseName(d);
    const x = get(base);
    if (!x.madeOf) x.madeOf = r;
    for (const [m, q] of r) {
      const mx = get(m);
      if (!mx.partOf.some(p => p.name === base)) mx.partOf.push({ name: base, q });
    }
  }
  for (const x of items.values()) [x.major, x.sub] = classify(x);
  CATALOG = items;
  return items;
}

function classify(x) {
  const n = x.name;
  const cats = new Set(x.src.map(it => it.cat));
  const barterOnly = x.src.length && x.src.every(it => it.c && it.c !== "ゴールド");
  if (CURRENCIES.has(n)) return ["通貨", "通貨"];
  if (/スクロール（/.test(n)) return ["その他", "掲示板のスクロール"];
  if (typeof CRAFT !== "undefined" && CRAFT[n]) {
    if (/秘薬|ポーション|包帯/.test(n)) return ["消耗品", "消耗品"];
    if (/キャンプファイア/.test(n)) return ["消耗品", "キャンプファイア"];
    if (n === "釘") return ["材料", "そのほかの材料"];
    return ["その他", "その他"];
  }
  if (PROC[n] || /エキス$/.test(n)) {
    if (/インゴット/.test(n)) return ["加工品", "金属"];
    if (/木材/.test(n)) return ["加工品", "木材"];
    if (/^(上級|最上級)?革\+?$/.test(n)) return ["加工品", "革"];
    if (/生地|シルク/.test(n)) return ["加工品", "生地・シルク"];
    if (/エキス|胞子|の粉$|結晶$|起爆剤|封印された/.test(n)) return ["加工品", "ポーションの材料"];
    return ["加工品", "食材の加工品"];
  }
  if ((typeof RECIPES !== "undefined" && RECIPES[n]) || DISH_EXTRA.has(n)) return ["料理", "料理"];
  if (/インゴット/.test(n)) return ["加工品", "金属"];
  if (/鉱$|石炭|鉱石/.test(n)) return ["材料", "鉱石"];
  if (/丸太|樹液/.test(n)) return ["材料", "丸太・樹液"];
  if (/生皮|タンニン/.test(n)) return ["材料", "生皮"];
  if (/羊毛\+?$|クモの糸/.test(n)) return ["材料", "羊毛・糸"];
  if (FISH.has(n)) return ["材料", "魚"];
  if (/ホタル|チョウ$|ムシ$|幼虫|蜜蝋/.test(n) || BUGS_EXTRA.has(n)) return ["材料", "虫"];
  if (/胞子|キノコ$|キノコの粉|花の粉|ハーブ$|草\+?$|フラワー|花$|モス$|ラベンダー|ネバネバ草|苔$|クローバー/.test(n) && n !== "ハーブ") return ["材料", "キノコ・草花"];
  if (/マナストーン|毒袋|風$|粘土|石ころ|木の枝|魔力が宿る石|怒りの破片|巻き貝|共鳴板/.test(n)) return ["材料", "そのほかの材料"];
  if (cats.has("強化")) return ["強化", "強化"];
  if (cats.has("消耗品")) return ["消耗品", "消耗品"];
  if (cats.has("設計図")) return ["デコ・設計図", "設計図"];
  if (cats.has("デコ")) return ["デコ・設計図", "デコ"];
  if (x.uses.length && barterOnly && !x.partOf.length) return ["交換用の品", "交換用の品"];
  if (x.partOf.length || cats.has("食材")) return ["材料", "食材"];
  if (cats.has("生産")) return ["材料", "そのほかの材料"];
  if (cats.has("その他")) return ["その他", "その他"];
  return ["交換用の品", "交換用の品"];  // 払うときにだけ出てくる品（クエストなどで手に入る）
}

// ---- 「アイテム」タブ ----
function renderItems() {
  const ss = shopState();
  ss.itemMajor ||= "加工品";
  ss.itemPins ||= {};
  const view = $("#itemView");
  view.innerHTML = "";
  const cat = catalog();

  const bar = el("div", "itemBar");
  const inp = el("input");
  inp.type = "search"; inp.placeholder = "名前で探す（例: 上級木材、リンゴ）";
  inp.value = ss.itemQ || "";
  bar.append(inp);
  view.append(bar);
  const chips = el("div", "chips majorChips");
  view.append(chips);
  const body = el("div");
  view.append(body);

  const draw = () => {
    const q = (ss.itemQ || "").trim();
    chips.innerHTML = "";
    chips.hidden = !!q;
    for (const m of [PIN_MAJOR, ...ITEM_MAJORS]) {
      const label = m === PIN_MAJOR ? `★ ピン止め（${Object.keys(ss.itemPins).length}）` : m;
      const b = el("button", "chip" + (ss.itemMajor === m ? " on" : "") + (m === PIN_MAJOR ? " pinChip" : ""), label);
      b.onclick = () => { ss.itemMajor = m; save(); draw(); };
      chips.append(b);
    }
    body.innerHTML = "";
    if (!q && ss.itemMajor === PIN_MAJOR) { drawItemPins(body, draw); return; }
    const list = [...cat.values()].filter(x => q ? x.name.includes(q) : x.major === ss.itemMajor);
    if (!list.length) { body.append(el("p", "empty", "見つかりませんでした。")); return; }
    const subs = q ? ITEM_MAJORS.flatMap(m => ITEM_SUBS[m].map(s => [m, s])) : ITEM_SUBS[ss.itemMajor].map(s => [ss.itemMajor, s]);
    for (const [m, s] of subs) {
      const xs = list.filter(x => x.major === m && x.sub === s);
      if (!xs.length) continue;
      const sec = el("section", "itemSec");
      sec.append(el("h3", null, q ? `${m} › ${s}` : s));
      const grid = el("div", "itemGrid");
      for (const x of sortItems(xs)) grid.append(itemTile(x, draw));
      sec.append(grid);
      body.append(sec);
    }
  };
  inp.oninput = () => { ss.itemQ = inp.value; save(); draw(); };
  draw();
}

// 加工品は段階順（ふつう → + → 上級 → 上級+ → 最上級）、ほかは名前順
function sortItems(xs) {
  const rank = n => (/最上級/.test(n) ? 4 : /上級/.test(n) ? 2 : 0) + (/\+$/.test(n) ? 1 : 0);
  const order = new Map();
  allRecipes().forEach(([d], i) => { const b = baseName(d); if (!order.has(b)) order.set(b, i); });
  return xs.sort((a, b) =>
    (order.has(a.name) && order.has(b.name) ? order.get(a.name) - order.get(b.name) : 0) ||
    rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, "ja"));
}

function howToGet(x) {
  const w = [];
  if (x.src.some(it => it.c === "ゴールド")) w.push("買う");
  if (x.src.some(it => it.c && it.c !== "ゴールド")) w.push("交換");
  if (x.madeOf) w.push("作る");
  return w.join("・");
}

function itemTile(x, redraw) {
  const b = el("button", "itemTile");
  b.append(itemPinStar(x.name, redraw));
  const ic = itemIcon(x.name);
  b.append(ic || el("span", "itemIcon noIcon"));
  const t = el("span", "itTxt");
  t.append(el("span", "itName", x.name));
  const how = howToGet(x);
  if (how) t.append(el("span", "itHow", how));
  b.append(t);
  b.onclick = () => openItem(x.name);
  return b;
}

// ---- アイテムのピン止め（作りたい品を並べ、要る材料を一次・最小単位で出す） ----
const PIN_MAJOR = "★";
function itemPinStar(name, redraw) {
  const ss = shopState();
  ss.itemPins ||= {};
  const on = name in ss.itemPins;
  const s = el("span", "itPin" + (on ? " on" : ""), on ? "★" : "☆");
  s.title = on ? "ピン止めを外す" : "ピン止め（作りたい品の材料をまとめて出す）";
  s.onclick = e => {
    e.stopPropagation();
    if (on) delete ss.itemPins[name]; else ss.itemPins[name] = 1;
    save();
    if (redraw) redraw(); else render();
  };
  return s;
}

function drawItemPins(body, redraw) {
  const ss = shopState();
  const names = Object.keys(ss.itemPins);
  if (!names.length) {
    body.append(el("p", "empty", "ピン止めした品はありません。品の左上の ☆ を押すと、ここに集まります。"));
    return;
  }
  const sec = el("section", "itemSec");
  sec.append(el("h3", null, "作りたい品（個数を変えられます）"));
  const list = el("div", "pinItems");
  for (const n of names) {
    const row = el("div", "pinItem");
    row.append(itemPinStar(n, redraw));
    const ic = itemIcon(n);
    row.append(ic || el("span", "itemIcon noIcon"));
    const nm = el("span", "pinName findLink", n);
    nm.onclick = () => openItem(n);
    row.append(nm);
    const minus = el("button", "small", "−"), plus = el("button", "small", "＋");
    const inp = el("input", "pinQty");
    inp.type = "number"; inp.min = 1; inp.value = ss.itemPins[n];
    const set = v => { ss.itemPins[n] = Math.max(1, Math.round(v) || 1); save(); redraw(); };
    minus.onclick = () => set(ss.itemPins[n] - 1);
    plus.onclick = () => set(ss.itemPins[n] + 1);
    inp.onchange = () => set(+inp.value);
    const qty = el("span", "pinQtyBox");
    qty.append(minus, inp, el("span", null, "個"), plus);
    row.append(qty);
    if (!recipeOf(n)) row.append(el("span", "note", "作れない品（そのまま集める）"));
    list.append(row);
  }
  sec.append(list);
  body.append(sec);

  // 要るもの：作れる品は材料に分け、作れない品はそのまま数える
  const want = new Map(names.map(n => [n, ss.itemPins[n]]));
  const all = recipeNeeds(new Map([...want].filter(([n]) => recipeOf(n))));
  for (const [n, v] of want) if (!recipeOf(n)) all.set(n, (all.get(n) || 0) + v);
  const box = el("section", "sec needList");
  const h = el("h2", "needHead", "作るのに要るもの");
  h.append(depthToggle());
  box.append(h);
  box.append(el("p", "hint", deepMats()
    ? "作れる材料（生クリームなど）も、作れないもの（最小単位）まで分解しています。"
    : "料理・加工品に直接使う材料です（生クリームなど）。「最小単位」で作れないものまで分解します。"));
  needRows(box, all);
  body.append(box);
}

// ---- 詳細ダイアログ ----
let itemHist = [];
function openItem(name, tab) {
  const dlg = $("#itemDialog");
  if (!dlg.open) { itemHist = []; dlg.showModal(); }
  itemHist.push({ name, tab });
  drawItem();
}

// 枠の外を押したら閉じる
document.addEventListener("click", e => {
  const d = $("#itemDialog");
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
});
function drawItem() {
  const dlg = $("#itemDialog");
  const cur = itemHist.at(-1);
  const x = catalog().get(cur.name) || { name: cur.name, src: [], uses: [], madeOf: null, partOf: [], major: "", sub: "" };
  dlg.innerHTML = "";
  const head = el("div", "idHead");
  if (itemHist.length > 1) {
    const back = el("button", "small idBack", "← 戻る");
    back.onclick = () => { itemHist.pop(); drawItem(); };
    head.append(back);
  }
  const ic = itemIcon(x.name);
  head.append(ic || el("span", "itemIcon noIcon"));
  const ht = el("div", "idTitle");
  ht.append(el("b", null, x.name));
  if (x.major) ht.append(el("span", "idCat", x.major === x.sub ? x.major : `${x.major} › ${x.sub}`));
  head.append(ht);
  head.append(itemPinStar(x.name, () => { drawItem(); if (!$("#itemView").hidden) renderItems(); }));
  const close = el("button", "small idClose", "閉じる");
  close.onclick = () => dlg.close();
  head.append(close);
  dlg.append(head);

  const nGet = x.src.length + (x.madeOf ? 1 : 0);
  const viaUses = viaDishUses(x);
  const nUse = x.uses.length + viaUses.length + x.partOf.length;
  let tab = cur.tab || (nGet ? "get" : "use");
  const tabs = el("div", "seg idTabs");
  for (const [k, label, n] of [["get", "手に入れる", nGet], ["use", "使い道", nUse]]) {
    const b = el("button", tab === k ? "on" : "", n ? `${label}（${n}）` : label);
    b.disabled = !n;
    b.onclick = () => { cur.tab = k; drawItem(); };
    tabs.append(b);
  }
  dlg.append(tabs);
  const body = el("div", "idBody");
  dlg.append(body);

  if (tab === "get") {
    if (!nGet) body.append(el("p", "hint", "このデータには手に入る場所がありません（クエスト・採集・ドロップなど）。"));
    if (x.src.length) {
      body.append(el("h3", null, "交換・購入"));
      const ul = el("ul", "fList");
      sortByTown(x.src).forEach(it => ul.append(sourceLine(it)));
      body.append(ul);
    }
    if (x.madeOf) {
      const y = yieldOf(x.name);
      body.append(el("h3", null, y > 1 ? `作る（1回で${y}個できる）` : "作る"));
      const ul = el("ul", "matList");
      x.madeOf.forEach(([m, q]) => ul.append(materialLine(m, q)));
      body.append(ul);
      if (PROC[x.name]?.alt) body.append(el("p", "hint", PROC[x.name].alt));
    }
  } else {
    if (x.partOf.length) {
      body.append(el("h3", null, "材料になる料理・加工品"));
      const row = el("div", "cRow");
      x.partOf.forEach(p => { const c = chip(p.name, 0); c.lastChild.textContent = `${p.name}（${x.name}×${fmtN(p.q)}）`; c.onclick = e => { e.stopPropagation(); openItem(p.name); }; row.append(c); });
      body.append(row);
    }
    if (x.uses.length) {
      body.append(el("h3", null, "払って交換できる品"));
      const ul = el("ul", "fList");
      sortByTown(x.uses).forEach(it => ul.append(findItemLine(it)));
      body.append(ul);
    }
    if (viaUses.length) {
      body.append(el("h3", null, `${x.name}を使う料理・加工品で交換できる品`));
      const ul = el("ul", "fList");
      viaUses.forEach(([it, per]) => {
        const li = findItemLine(it);
        li.querySelector(".fRow").append(el("span", "fNeed", `＝ ${x.name} 計×${fmtN(crafts(it.c, it.cq) * per)}`));
        ul.append(li);
      });
      body.append(ul);
    }
  }
}

function viaDishUses(x) {
  const out = [];
  const cat = catalog();
  for (const p of x.partOf) for (const it of cat.get(p.name)?.uses || []) out.push([it, p.q]);
  return sortByTown(out.map(([it]) => it)).map(it => out.find(o => o[0] === it));
}

function sortByTown(list) {
  const ss = shopState();
  return [...list].sort((a, b) => ss.towns.indexOf(a.t) - ss.towns.indexOf(b.t));
}

// 手に入る交換1件: 人の顔・払う品・回数
function sourceLine(it) {
  const ss = shopState();
  const li = el("li", "fLine");
  li.append(npcAvatar(it.n, 40));
  const body = el("div", "fBody");
  const row = el("div", "fRow");
  if (it.c) row.append(bigItem(it.c, it.cq, recipeOf(it.c) ? "dish" : ""));
  if (it.gq > 1) row.append(el("span", "fArrow", `→ ${fmtN(it.gq)}個`));
  body.append(row);
  body.append(lineMeta(it));
  li.append(body);
  li.append(pinButton(it, ss));
  return li;
}

function lineMeta(it) {
  const meta = el("div", "meta");
  const rl = { daily: "毎日", mon: "週", wed: "水曜", none: "1回きり" }[it.reset];
  meta.append(el("span", "badge npc", `${it.t}・${it.n}`), el("span", "badge", it.reset === "none" ? rl : `${rl}${it.max}回`));
  if (it.scope === "account") meta.append(el("span", "badge acct", "サーバー共通"));
  return meta;
}

function pinButton(it, ss) {
  const pinned = !!ss.pins[it.id];
  const pin = el("button", "pin" + (pinned ? " on" : ""), pinned ? "★" : "☆");
  pin.title = pinned ? "ピンを外す" : "ピン止め（街めぐりの「ピン止め」に出る）";
  pin.onclick = e => { e.stopPropagation(); if (pinned) delete ss.pins[it.id]; else ss.pins[it.id] = true; save(); render(); drawItem(); };
  return pin;
}

// 材料1つ: 名前と数、その横にどこで手に入るか
function materialLine(m, q) {
  const li = el("li", "matLine");
  li.append(bigItem(m, q));
  const x = catalog().get(m);
  const where = el("div", "matWhere");
  const src = x ? sortByTown(x.src) : [];
  src.slice(0, 3).forEach(it => {
    const s = el("span", "wSrc");
    s.append(npcAvatar(it.n, 22), document.createTextNode(`${it.n} `));
    const wc = el("span", "wCost");
    const gi = it.c === "ゴールド" && itemIcon("ゴールド");
    if (gi) wc.append(gi);
    wc.append(document.createTextNode(it.c === "ゴールド" ? `${fmtN(it.cq)}G` : `${it.c}×${fmtN(it.cq)}`));
    s.append(wc);
    s.onclick = () => openItem(m, "get");
    where.append(s);
  });
  if (src.length > 3) where.append(el("span", "wMore", `ほか${src.length - 3}か所`));
  if (x?.madeOf) { const s = el("span", "wMake", "作れる ›"); s.onclick = () => openItem(m, "get"); where.append(s); }
  if (!src.length && !x?.madeOf) where.append(el("span", "wNone", "採集・ドロップなど"));
  li.append(where);
  return li;
}

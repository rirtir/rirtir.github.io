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
    const chars = state.chars.filter(ch => !off.includes(ch.id));
    const targets = it.scope === "account" ? chars.slice(0, 1) : chars;
    let n = 0;
    for (const ch of targets) n += Math.max(0, it.max - getVal(it, ch));
    if (n) m.set(it.c, (m.get(it.c) || 0) + n * it.cq);
  }
  return m;
}
const fmtN = n => n.toLocaleString("ja-JP");
const recipeOf = name => (typeof RECIPES !== "undefined" && RECIPES[name]) || null;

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
  if (typeof RECIPES !== "undefined") for (const [d, r] of Object.entries(RECIPES)) { set.add(d); r.forEach(([k]) => set.add(k)); }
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

// 交換1件を1行で
function findItemLine(it, extra) {
  const ss = shopState();
  const li = el("li", "fLine");
  const pinned = !!ss.pins[it.id];
  const pin = el("button", "pin" + (pinned ? " on" : ""), pinned ? "★" : "☆");
  pin.title = pinned ? "ピンを外す" : "ピン止め";
  pin.onclick = () => { if (pinned) delete ss.pins[it.id]; else ss.pins[it.id] = true; save(); render(); };
  li.append(pin);
  const g = el("span", "fGet");
  const ic = itemIcon(it.g);
  if (ic) g.append(ic);
  g.append(document.createTextNode(`${it.g} ×${it.gq}`));
  li.append(g);
  if (it.c) {
    const cs = el("span", "cost", "← ");
    const ci = it.c !== "ゴールド" && itemIcon(it.c);
    if (ci) cs.append(ci);
    cs.append(document.createTextNode(it.c === "ゴールド" ? `${fmtN(it.cq)}G` : `${it.c} ×${it.cq}`));
    li.append(cs);
  }
  if (extra) li.append(el("span", "fNeed", extra));
  const rl = { daily: "毎日", mon: "週", wed: "水曜", none: "1回きり" }[it.reset];
  li.append(el("span", "badge npc", `${it.t}・${it.n}`), el("span", "badge", it.reset === "none" ? rl : `${rl}${it.max}回`));
  if (it.scope === "account") li.append(el("span", "badge acct", "サーバー共通"));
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
  const sec = (title, n) => { const d = el("div", "fSec"); d.append(el("h3", null, `${title}（${n}）`)); return d; };
  const list = items => { const ul = el("ul", "fList"); items.forEach(li => ul.append(li)); return ul; };
  let any = false;

  // 料理ならレシピ
  const own = recipeOf(q);
  if (own) {
    const d = el("div", "fSec");
    d.append(el("h3", null, "作るのに要る材料（1個分）"));
    const row = el("div", "cRow");
    own.forEach(([k, n]) => row.append(chip(k, n)));
    d.append(row);
    box.append(d); any = true;
  }
  // そのまま払う交換
  const direct = SHOP.filter(it => it.c === q);
  if (direct.length) {
    const d = sec(`${q}で払う交換`, direct.length);
    d.append(list(direct.map(it => findItemLine(it))));
    box.append(d); any = true;
  }
  // それを使う料理と、その料理で払う交換
  const dishes = typeof RECIPES === "undefined" ? [] :
    Object.entries(RECIPES).map(([d, r]) => [d, (r.find(([k]) => k === q) || [])[1]]).filter(([, n]) => n);
  if (dishes.length) {
    const d = sec(`${q}を使う料理`, dishes.length);
    const row = el("div", "cRow");
    dishes.sort((a, b) => b[1] - a[1]).forEach(([dn, n]) => {
      const c = chip(dn, n);
      c.lastChild.textContent = `${dn}（1個に${q}×${n}）`;
      row.append(c);
    });
    d.append(row);
    box.append(d); any = true;
    const via = [];
    dishes.forEach(([dn, n]) => SHOP.filter(it => it.c === dn).forEach(it => via.push([it, n * it.cq])));
    if (via.length) {
      const d2 = sec(`${q}を使う料理で払う交換`, via.length);
      d2.append(list(via.sort((a, b) => b[1] - a[1]).map(([it, n]) => findItemLine(it, `1回で${q}×${fmtN(n)}`))));
      box.append(d2);
    }
  }
  // 手に入る店
  const src = SHOP.filter(it => it.g === q);
  if (src.length) {
    const d = sec(`${q}が手に入る店`, src.length);
    d.append(list(src.map(it => findItemLine(it))));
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
    for (const [ing, q] of r) need.set(ing, (need.get(ing) || 0) + q * v);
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
    r2.append(el("span", "cLab", "料理の材料:"));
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
  const ic = itemIcon(it.g);
  if (ic) t1.append(ic);
  t1.append(document.createTextNode(it.g), el("span", "qty", ` ×${it.gq}`));
  txt.append(t1);
  const meta = el("div", "meta");
  if (it.c) {
    const cs = el("span", "cost", "← ");
    const ci = it.c !== "ゴールド" && itemIcon(it.c);
    if (ci) cs.append(ci);
    cs.append(document.createTextNode(it.c === "ゴールド" ? `${fmtN(it.cq)}G` : `${it.c} ×${it.cq}`));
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
    rl.append(el("span", "cLab", `${it.c}${it.cq > 1 ? ` ×${it.cq}` : ""}の材料:`));
    rcp.forEach(([k, q]) => rl.append(chip(k, q * it.cq)));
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
    const td = el("td", "cell");
    if (off.includes(ch.id)) {
      td.classList.add("off");
      td.textContent = edit ? "対象外" : "—";
    } else {
      const v = getVal(it, ch);
      const b = el("button", "chk");
      b.textContent = it.max > 1 ? `${v}/${it.max}` : (v ? "✓" : "");
      if (v >= it.max) b.classList.add("done");
      else { doneAll = false; if (v > 0) b.classList.add("part"); }
      cnt++; if (v >= it.max) done++;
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
  view.append(el("p", "hint", "「サーバー共通」の品は、1人が買うと全キャラ分にチェックが付きます（メインが買うとサブは買えない品）。印のない品はキャラごとに買えます。「録画で確認」の品は、ゲーム画面で個数・回数・値段を確かめています。品物・材料のチップを押すと、その使い道を逆引きできます。人のアイコンを押すと、スクリーンショットから顔を登録できます。"));
  if (edit) view.append(el("p", "hint", "編集モード: マスを押すとそのキャラを対象外にします。「隠す」でその行を普段は出さないようにします。街の並び（移動順）は ▲▼ で変えられます。"));

  const PERIOD = { daily: ["daily"], weekly: ["mon", "wed"], once: ["none"] };
  const perOk = it => ss.period === "all" || PERIOD[ss.period].includes(it.reset);
  const items = (ss.pinOnly
    ? SHOP.filter(it => ss.pins[it.id])
    : SHOP.filter(it => ss.cats.includes(it.cat) && (edit || !ss.hidden[it.id]))).filter(perOk);
  const total = remainCost(items, ss);
  if (total.size) view.append(costBlock(total, (ss.pinOnly ? "ピン止めの残り支払い" : "表示中の品の残り支払い") + "（全キャラ分）:", "costTotal"));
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
    state.chars.forEach(ch => {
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
    for (const ch of state.chars) tr0.append(el("th", "charHead", ch.name));
    if (edit) tr0.append(el("th"));
    table.append(tr0);
    rows.forEach(r => { if (!(hideDone && r.doneAll)) table.append(r.tr); });
    const wrap = el("div", "tableWrap");
    wrap.append(table);
    box.append(wrap);
    view.append(box);
  });
}

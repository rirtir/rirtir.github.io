// クラスLv：19クラス×キャラのレベル表と、累積Lv（各クラスの一番高いLvを1回ずつ足した数）
// state.classLv = { クラス名: { キャラID: Lv } }
const CLASS_GROUPS = [
  ["戦士系統", ["戦士", "大剣戦士", "剣術士"]],
  ["弓使い系統", ["弓使い", "クロスボウ使い", "ロングボウ使い"]],
  ["魔法使い系統", ["魔法使い", "火炎術師", "氷結術師", "電撃術師"]],
  ["ヒーラー系統", ["ヒーラー", "司祭", "修道士"]],
  ["吟遊詩人系統", ["吟遊詩人", "ダンサー", "楽師"]],
  ["盗賊系統", ["盗賊", "格闘家", "デュアルブレイド"]],
];
const CLASS_LV_CAP = 65;
// 累積Lvでもらえる称号（同じサーバー内）
const LV_TITLES = [
  [100, "チャレンジする", "防御力+15"],
  [200, "才能豊かな", "最大HP+135"],
  [675, "多芸多才", "攻撃力+275・防御力+275"],
  [975, "万能の天才", "攻撃力+275・防御力+275・最大HP+800"],
];
// Lv1 から各Lvに上がるまでに要る精霊の痕跡（累計。1個＝クラス経験値2万）。添字がLv（0番は使わない）
// 韓国版の経験値表（mabinogi.begchi.com、日本版の攻略記事でも同じ数）から
const TRACE_CUM = [0,0,1,2,3,4,6,8,10,13,16,19,22,25,29,32,35,39,42,46,50,57,64,72,79,88,96,105,114,123,133,143,235,328,529,879,1424,1986,2565,3161,3774,4502,5272,6089,6955,7873,8846,9985,11317,12875,14699,16832,19328,22249,25666,29663,34341,39813,46216,53708,62472,72727,84726,98764,115188,134405];
// 今のLvから目標Lvまでの痕跡の数（今のLvの途中まで入っている経験値は数えない）
const tracesTo = (from, to) => to <= from ? 0 : TRACE_CUM[Math.min(to, CLASS_LV_CAP)] - TRACE_CUM[Math.max(from, 1)];
// 狭いところ用の短い書き方（1万以上は「1.5万」）
const fmtTrace = n => n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万` : n.toLocaleString("ja-JP");
const fmtExp = e => e >= 1e8 ? `${(e / 1e8).toFixed(1)}億` : `${(e / 1e4).toLocaleString("ja-JP")}万`;
const ALL_CLASSES = CLASS_GROUPS.flatMap(g => g[1]);

function classLvOf(cls, chId) {
  const v = (state.classLv[cls] || {})[chId];
  return Number.isFinite(v) ? v : 0;
}
function classTop(cls) {
  let best = 0, who = [];
  for (const ch of state.chars) {
    const v = classLvOf(cls, ch.id);
    if (v > best) { best = v; who = [ch.id]; } else if (v && v === best) who.push(ch.id);
  }
  return { best, who };
}
// 目標の累積Lvに届くための目安：全クラスの最低ライン L を上げていき、
// すでに L より高いクラスはそのまま数え、低いクラスは L まで上げたとする。合計が目標に届く一番低い L を探す。
// 届いた時に目標を超えた分（端数）は、そのぶんのクラスを L-1 で止めてよい。
function classPlan(goal, tops) {
  const cur = ALL_CLASSES.map(c => tops[c].best);
  const now = cur.reduce((a, b) => a + b, 0);
  const target = {};
  if (now >= goal) { ALL_CLASSES.forEach((c, i) => target[c] = cur[i]); return { done: true, need: 0, line: 0, low: 0, target }; }
  const sumAt = L => cur.reduce((a, v) => a + Math.max(v, L), 0);
  let L = 0;
  while (L < CLASS_LV_CAP && sumAt(L) < goal) L++;
  let extra = sumAt(L) - goal;   // L-1 で止めてよいクラスの数
  // L-1 で止めるのは、今のLvが高い（L に近い）クラスから
  const order = ALL_CLASSES.map((c, i) => [c, cur[i]]).filter(([, v]) => v < L).sort((a, b) => b[1] - a[1]);
  const low = new Set();
  for (const [c, v] of order) { if (!extra) break; if (v <= L - 1) { low.add(c); extra--; } }
  ALL_CLASSES.forEach((c, i) => target[c] = Math.max(cur[i], low.has(c) ? L - 1 : L));
  return { done: false, need: goal - now, line: L, low: low.size, target };
}
const classTotal = () => ALL_CLASSES.reduce((a, c) => a + classTop(c).best, 0);

function renderClassLv() {
  const root = $("#lvView");
  root.innerHTML = "";
  const sum = el("section", "lvSum");
  root.append(sum);

  const help = el("details", "help");
  help.append(el("summary", null, "使い方"));
  help.append(el("p", null, "キャラごとに、ゲームの「プロフィール → クラス」に出ているクラスLvを入れてください。空欄は0として数えます。"));
  help.append(el("p", null, `累積Lvは、同じサーバーのキャラの中で、各クラスの一番高いLvを1回ずつ足した数です（色の付いたマスが数えられているLv）。見習いクラスは数えません。クラスLvの上限は今は${CLASS_LV_CAP}です。`));
  help.append(el("p", null, "同じクラスを2人で上げても、低い方は合計に入りません。合計を伸ばすには、どのキャラでも上げていないクラスや、一番高いLvが低いクラスを上げます。"));
  root.append(help);
  root.append(traceCalc());

  const wrap = el("div", "lvWrap");
  const table = el("table", "lvTable");
  const head = el("tr");
  head.append(el("th", "lvCls", "クラス"));
  for (const ch of state.chars) head.append(el("th", "lvChar", ch.name));
  head.append(el("th", "lvMax", "最高"));
  head.append(el("th", "lvGoal", "目安"));
  head.append(el("th", "lvTrace", "痕跡"));
  table.append(head);

  const inputs = [];   // [cls, chId, input, td]
  const maxCells = {}; // cls → td
  const goalCells = {}; // cls → td（目安）
  const traceCells = {}; // cls → td（痕跡の数）
  const groupTrace = []; // [classes, td]
  const groupCells = []; // [classes, td]
  for (const [gname, classes] of CLASS_GROUPS) {
    const gr = el("tr", "lvGroup");
    const gth = el("th", null, gname);
    gth.colSpan = state.chars.length + 1;
    const gsum = el("td", "lvMax");
    const gtr = el("td", "lvTrace");
    gr.append(gth, gsum, el("td", "lvGoal"), gtr);
    groupTrace.push([classes, gtr]);
    groupCells.push([classes, gsum]);
    table.append(gr);
    for (const cls of classes) {
      const tr = el("tr");
      tr.append(el("th", "lvCls", cls));
      for (const ch of state.chars) {
        const td = el("td", "lvCell");
        const inp = el("input");
        inp.type = "number"; inp.inputMode = "numeric"; inp.min = 0; inp.max = CLASS_LV_CAP;
        inp.title = `${ch.name}の${cls}のLv`;
        const v = classLvOf(cls, ch.id);
        inp.value = v ? v : "";
        inp.oninput = () => {
          let n = parseInt(inp.value, 10);
          const m = (state.classLv[cls] ||= {});
          if (!Number.isFinite(n) || n <= 0) delete m[ch.id];
          else { n = Math.min(n, 99); m[ch.id] = n; }
          if (!Object.keys(m).length) delete state.classLv[cls];
          save(); update();
        };
        inp.onfocus = () => inp.select();
        td.append(inp);
        tr.append(td);
        inputs.push([cls, ch.id, inp, td]);
      }
      const mx = el("td", "lvMax");
      const gl = el("td", "lvGoal");
      tr.append(mx, gl);
      maxCells[cls] = mx;
      goalCells[cls] = gl;
      const tc = el("td", "lvTrace");
      tr.append(tc);
      traceCells[cls] = tc;
      table.append(tr);
    }
  }
  wrap.append(table);
  root.append(wrap);

  function update() {
    const tops = Object.fromEntries(ALL_CLASSES.map(c => [c, classTop(c)]));
    for (const [cls, chId, , td] of inputs) td.classList.toggle("top", tops[cls].who.includes(chId));
    for (const cls of ALL_CLASSES) {
      const b = tops[cls].best;
      maxCells[cls].textContent = b || "–";
      maxCells[cls].classList.toggle("cap", b >= CLASS_LV_CAP);
    }
    for (const [classes, td] of groupCells) td.textContent = `計 ${classes.reduce((a, c) => a + tops[c].best, 0)}`;
    const total = ALL_CLASSES.reduce((a, c) => a + tops[c].best, 0);
    const goal = lvGoal(total);
    const plan = classPlan(goal, tops);
    for (const cls of ALL_CLASSES) {
      const td = goalCells[cls]; td.innerHTML = "";
      const t = plan.target[cls], b = tops[cls].best;
      td.classList.toggle("ok", t <= b);
      if (t <= b) td.textContent = "✓";
      else { td.append(el("b", null, String(t)), el("small", null, `+${t - b}`)); }
      td.title = t <= b ? "このクラスは上げなくてよい" : `${cls}を Lv${t} まで（あと ${t - b}）`;
      const n = tracesTo(b, t), tc = traceCells[cls];
      tc.textContent = n ? fmtTrace(n) : "";
      if (n) td.append(el("small", "lvGoalTr", fmtTrace(n)));   // スマホでは痕跡の列を出さず、目安の下に出す
      tc.title = n ? `${cls}を Lv${b || 1} から Lv${t} まで：精霊の痕跡 ${n.toLocaleString("ja-JP")}個` : "";
    }
    plan.traces = ALL_CLASSES.reduce((a, c) => a + tracesTo(tops[c].best, plan.target[c]), 0);
    for (const [classes, td] of groupTrace) {
      const n = classes.reduce((a, c) => a + tracesTo(tops[c].best, plan.target[c]), 0);
      td.textContent = n ? fmtTrace(n) : "";
    }
    drawSum(sum, total, tops, goal, plan, update);
  }
  update();
}

// 目安を出す目標。選んでいなければ、まだ取れていない次の称号（全部取れていれば975）
function lvGoal(total) {
  if (LV_TITLES.some(([n]) => n === state.lvGoal)) return state.lvGoal;
  return (LV_TITLES.find(([n]) => total < n) || LV_TITLES[LV_TITLES.length - 1])[0];
}
function drawSum(box, total, tops, goal, plan, redraw) {
  box.innerHTML = "";
  const cap = ALL_CLASSES.length * CLASS_LV_CAP;
  const next = LV_TITLES.find(([n]) => total < n);
  const top = el("div", "lvTotal");
  top.append(el("span", "lvLab", "累積Lv"), el("b", null, String(total)), el("span", "lvCap", ` / ${cap}`));
  box.append(top);
  if (next) {
    const left = next[0] - total;
    const untouched = ALL_CLASSES.filter(c => !tops[c].best).length;
    const p = el("div", "lvNext");
    p.append(el("span", null, `「${next[1]}」（累積${next[0]}）まで `), el("b", null, `あと ${left}`));
    p.title = next[2];
    box.append(p);
    if (untouched) box.append(el("div", "lvHint", `どのキャラでも上げていないクラスが ${untouched} 個あります`));
  } else box.append(el("div", "lvNext", "累積Lvの称号はすべて取れる数に届いています"));

  // 目盛りつきの棒（称号の位置に印）
  const bar = el("div", "lvBar");
  const fill = el("div", "lvFill");
  fill.style.width = Math.min(100, total / cap * 100) + "%";
  bar.append(fill);
  for (const [n, name] of LV_TITLES) {
    const t = el("span", "lvTick" + (total >= n ? " got" : ""));
    t.style.left = n / cap * 100 + "%";
    t.title = `${n}：${name}`;
    bar.append(t);
  }
  box.append(bar);

  const list = el("div", "lvTitles");
  for (const [n, name, eff] of LV_TITLES) {
    const s = el("span", "lvTitle" + (total >= n ? " got" : ""), `${total >= n ? "✓" : ""}${n} ${name}`);
    s.title = eff;
    list.append(s);
  }
  box.append(list);

  // 目安：目標を選んで、全クラスを何Lvまで上げればいいか
  const g = el("div", "lvPlan");
  const seg = el("div", "lvGoalSeg");
  seg.append(el("span", "lvLab", "目標"));
  for (const [n, name] of LV_TITLES) {
    const b = el("button", n === goal ? "on" : "", `${n} ${name}`);
    b.onclick = () => { state.lvGoal = n; save(); redraw(); };
    seg.append(b);
  }
  g.append(seg);
  const msg = el("div", "lvPlanMsg");
  if (plan.done) msg.append(el("span", null, `累積${goal}に届いています。`));
  else {
    msg.append(el("span", null, "全クラスを最低 "), el("b", null, `Lv${plan.line}`), el("span", null, " まで"));
    if (plan.low) msg.append(el("span", null, `（うち ${plan.low} クラスは Lv${plan.line - 1} でよい）`));
    msg.append(el("span", null, `上げれば届きます。あと合計 ${plan.need} Lv。`));
    const tr = el("div", "lvTraceSum");
    tr.append(el("span", null, "精霊の痕跡 "), el("b", null, `${plan.traces.toLocaleString("ja-JP")}個`));
    tr.append(el("span", "lvHint", "（1個＝クラス経験値2万。今のLvの途中まで入っている経験値は数えないので、実際は少し減ります）"));
    msg.append(tr);
    const plain = Math.ceil(goal / ALL_CLASSES.length);
    if (plan.line < plain) msg.append(el("div", "lvHint", `高いクラスがあるぶん、全部同じに上げるとき（Lv${plain}）より ${plain - plan.line} 低くて済みます。表の「目安」がクラスごとの目標Lv、「痕跡」がそこまでの個数です（そのクラスで一番高いキャラを上げる前提）。`));
    else msg.append(el("div", "lvHint", "表の「目安」がクラスごとの目標Lv、「痕跡」がそこまでの個数です（そのクラスで一番高いキャラを上げる前提）。"));
  }
  g.append(msg);
  box.append(g);
}

// 痕跡の計算：Lv○→Lv○ で何個か／手持ちの個数で何Lvまで上がるか（入れた値は state.traceCalc に残す）
function traceCalc() {
  const c = (state.traceCalc ||= { from: 1, to: 40, have: 0 });
  const box = el("details", "lvCalc");
  box.open = !!c.open;
  box.ontoggle = () => { c.open = box.open; save(); };
  box.append(el("summary", null, "精霊の痕跡の計算"));
  const num = (key, min, max, label) => {
    const i = el("input"); i.type = "number"; i.inputMode = "numeric"; i.min = min; i.max = max;
    i.value = c[key] || ""; i.title = label;
    i.onfocus = () => i.select();
    i.oninput = () => { const n = parseInt(i.value, 10); c[key] = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0; save(); calc(); };
    return i;
  };
  const r1 = el("div", "lvCalcRow");
  const out1 = el("span", "lvCalcOut");
  r1.append(el("span", null, "Lv"), num("from", 1, CLASS_LV_CAP, "今のLv"), el("span", null, "から Lv"), num("to", 1, CLASS_LV_CAP, "上げたいLv"), el("span", null, "まで →"), out1);
  const r2 = el("div", "lvCalcRow");
  const out2 = el("span", "lvCalcOut");
  r2.append(el("span", null, "手持ち"), num("have", 0, 9999999, "手持ちの痕跡"), el("span", null, "個で、上のLvから →"), out2);
  box.append(r1, r2, el("div", "lvHint", "1個＝クラス経験値2万。今のLvの途中まで入っている経験値は数えません。"));
  function calc() {
    const f = c.from || 1, t = c.to || 1;
    out1.innerHTML = "";
    if (t <= f) out1.textContent = "上げたいLvを今より上にしてください";
    else out1.append(el("b", null, `${tracesTo(f, t).toLocaleString("ja-JP")}個`), el("small", null, `（経験値 ${fmtExp(tracesTo(f, t) * 20000)}）`));
    out2.innerHTML = "";
    let L = f;
    while (L < CLASS_LV_CAP && tracesTo(f, L + 1) <= (c.have || 0)) L++;
    out2.append(el("b", null, `Lv${L}`), el("span", null, " まで"));
    if (L < CLASS_LV_CAP) out2.append(el("small", null, `（Lv${L + 1} まであと ${(tracesTo(f, L + 1) - (c.have || 0)).toLocaleString("ja-JP")}個）`));
    else out2.append(el("small", null, `（上限。${((c.have || 0) - tracesTo(f, L)).toLocaleString("ja-JP")}個あまる）`));
  }
  calc();
  return box;
}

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

  const wrap = el("div", "lvWrap");
  const table = el("table", "lvTable");
  const head = el("tr");
  head.append(el("th", "lvCls", "クラス"));
  for (const ch of state.chars) head.append(el("th", "lvChar", ch.name));
  head.append(el("th", "lvMax", "最高"));
  table.append(head);

  const inputs = [];   // [cls, chId, input, td]
  const maxCells = {}; // cls → td
  const groupCells = []; // [classes, td]
  for (const [gname, classes] of CLASS_GROUPS) {
    const gr = el("tr", "lvGroup");
    const gth = el("th", null, gname);
    gth.colSpan = state.chars.length + 1;
    const gsum = el("td", "lvMax");
    gr.append(gth, gsum);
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
      tr.append(mx);
      maxCells[cls] = mx;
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
    drawSum(sum, ALL_CLASSES.reduce((a, c) => a + tops[c].best, 0), tops);
  }
  update();
}

function drawSum(box, total, tops) {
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
}

// 初期の項目一覧。reset: daily=毎日6:00 / mon=月曜6:00 / wed=水曜6:00 / none=リセットなし
// step: 1回押すと進む数（10個まとめて開けるものなど）
// scope: char=キャラごと / account=サーバー共通（イベント進捗はサーバー単位のものが多い）
// until: イベントの終了日時（日本時間）。過ぎると「終了」に表示
const DEFAULT_SECTIONS = [
  { id: "daily", name: "毎日（6:00更新）", reset: "daily" },
  { id: "weekly", name: "毎週（月曜6:00更新）", reset: "mon" },
  { id: "shop", name: "店での購入" },
  { id: "event", name: "イベント（水曜更新）" },
];

const DEFAULT_TASKS = [
  // ---- 毎日 ----
  { section: "daily", name: "デイリーミッション", reset: "daily" },
  { section: "daily", name: "曜日クエスト", reset: "daily" },
  { section: "daily", name: "キャッシュショップの無料アイテム", reset: "daily", scope: "account", note: "クエスト「残された疑問」で解放" },
  { section: "daily", name: "ギルドチェックイン", reset: "daily" },
  { section: "daily", name: "黒穴（デイリー分）", reset: "daily", note: "翌日に持ち越せない" },
  { section: "daily", name: "法皇庁からの特別な依頼", reset: "daily", note: "深部ダンジョン" },
  { section: "daily", name: "ステラピック", reset: "daily", scope: "account", note: "代表キャラのみ" },
  { section: "daily", name: "砕けた宝石ボックス", reset: "daily", max: 10, step: 10, scope: "account" },
  { section: "daily", name: "シルバーコイン・魔族の供物を使う", reset: "daily", note: "上限で回復が止まる" },


  // ---- 毎週 ----
  { section: "weekly", name: "アビス", reset: "mon", max: 3 },
  { section: "weekly", name: "レイド：グラスギブネン", reset: "mon" },
  { section: "weekly", name: "レイド：ホワイトサキュバス", reset: "mon", note: "12/7〜" },
  { section: "weekly", name: "フィールドボス", reset: "mon", note: "各ボス週1回" },
  { section: "weekly", name: "黒穴（ウィークリー分）", reset: "mon", max: 7 },
  { section: "weekly", name: "不吉な召喚の結界", reset: "mon", max: 7 },
  { section: "weekly", name: "ウィークリーミッション", reset: "mon" },
  { section: "weekly", name: "アルバイト", reset: "mon" },
  { section: "weekly", name: "冒険者ギルドの定期依頼", reset: "mon" },
  { section: "weekly", name: "掲示板クエスト", reset: "mon" },

  // ---- 店 ----
  { section: "shop", name: "遠征の証ショップ", reset: "mon", note: "ネコ船長・エヴァン" },
  { section: "shop", name: "モーリー：深淵の化石の交換", reset: "none", note: "マスダンジョン入口" },
  { section: "shop", name: "NPCショップの週間上限品", reset: "mon" },

  // ---- イベント ----
  { section: "event", name: "補給チケット購入", reset: "daily", scope: "account", until: "2026-12-09T05:59", note: "キャッシュショップ" },
  { section: "event", name: "特別補給ボックス交換", reset: "wed", scope: "account", until: "2026-12-09T05:59", note: "エヴァン・週替わり" },
  { section: "event", name: "閃光の主（電撃術師）", reset: "none", scope: "account", until: "2026-12-09T05:59" },
  { section: "event", name: "勤勉な冒険者の備え：チェックイン", reset: "daily", scope: "account", until: "2026-12-16T05:59" },
  { section: "event", name: "勤勉な冒険者の備え：ミッション", reset: "none", scope: "account", until: "2026-12-16T05:59" },
  { section: "event", name: "荒野を切り拓こう", reset: "none", scope: "account", until: "2026-12-16T05:59" },
  { section: "event", name: "狩り場を支配する者たち", reset: "none", scope: "account", until: "2026-12-16T05:59", note: "フィールドボス討伐数" },
  { section: "event", name: "緑の畑：畑利用チケット", reset: "mon", max: 8, until: "2026-12-16T05:59", note: "最終回 12/12(土)〜14(月)" },
  { section: "event", name: "作って、集めて、飾ろう！", reset: "none", scope: "account", until: "2026-12-23T05:59" },
  { section: "event", name: "幻影の囁き（白サキュ）", reset: "none", scope: "account", until: "2027-01-13T05:59" },
];

// 1つのアカウントにメインとサブ5人（同じアカウント名＝「サーバー共通」の項目を共有）
const DEFAULT_CHARS = ["メイン", "サブ1", "サブ2", "サブ3", "サブ4", "サブ5"].map(name => ({ name, acct: "アカウント" }));

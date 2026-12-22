// ZIP に入れる README.md（JSON の各欄の意味）。形式を変えたら SCHEMA と一緒に直す
const README_MD = `# DollyGuide の撮影データ（schemaVersion 2）

1つの ZIP が1つの組（同じ被写体を 0.5x / 1x / 2x / 4x で、被写体の大きさと位置が揃うよう距離を変えて撮ったもの）。

## ファイル

| ファイル | 中身 |
|---|---|
| \`set.json\` | 組全体の情報と、全部の写真のメタデータ（\`shots\`） |
| \`calibration.json\` | レンズの焦点距離の比の実測値（未実施なら公称値だけ） |
| \`NN_<lens>.jpg\` | 撮った写真。NN は撮った順、基準写真は \`NN_ref_<lens>.jpg\` |
| \`NN_<lens>.json\` | その写真のメタデータ（\`set.json\` の \`shots\` と同じもの） |
| \`*_takePhoto.jpg\`, \`*_crop1x.jpg\` | 比較用の追加の画像（設定でオンにしたときだけ） |

## 形式のバージョン

- \`schemaVersion\` が無い、または 1：アプリ v7 まで。\`subject.toRef\` は名前と逆で、実際は「基準写真の点 → この写真の点」。書き出し時に同じ値を \`subject.refToShot\` にも入れている。
- 2：アプリ v8 から。この README の内容。

## 座標系

- 画像の座標は左上原点、x は右、y は下。
- **元画像の画素**：JPEG の画素（例 3024x4032、縦向き）。EXIF の回転は無い。
- **解析画像の画素**：アプリが特徴点の対応づけに使う縮小画像（\`subject.boxSpace\`、例 \`analysis 480x640\`）。元画像の全体を縦横同じ倍率で縮めたもの。倍率は \`subject.analysisToImage\`（[x, y]、普通は同じ値）。
- **正規化座標**（名前が \`*Norm\`）：元画像の幅と高さをそれぞれ 1 とした値（0〜1、左上原点）。
- **正方形**：\`squareCrop\` = {x, y, size}。元画像の中央の正方形（例 y=504 から 3024x3024）。撮影画面ではこの外を暗くして、被写体がこの中に入るようにしている。

## 被写体（subject）

| 欄 | 意味 |
|---|---|
| \`box\`, \`boxNorm\` | 被写体の枠（解析画像の画素 / 正規化）。基準写真ではタップで決めた枠、ほかの写真では検出した枠の外接矩形 |
| \`tapNorm\` | 基準写真で選んだ被写体の点（基準写真だけ）。v15 まではタップした点、v16 からは決定したときの枠の中心。\`set.refTapNorm\` も同じ |
| \`found\` | 基準の被写体との対応が取れたか |
| \`refToShot\` | 基準写真の点 → この写真の点 の相似変換（解析画像の画素） |
| \`shotToRef\` | その逆（この写真の点 → 基準写真の点） |
| \`refToShotPx\`, \`shotToRefPx\` | 同じ変換を元画像の画素で（a, b は同じ、tx, ty を拡大） |
| \`transformDef\` | 変換の式：x' = a·x − b·y + tx、y' = b·x + a·y + ty |
| \`scale\` | hypot(a, b)。基準に対するこの写真での被写体の大きさ（1 が目標） |
| \`rotationDeg\` | atan2(b, a)。正は画面上で時計回り（y が下向きの座標なので） |
| \`cornersNorm\` | 基準の枠の4隅をこの写真に写した位置（左上・右上・右下・左下） |
| \`centerNorm\` | 基準の枠の中心をこの写真に写した位置 |
| \`tapInShotNorm\` | タップした点をこの写真に写した位置 |
| \`moveOnScreen\` | 被写体を画面上で動かすべき量（目標 − 現在、画像の幅を 1） |
| \`method\` | \`direct\`：基準写真と直接対応づけた。\`chain\`：焦点距離の近い撮影済みの写真（\`templateShotId\`）を経由してつないだ |
| \`inliers\`, \`matches\`, \`rms\` | RANSAC の内点数、対応点数、内点の残差（解析画像の画素） |
| \`directToRef\` | 基準写真との直接の対応の結果（使われなかった場合も記録） |
| \`via\` | \`crop\`：被写体がありそうな範囲（基準の枠の 2.5 倍）に特徴点を集めて対応づけた / \`full\`：画面全体の特徴点で対応づけた（v11 から） |
| \`rejected\` | 対応は計算できたが、内点が 12 点未満か対応点の 35% 未満だったので採用しなかったもの（v11 から。found は false）。経由に使う写真は内点 15 点以上のものだけ |
| \`vsTemplate\` | 経由した写真との間の拡大率と回転 |

精度の目安：平面の画像に既知の相似変換をかけた試験では、拡大率 ±0.1%、回転 ±0.25° 程度。立体の被写体を近くから撮ると、距離を変えたことで見え方（遠近）が変わるため、どの面の特徴点が使われたかで拡大率と回転が数 % / 1〜2° 変わることがある。\`chain\` ではつないだ分の誤差が足される。

## 焦点距離の比と距離

| 欄 | 意味 |
|---|---|
| \`nominalFocalRatioToWide\` | 公称値（0.5x = 13/24、2x = 2、4x = 100/24） |
| \`measuredFocalRatioToWide\` | キャリブレーションで測った値。未実施なら null |
| \`focalRatioToWide\`, \`focalRatioToRef\` | アプリが使った値（実測があれば実測、無ければ公称） |
| \`focalRatioSource\` | \`nominal\` または \`calibration <日時>\` |
| \`distance.ref_m\` | 基準写真の距離として撮影前に入れた値。**実測ではない** |
| \`distance.refSource\` | \`plan-suggestion\`：距離の目安から自動で入った値のまま / \`user-entered\`：撮影者が入れた値 |
| \`distance.measured_m\` | メジャーで測った基準の距離（入力があれば）。\`set.json\` の \`annotation.distanceMeasured_m\` |
| \`distance.target_m\` | このレンズでの目標距離 = ref_m × 焦点比 / 基準の焦点比 |
| \`distance.estimate_m\` | 被写体の大きさから推定した今の距離 = target_m / scale |

\`calibration.json\`：\`calibration.r\` が各レンズの 1x に対する焦点距離の比、\`o\` が光軸のずれ（画像の幅を 1）、\`pairs\` が隣のレンズどうしの対応づけの結果。同じ位置から全レンズを続けて撮って測る。

## カメラ・色

| 欄 | 意味 |
|---|---|
| \`camera.capabilities\` | カメラが変えられる項目と範囲（getCapabilities） |
| \`camera.requested\` | アプリが要求した値 |
| \`camera.settings\` | 実際の値（getSettings、撮影したフレームの時点） |
| \`camera.notAvailable\` | このブラウザでは変えられない項目。iPhone では colorTemperature・exposureMode・exposureCompensation・focusMode など |
| \`camera.wbLock\` | ホワイトバランスの固定。manual はレンズを開いて約0.8秒後の自動の値で固定したもの。レンズ（カメラ）ごとに別々に固定されるので、レンズ間の色の差は残る |
| \`trackSettings\` | getSettings の全部 |
| \`color.canvasColorSpace\` | 書き出した canvas の色空間（srgb） |
| \`color.jpegQuality\` | JPEG の品質（0.95） |

露出とピントは自動。

## 撮影時の状態

| 欄 | 意味 |
|---|---|
| \`burst\` | 連写の各フレームのシャープネスと回転速度。score = sharp / (1 + (gyro/10)²) が最大の1枚を保存 |
| \`sharpness.subject256\` | 被写体の枠を長辺 256px に縮めたラプラシアン分散 |
| \`sensors\` | 撮影したフレームの時点のモーションセンサーの値。\`pose\` は端末の向き（度）、\`session\` が同じ写真どうしなら yaw も比べられる |
| \`pose\` | 基準との向きの差（度）。pitch と roll は重力で決まるのでずれない。yaw（左右）はジャイロの積算で、時間とともにずれる。\`yawSource\`：sensor=そのまま / anchor=撮影者が基準の位置で全体を重ねて合わせ直した値で補正（\`yawAnchor.offset\` を引いている）/ none=不明（session が違う、または別の組の基準写真を借りて合わせ直していない） |
| \`tilt\` | 重力から求めた傾き |
| \`translation.fromSensors\` | 被写体のずれから向きの差の分を引いた、カメラの平行移動の推定（正：右・下。m は推定距離があるとき） |
| \`background\` | 遠景の特徴点による向き・横ずれの推定（遠景が無いと available=false） |

## 組の情報（set.json）

| 欄 | 意味 |
|---|---|
| \`selected\` | この組で使う写真（レンズ → ファイル名） |
| \`selection\` | その詳しい情報。source=user は撮影者が画像確認で選んだもの、default-latest は選んでいないのでその倍率でいちばん新しいもの。take は vN（その倍率の中で撮った順） |
| 各写真の \`selection.selected\` | この写真が使う1枚か |
| \`annotation.memo\` | 場面の短いメモ |
| \`annotation.environment\` | indoor / outdoor |
| \`annotation.people\` | yes / no（人物が写っているか） |
| \`annotation.consent\` | publish（論文に載せてよい）/ numbers-only（数値だけ）/ none（なし）/ not-applicable（人物なし） |
| \`annotation.selfRating\` | good / unsure / bad（撮影者の自己評価） |
| \`annotation.distanceMeasured_m\` | メジャーで測った基準の距離 |
| \`device\` | 機種（撮影者が入力）、iOS のバージョン（userAgent から）、ブラウザ、アプリのバージョン |
| \`set.scene.sceneId\` | シーンの ID。同じ基準写真から被写体ごとに作った組は同じ値（最初の組の ID） |
| \`set.scene.refSourceSetId\` | 基準写真を借りた元の組（最初の組では無い）。基準写真の \`refReusedFrom\` にも元の組・ファイル名が入る。画像は同じで被写体の枠だけ違う |
| \`set.refTapNorm\`, \`set.refBoxNorm\` | 基準写真でタップした点と被写体の枠（正規化） |

未入力の欄は null か、欄が無い。
`;

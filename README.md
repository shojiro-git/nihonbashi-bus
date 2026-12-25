# 日本橋バスなび

日本橋界隈のコミュニティバスと無料巡回バスを、1つの地図で確認できる非公式の Web アプリです。

| 路線 | 運賃 | 時刻表 | 現在地 |
| --- | --- | --- | --- |
| 江戸バス 北循環・南循環 | 100円 | 全停留所 | 時刻表からの推定位置＋公式バスロケへのリンク |
| メトロリンク日本橋 | 無料 | 運行時間と間隔のみ | 公式のリアルタイム地図へのリンク |
| メトロリンク日本橋 Eライン | 無料 | 運行時間と間隔のみ | 公式のリアルタイム地図へのリンク |

ほかに、停留所名の検索、近い停留所、お気に入り、近くの別路線、運休や迂回のお知らせがあります。

## 使い方

`index.html` をブラウザで開くだけです。ビルドやインストールは不要です（地図の表示には通信が必要です）。

公開ページ（https://shojiro-git.github.io/nihonbashi-bus/ ）は PWA に対応しています。スマホの「ホーム画面に追加」でアプリのように開け、通信できないときも時刻表を見られます。ファイルを増やしたら `sw.js` の `OWN` にも加えてください。

`index.html?at=2027-01-03T12:30` のように開くと、指定した日本時間での表示を確認できます。

## GPS の現在地をアプリ内に出していない理由

- 江戸バス: 公開データ（[ODPT](https://ckan.odpt.org/dataset/tokyo_chuo_city_alldata)）は時刻表の GTFS のみで、位置情報（GTFS-RT）が見当たりません（2026-12-25 時点）。
- メトロリンク: 公開 API が見当たらず、公式の地図は他サイトでの表示を許可していません。

事業者から位置情報の提供を受けられれば、`app.js` の `drawBuses` を差し替えて表示できます。

## データの更新

`data.js` だけを編集します。ダイヤは `routes`、祝日は `holidays`、迂回は `skips`、無料バスの運休は `suspensions`、画面のお知らせは `notices` です。更新したら `checkedOn` も変えてください。

編集後は `tests/index.html` をブラウザで開き、すべて成功することを確認します。

中央区の CSV は、停留所の座標に旧日本測地系と世界測地系が混在しています。`data.js` の末尾で世界測地系にそろえているので、座標を差し替えるときは確認してください。

走行経路は `paths.js` にあります。OpenStreetMap の路線データを、江戸バスマップと日の丸自動車興業の路線図に照合してつないだものです。停留所を増減したら、`at`（起点からの距離）も同じ並びで直してください。

## 出典

- 走行経路: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)（ODbL 1.0。`paths.js` は同じライセンスの派生データ）
- [中央区「江戸バス運行概要」](https://catalog.data.metro.tokyo.lg.jp/dataset/t131024d0000000001)（CC BY、加工して使用）
- [江戸バス 運行概要・時刻表](https://www.city.chuo.lg.jp/a0035/kurashi/koutsuu/koukyoukoutsuu/edobasu/20151201_unnkougaiyou.html)（令和7年8月2日改正版）
- [日の丸自動車興業 無料巡回バス](https://www.hinomaru-bus.co.jp/free-shuttle/)
- 地図: [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)、[Leaflet](https://leafletjs.com/)

中央区および各運行事業者とは関係ありません。

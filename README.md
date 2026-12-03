# 田園都市線度

東京・神奈川の街を、田園都市線で測る。調査版 v0.1.0 は東京・神奈川の1,006駅（基準27駅を含む）を収録。評価指標は15項目設計し、現時点では公開データから集計した6指標で比較する。静的HTML・CSS・JavaScriptで動き、利用者のログインやAPIキーは不要。

データセットの更新日は各JSONの `updatedOn` を使って固定表示する。評価の根拠には出典時点と個々の調査日を表示する。

## 起動

このディレクトリで `python -m http.server 8000` を実行し、http://localhost:8000/ を開く。

## GitHub Pages

公開したいリポジトリのルートへ、このディレクトリの中身を階層ごとアップロードする。 `.nojekyll` も含める。Settings → Pages → Source で Deploy from a branch、ブランチは `main`、フォルダは `/(root)` を選び、Save。デプロイ後に Settings → Pages に表示されるURLを開く。リポジトリ名がURLに含まれる公開方法でも相対パスが機能する。

## ファイル

| ファイル | 内容 |
|---|---|
| `data/denentoshi.json` | 東急田園都市線の基準27駅 |
| `data/national.json` | 東京・神奈川の基準駅以外979駅 |
| `data/criteria.json` | 評価分類と指標ID |
| `data/station.schema.json` | 駅データセットのJSON Schema |
| [採点基準](docs/criteria.md) | 各指標、データ、類似度計算 |
| [調査プロンプト](docs/research-prompt.md) | AIによる追加調査の入力と作業手順 |
| [運用手順](docs/operations.md) | 再計算、追加、更新 |
| `tools/build-data.py` | 公開データからJSONを再生成 |
| `tools/validate.mjs` | データと類似度ロジックを検証 |

## 出典

国土交通省「国土数値情報 駅別乗降客数データ」「国土数値情報 都市地域土地利用細分メッシュデータ」、および国土地理院「標高タイル」を加工して作成。各駅・指標の出典と調査日はサイトとJSONから確認できる。東急電鉄とは無関係の非公式サイト。

## 収録範囲と日付

2026年12月1日に集計。国土交通省「鉄道データ」2025年版の駅を、行政区域の2026年1月1日版と照合した。乗換駅は原典の駅グループ単位で収録する。対象は鉄道台帳記載の駅で、索道（ロープウェイ）とバス停は対象外。地域全体で比較できる指標は原典の収録状況に依存し、欠損値は推定で埋めていない。

- [駅台帳（N02）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html)
- [行政区域（N03）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html)

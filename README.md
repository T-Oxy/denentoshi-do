# 田園都市線度

日本全国の街を、田園都市線で測る。調査版 v0.1.0 は基準27駅と47都道府県の全国サンプル106駅を収録。評価指標は15項目設計し、現時点では公開データから集計した6指標で比較する。静的HTML・CSS・JavaScriptで動き、利用者のログインやAPIキーは不要。

データセットの更新日は各JSONの `updatedOn` を使って固定表示する。評価の根拠には出典時点と個々の調査日を表示する。

## 起動

このディレクトリで `python -m http.server 8000` を実行し、http://localhost:8000/ を開く。

## GitHub Pages

公開したいリポジトリのルートへ、このディレクトリの中身を階層ごとアップロードする。 `.nojekyll` も含める。Settings → Pages → Source で Deploy from a branch、ブランチは `main`、フォルダは `/(root)` を選び、Save。デプロイ後に Settings → Pages に表示されるURLを開く。リポジトリ名がURLに含まれる公開方法でも相対パスが機能する。

## ファイル

| ファイル | 内容 |
|---|---|
| `data/denentoshi.json` | 東急田園都市線の基準27駅 |
| `data/national.json` | 47都道府県の比較対象106駅 |
| `data/criteria.json` | 評価分類と指標ID |
| `data/station.schema.json` | 駅データセットのJSON Schema |
| [採点基準](docs/criteria.md) | 各指標、データ、類似度計算 |
| [調査プロンプト](docs/research-prompt.md) | AIによる追加調査の入力と作業手順 |
| [運用手順](docs/operations.md) | 再計算、追加、更新 |
| `tools/build-data.py` | 公開データからJSONを再生成 |
| `tools/validate.mjs` | データと類似度ロジックを検証 |

## 出典

国土交通省「国土数値情報 駅別乗降客数データ」「国土数値情報 都市地域土地利用細分メッシュデータ」、および国土地理院「標高タイル」を加工して作成。各駅・指標の出典と調査日はサイトとJSONから確認できる。東急電鉄とは無関係の非公式サイト。

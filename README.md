# マーカーチェックツール

床に置いた ArUco マーカー（DICT_4X4_50。ID は 0〜49 から4つを自由に指定）が写真・動画から読めるかをスマホのブラウザだけで確かめ、
マーカー間の実測距離をメモして校正ファイル（JSON）にする道具です。

- 開く: https://ardnix.github.io/marker-check/ （サインイン不要。ホーム画面に追加するとアプリのように使え、オフラインでも開けます）
- 写真・動画やメモはスマホの中だけで処理・保存し、どこにも送りません。
- 校正ファイルは `metric_calibration.py --measure measure_YYYYMMDD_場所.json` で読み込む形式です（type: `marker_measurement`）。

| ファイル | 役割 |
|---|---|
| `index.html` | 画面（読めるか確認／実測メモ） |
| `aruco.js` | 依存なしの簡易 ArUco 検出器 |
| `layout.js` | 実測距離 → 配置・ずれ・校正ファイル |
| `sw.js`, `manifest.webmanifest` | オフライン対応とホーム画面への追加 |

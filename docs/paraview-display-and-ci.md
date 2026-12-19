# ParaViewとの機能比較・表示機能追加とCI分離

確認日: 2026-09-06（CI運用更新: 2026-10-04 / 追加機能更新: 2026-12-19）

## コード確認結果と候補

2026-09-06時点のベースライン確認では、既存のvtk.jsビューアがVTP/VTU/VTS/VTR/VTI/CSV/PVD、断面・クリップ、Probe、
距離・角度計測、ベクトルGlyph、比較表示まで対応し、ParaView worker側にも
Contour/Thresholdなど7種類のフィルタ（現在はWarp By Vector追加により8種類）があった。同名機能を重複追加しない方針で候補を整理した。

[ParaView公式の表示ガイド](https://docs.paraview.org/en/latest/UsersGuide/displayingData.html)
と、`VtkViewer`・`camera.ts`・表示状態管理・API検証を照合し、次の順で候補を整理した。

| 候補 | 今回の対応 | 根拠・境界 |
| --- | --- | --- |
| Surface / Surface With Edgesの分離 | 実装 | 既存Surfaceはエッジを常に有効にしていた。通常表面をエッジなしに修正し、専用の表現を追加 |
| 平行投影 / 透視投影 | 実装 | カメラツールバーにトグルを追加。注視点での大きさを保ち、比較ビューの同期にも含める |
| 単色・エッジ色・点サイズ・線幅 | 実装 | vtk.jsのactor propertyへ接続。スカラー着色中は単色編集を無効化 |
| 上記設定の保存・復元・Undo/Redo | 実装 | 表示履歴・PipelineのAPI保存・比較ビューへ接続。既存schema_version=1を読み込み可能 |
| ベクトル成分選択（X/Y/Z/Magnitude）・反転・対数スケール | 実装済み（2026-12-19） | 多成分配列の成分選択、反転カラーマップ、正レンジでの対数スケール、凡例・PNG・比較ビュー・ViewState保存復元・Undo/Redo対応 |
| Spreadsheet View（データインスペクタ）・境界ボックス Outline | 実装済み（2026-12-19） | 遅延ページング表・列ソート・ID移動・CSV出力（外表面と体積セルの明示区別付き）、背景適応コントラストの3D境界ボックス表示 |
| Warp By Vector（サーバフィルタ） | 実装済み（2026-12-19） | `pv_worker`・Pydantic/配列メタデータ検証・Pipeline連鎖・Assistant提案・UI対応。Calculatorは次候補 |
| Plot Over Line / Calculator | 次候補 | 線上サンプリング・式評価フィルタの追加候補 |
| ブラウザ単独ファイル読込 | 実装済み（2026-10-15） | ブラウザ表示モード。ローカルファイル・内蔵サンプルをAPIなしで表示 |

今回の表示機能はブラウザのvtk.js描画が対象。別サービスのtrame UIやpvpythonの
render/movieジョブに新しい表示設定を適用する変更は含まない。古い保存データの
`surface`は今後エッジなしになる。以前の見た目が必要な場合は「エッジ付きサーフェス」を選ぶ。

点サイズは1–30、線幅は1–10。実際に描画できる線幅はWebGL実装の上限による。
小規模CSVの球Glyphは、従来の半径を点サイズ7として比例変更する。
VTIでは形状用の色・点・線編集を表示せず、既存のスカラー／volume設定を使用する。

## GitHub Pagesを使わない検証

通常検証とPages公開を分離し、`scripts/ci.sh`をローカルとCIで共通利用する。
`.github/workflows/ci.yml`はPR・mainへのpush・手動実行で起動し、Ubuntu 24.04上で
Python 3.11/3.13、Node.js 22、Chromium、PostgreSQL 16を検証する。
GitHub Actionsの実行OSはLinuxのみ。coverageと失敗時のPlaywright traceは7日間保存する。
Pagesへの配置は引き続き手動実行のみで、push/PRでは公開しない。

初回準備（Node.js 22.12+、Python 3.11+）:

```bash
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
(cd frontend && npm ci && npx playwright install chromium)
# Linuxでは必要に応じて npx playwright install --with-deps chromium
```

通常の検証:

```bash
bash scripts/ci.sh check
```

Ruff、配布ZIP検証テスト、backendのcoverage下限80%、Pythonクライアントテスト、
PostgreSQL migration SQL生成、TypeScript、ESLint、frontend coverage下限、
production build、実APIを起動するPlaywright E2E、diff checkを順に実行する。
失敗した段階で停止し、古い配布ZIPも無効化する。依存のインストールや公開は行わない。

push前に自動実行する場合:

```bash
git config --local core.hooksPath .githooks
```

既存のGit hookを設定済みの場合は、そのhookから`bash scripts/ci.sh check`を呼ぶ。
この設定はcloneごとに必要。外部CIではcheckout・依存インストール後に同じコマンドを呼ぶ。
必須checkを設定する場合は、現在の `Linux / Python 3.11` と `Linux / Python 3.13` を選択する。

Pythonの対応下限3.11と配布版3.13は、それぞれの仮想環境で検証する。
PostgreSQLを用意したランナーでは、**破棄可能な専用DB**を指定して追加検証する:

```bash
PVWEB_DATABASE_URL=postgresql+psycopg://user:password@localhost/test_db \
  bash scripts/ci.sh postgres
```

## 検証済み成果物の最終配置

公開API URLはActionsの変数ではなく、**検証・ビルドする環境**に指定する。
`VITE_BASE_PATH`、必要な`VITE_OIDC_*`も同様。バックエンド側では公開originのCORSを許可する。
`VITE_API_BASE` を指定しない場合、配布物はブラウザ表示モード（static）になり、起動時に
APIへ接続しない。Pagesのみで公開する場合はこちらを使う。

```bash
VITE_API_BASE=https://api.example.com \
VITE_BASE_PATH=/MyParaview-Web/ \
  bash scripts/ci.sh release
```

全検証が成功した場合だけ、`artifacts/pages/pages-site.zip`と
`pages-site.zip.sha256`を生成する。ZIPには`build-info.json`としてcommitと未コミット変更の
有無も記録する。公開物はcommit済みのリリース対象から作成し、dirty=falseを確認する。

1. ZIPを、このリポジトリのGitHub Releaseに`pages-site.zip`という名前で添付する。
2. PagesのSourceを「GitHub Actions」に設定する。
3. `deploy-pages`を**main上で手動実行**し、Release tagと、検証環境が出力したSHA-256を入力する。

このworkflowはReleaseからの取得・チェックサム照合・ZIPの展開・Pagesへの最終配置のみを行う。
テスト、npm install、ビルドを再実行しない。配置用のActions実行とPagesの配信制限は引き続き適用される。
チェックサム不一致、不正なZIPパス、symlink、512 MiBを超える展開データは配置前に拒否する。

配布ZIPをローカル確認するときは次のように展開して配信できる（未使用の出力先を指定）:

```bash
backend/.venv/bin/python scripts/pages_bundle.py unpack artifacts/pages/pages-site.zip /tmp/pvweb-release/MyParaview-Web
python3 -m http.server 8080 --directory /tmp/pvweb-release
# http://localhost:8080/MyParaview-Web/
```

## 2026-09-06時点のベースライン検証結果

- Python 3.11 / 3.13: backend各365件成功。3.13のbranch coverage込み総合80%以上。
- Frontend: 233件成功、TypeScript・ESLint・production build成功。
- Playwright: 新しい表示設定の描画／保存復元／Undo/Redo／投影同期を含む5シナリオ成功。
- Pythonクライアント3件、ZIP展開テスト2件、migration SQL生成、workflow YAML・shell構文の確認成功。
- PostgreSQL実DBへのmigrationとGitHub Pages本番配置はこの作業では実行していない。

今回のローカル成果物は未コミットの変更を含む検証用ビルド。公開用API URLを設定した
commit済みのリリースから、公開用ZIPを作成する。

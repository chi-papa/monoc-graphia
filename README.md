# monoc-graphia
DrawingTool Beta-0

# MONOC GRAPHIA

マイクロカーネル＋プラグイン構成で設計された、ローカル完結型のブラウザお絵かき・ベクターシェイプツールです。  
ビルドツールやローカルサーバーは不要で、`index.html` をブラウザで直接開くだけで動作します。

---

## 主な機能

- **ラスター描画**
  - 筆圧対応ペン・消しゴム・手ぶれ補正（0〜85%）・塗りつぶし（バケツ）・スポイト
  - 複数レイヤー管理（追加・表示切替・削除）
- **編集可能なベクターシェイプ**
  - 矩形（角丸対応）・三角形・円・直線・星の配置
  - 配置後の移動・8方向リサイズ・回転・塗り/枠線/線幅/不透明度変更・最前面/最背面移動
  - アクティブなラスターレイヤーへの **ラスタライズ**（焼き込み）
- **統合 Undo / Redo**
  - ラスター描画とベクター編集を同一の履歴スタック（最大25ステップ）で管理
- **ローカルファイル保存（`.mgraph`）**
  - レイヤー・ベクター・キャンバス設定をまるごと保存する独自プロジェクト形式（JSON）
  - **File System Access API** による上書き保存・新規保存・読み込みに対応（非対応ブラウザでは通常のダウンロード／ファイル選択へ自動フォールバック）
  - 完成画像の **PNG書出**

---

## 起動方法

1. リポジトリ（または各ファイル）を以下のフォルダ構成で配置します。
2. `index.html` をダブルクリックしてブラウザ（Chrome / Edge 推奨）で開きます。

> ES Modules（`import` / `export`）を使わず通常の `<script>` 読み込みにしているため、`file://` のローカル直開きでもCORSエラーが発生しません。

---

## ディレクトリ構成

```text
monoc-graphia/
├── README.md
├── index.html              # 画面構造・SVGロゴ・ファビコン・スクリプト読み込み
├── css/
│   └── style.css           # ダークUI・レイアウト定義
└── js/
    ├── core.js             # マイクロカーネル本体（PaintKernel）
    ├── main.js             # 起動・プラグイン登録
    └── plugins/
        ├── draw.js         # 手ぶれ補正・ペン・消しゴム
        ├── vector.js       # ベクターシェイプ・選択/変形ギズモ・塗りつぶし・スポイト・手のひら
        ├── panel.js        # 右パネル（カラー・プロパティ・レイヤー）・上部操作UI
        └── storage.js      # 新規・開く・上書き保存・新規保存（.mgraph）・PNG書出
```

---

## ショートカット一覧

### ツール切替・描画
| キー | 動作 |
| :--- | :--- |
| `B` | ペン |
| `E` | 消しゴム |
| `U` | シェイプ作成（ドラッグ中 `Shift` で正比率 / 45°スナップ） |
| `V` | 選択 / 変形（回転中 `Shift` で15°スナップ） |
| `G` | 塗りつぶし |
| `I` / `Alt + クリック` | スポイト |
| `H` / `Space + ドラッグ` / 中ボタンドラッグ | キャンバス移動（パン） |
| `[` / `]` | ブラシサイズ縮小 / 拡大 |
| ホイール | ズーム（10%〜800%） |
| `Ctrl + 0` | 全体表示（画面に合わせる） |

### 選択中のベクターシェイプ操作
| キー | 動作 |
| :--- | :--- |
| 矢印キー | 1px移動（`Shift` 併用で10px移動） |
| `Ctrl + D` | 複製 |
| `Delete` / `Backspace` | 削除 |
| `Esc` | 選択解除 |

### 履歴・ファイル操作
| キー | 動作 |
| :--- | :--- |
| `Ctrl + Z` | 元に戻す（Undo） |
| `Ctrl + Y` / `Ctrl + Shift + Z` | やり直す（Redo） |
| `Ctrl + S` | 上書き保存（未保存ファイルの場合は新規保存） |
| `Ctrl + Shift + S` | 新規保存（名前を付けて保存） |
| `Ctrl + O` | プロジェクトを開く（`.mgraph`） |

※ macOS では `Ctrl` を `Cmd` に読み替えて使用できます。

---

## プラグインの追加方法

描画・UI・保存などの機能はすべて `PaintKernel` の外部プラグインとして分離されています。新しい機能を追加する手順は次の3ステップです。

### 1. `js/plugins/` にプラグインファイルを作成

```javascript
// js/plugins/sample.js
(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  MG.plugins.SamplePlugin = function SamplePlugin(core) {
    // ツールを登録する例
    core.registerTool({
      id: 'sample',
      label: 'サンプルツール',
      icon: '★',
      shortcut: 'k',
      onDown(c, pt) {
        c.toast(`クリック座標: ${Math.round(pt.x)}, ${Math.round(pt.y)}`);
      }
    });
  };
})();
```

### 2. `index.html` に `<script>` を追加（`js/main.js` より前）

```html
<script src="js/plugins/sample.js"></script>
```

### 3. `js/main.js` で組み込み

```javascript
app.use(plugins.SamplePlugin);
```

### 主な Core API
- `core.registerTool(tool)` — 左ツールバーへのツール追加とポインターイベント登録
- `core.useInput(fn)` — 入力座標ミドルウェア登録（手ぶれ補正・グリッドスナップ・定規など）
- `core.mountSlot(slotId, el)` — トップバー等のUIスロットへ要素を差し込み
- `core.setState(patch)` — 共有状態の更新と再描画
- `core.on(event, fn)` / `core.emit(event, data)` — イベント購読・発火（`state:change`, `doc:change`, `history:change`, `render:overlay`, `keydown`）
- `core.commitStroke(composite)` — 一時ストロークをアクティブレイヤーへ確定
- `core.pushHistory(markDirty)` — 現在のラスター＋ベクター状態を履歴へ記録

---

## 動作環境

- **推奨ブラウザ**: Google Chrome / Microsoft Edge（最新版）
  - File System Access API による同一ファイルへの直接上書き保存に対応しています。
- **その他ブラウザ（Firefox / Safari など）**:
  - 描画・編集・PNG書き出しはすべて利用可能です。プロジェクト保存時は自動でダウンロード保存に切り替わります。


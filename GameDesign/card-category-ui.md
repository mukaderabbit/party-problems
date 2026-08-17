# Card Category UI

## Redundant Encoding

現在選択対象になっているメインカードは、カテゴリ色・枠形状・文字ラベルを同時に使う。PARTY欄のCharacterパネル、Result Preview、左右スワイプ表示、パラメータ色にはカテゴリ色を適用しない。

| Category | Color | Border | Label |
| --- | --- | --- | --- |
| Character | `#4C7DFF` | 2px solid、22px角丸 | `CHARACTER` |
| Enemy | `#8B5CF6` | 2px solid、非対称で角張った角 | `ENEMY` |
| Event | `#19A7CE` | 2px solid、12px角丸 | `EVENT` |
| Boss | `#D6DAE1` | 5px double、8px角丸 | `BOSS` |

赤・黄・緑はHP、要求値、報酬、警告、左右選択の既存意味に残し、カードカテゴリには使用しない。本文背景も全カテゴリ共通とする。

## Event Subtypes

Eventの外枠色はすべてシアンのまま維持し、上部ラベルと記号だけを変更する。

- `EVENT`: 通常
- `EVENT / JOB`: `requiredJobId` を持つ職業限定Event
- `EVENT / PERSONAL`: 個人TargetSelectorを持つEvent
- `EVENT / CHAIN`: 後続を予約する開始Event
- `EVENT / FOLLOW-UP`: Scheduled Encounterとして提示されたEvent
- `EVENT / TRAIT`: Trait追加・削除または関係Selectorを持つEvent

Trait変化とチェーン開始を兼ねる場合は `TRAIT` を主サブタイプとし、破線の内枠でチェーン接続も併記する。Scheduled Enemyは大分類を `ENEMY` のまま維持し、接続内枠だけを共有する。

## Frame Replacement

`src/card-category-style.js` の各カテゴリは `frameSprite` を持つ。正式な透過フレーム画像を追加する場合は、対象カテゴリの `frameSprite` に `assets/` 以下の相対パスを設定する。UIは自動的に `.card-frame-layer` へ画像を重ねるため、カード本文・カテゴリ判定・スワイプ処理の変更は不要とする。

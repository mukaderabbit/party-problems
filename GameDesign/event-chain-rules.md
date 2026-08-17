# Event Chain Rules

Stage 4は「現在の損失と将来の利益」を扱う。

## Chain Start

- `minStage: 4` の開始イベントを右選択すると後続を予約する。
- 左選択では予約しない。
- 開始カードの `chain.followUpEncounterId` が後続定義を参照する。
- 後続定義は `scheduledOnly: true` とし、通常ランダムプールへ含めない。

開始カードでは後続名と右選択時の全効果を展開表示する。発生時期と残り遭遇数は表示しない。

## Delay and Queue

- delayは2D6で、カード生成時にロール結果を固定する。
- 右選択のPreviewではコピー状態へ、Commitでは確定状態へ予約を登録する。
- 新規予約は開始イベント自身では減算しない。
- 以降の通常Encounter確定ごとに既存予約の `remainingDelay` を1減らす。
- 0以下の予約を通常抽選より優先し、同時の場合は `order` の小さい予約から提示する。
- Stageの通常Encounter数へ到達しても予約が残っていれば、Bossより先に予約順で提示する。

RunStateの予約要素:

- `encounterId`
- `remainingDelay`
- `sourceChainId`
- `optionalTargetCharacterId`
- `order`
- `payload`

後続カードを左右どちらで確定しても、その予約は消費済みとしてキューから除く。

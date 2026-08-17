# Stage 5 Trait and Relationship Events

## Theme

Stage 5は「人格・関係性を見る」段階とする。Stage 5専用Encounterは `minStage: 5` を持ち、提示後は対象Character、対象Trait、関係ペア、後続予約を再抽選しない。

## Common Trait Effects

Target Effectの `traitChanges` で次を扱う。

- `add`: 指定Traitを対象へ追加する。既に保持している場合は重複追加しない。
- `remove`: 指定Traitだけを対象から削除する。
- 固定Traitは `traitId`、Encounter生成時に固定したTraitは `traitIdField` で参照する。

Trait変更後は同じ状態コピー上でHP 0以下の死亡を確定し、`party_changed` を含むTrait条件を再評価する。離脱が発生した場合は、既存のTraitResolverで状態が安定するまで連鎖を解決する。PreviewとCommitは同じResolverを使う。

## Fixed Selectors

- 友好モンスター討伐: 実効筋力最大の1人を固定する。同率は固定済みパーティ表示順。
- 強敵: 実効筋力最小の1人を固定する。同率は固定済みパーティ表示順。
- カウンセリング: `counselingRemovable: true` のTraitを持つCharacterと、そのTraitを生成時に各1回だけ選ぶ。
- かばう: 嫌悪Trait保持者をprotected、嫌悪条件に該当する別Characterをprotectorとして固定し、削除対象Traitも固定する。

## Scheduled Revenge

友好モンスター討伐の右選択だけが「仲間モンスターの報復」を予約する。遅延は開始カード生成時に2D6を1回だけ振って非表示で固定する。後続カードはEnemyとして通常の戦闘・逃走Resolverを使い、開始カードから左右の基本効果を確認できる。

## Data-driven Values

Gold、HP、基礎値変化、追加・削除Trait、後続Encounter IDは `GameData/events.json` と `GameData/enemies.json` に置く。画像が未割り当てのStage 5 Encounterは専用placeholderを表示し、将来 `GameData/encounter-images.json` へ追加するだけで差し替えられる。

## Known Specification Gap

現行TraitResolverでは、嫌悪Trait保持者は嫌悪対象がパーティに存在すると即離脱する。そのため「嫌悪Trait保持者と該当対象が安定状態で同時に存在する」ことを前提とする、かばうEncounterは通常プレイでは候補にならない。ペアSelectorとEffectは指定どおり実装するが、猶予状態などの新ルールは正本へ追加しない。自然出現させるには、嫌悪Traitの発火タイミングまたはイベント専用猶予の仕様決定が必要となる。

# Codex Implementation Handoff

このリポジトリ内の `GameDesign/` と `GameData/` を正本としてMVPを実装してください。

## 最重要
- ゲームデザインを独自判断で変更しない。
- `GameData` の数値や内容をゲームロジックへハードコードしない。
- 左右方向の意味をゲーム全体で統一する。
- 右 = 受容、左 = 拒否。
- 確率による成否判定を追加しない。
- ランダム性はキャラクター生成とEncounter出現順に限定する。
- フリック中に選択結果をリアルタイムでプレビューする。
- パラメータ増減だけでなく、加入・死亡・特性による離脱連鎖までプレビュー対象にする。
- 確定するまで実ゲーム状態を変更しない。プレビュー計算は副作用なしで行う。
- 確定後にTraitを状態安定まで再評価する。

## Architecture
以下を分離することを推奨する。

- Domain state
  - Character
  - Party
  - RunState
- Master data
  - Job
  - Trait
  - Encounter
  - Stage
- Services
  - CharacterGenerator
  - EffectiveParameterCalculator
  - EncounterResolver
  - TraitResolver
  - PreviewResolver
- UI
  - SwipeCard
  - ResultPreview
  - PartyStatus

`PreviewResolver` と本確定処理で別の計算式を実装しない。
同一Resolverへコピーした状態を渡してプレビュー結果を得られる構造にする。

## First Milestone
1. JSON読込
2. キャラクター15人生成
3. 5人まで募集スワイプ
4. Traitによる加入時離脱
5. Event 1種 / Enemy 1種のスワイプ
6. 左右ドラッグ中の結果プレビュー
7. 確定反映
8. 次Encounter表示

その後、全GameData対応へ拡張する。

仕様上の不足やデータschemaの問題を発見した場合は、
既存仕様を勝手に再設計するのではなく TODO / issue として明示する。

## Trait Generation
- 特性数は 0個35% / 1個40% / 2個20% / 3個5%。
- 新規キャラクター本人が加入直後に離脱する特性は生成候補から除外する。
- 1特性を選ぶごとに残り候補を再評価する。
- 既存メンバーが新規加入によって離脱することは許可し、必ずプレビューする。
- 金魚の糞は加入時に対象CharacterIdをロックし、UIでは `金魚の糞（対象キャラ名）` とだけ表示する。
- 特性は原則として離脱条件。恒常的な能力倍率を追加しない。

## Event Bonus Rewards
- `bonusRewards` は追加報酬専用。
- 通常報酬・通常コスト・判定式を書き換えない。
- 条件成立したbonusRewardは原則すべて加算する。

## Species
- MVP種族は人間・エルフ・ドワーフ・獣人。
- エルフ・ドワーフ・獣人は `demihuman` タグを持つ。
- 種族自体に能力倍率を持たせない。
- 種族は特性条件とイベント追加報酬条件として使用する。

## HP / Death / Initial Economy
- 最大HP = 実効体力 × 10。
- HP <= 0 で死亡。
- 死亡者は即座にパーティから除外し、その後に特性離脱連鎖を安定するまで解決する。
- 初期所持金は500G。
- 1人雇用するごとに100G消費する。
- 種族生成率は 人間70% / エルフ10% / ドワーフ10% / 獣人10%。
- ステージ間のキャラクター生成式は現状維持。
- 現在のイベントbonusRewardsはMVPでは現状維持し、バランス再調整はプレイテスト後に行う。

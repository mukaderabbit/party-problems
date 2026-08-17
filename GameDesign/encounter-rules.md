# Encounter Rules

## Common Flow

1. Encounterを1件提示
2. プレイヤーが左右へドラッグ
3. 選択方向に対応する結果をリアルタイム計算
4. 実際の増減・加入・離脱をプレビュー
5. 閾値を超えてリリースしたら確定
6. 状態変更
7. Trait再評価
8. 次のEncounter

## Cost Scaling

MVPでは、右選択時の基本報酬は固定し、
要求パラメータに対する適性不足を主にコスト増加へ反映する。

推奨基本式:

`ratio = partyValue / targetValue`

`costMultiplier = clamp(1 / ratio, minMultiplier, maxMultiplier)`

例:
- ratio 1.5 -> 約0.67倍
- ratio 1.0 -> 1.0倍
- ratio 0.75 -> 約1.33倍
- ratio 0.5 -> 2.0倍

実際の表示値は整数へ丸める。

ゲーム上の読みやすさを優先し、将来的に段階式へ変更してもよい。

## Left Choice
左選択は基本的に現状維持寄りとする。
ただし敵の逃走や一部イベント無視には軽いコスト/効果を設定可能。

## No Random Success
同じ状態で同じEncounterに同じ方向を選んだ場合、結果は必ず同一。

## Stage Availability

- 敵・イベントの `minStage` は出現可能になる最小Stageを表す。省略時は1。
- `currentStage >= minStage` の定義だけを出現プールへ含める。
- 任意の `maxStage` がある場合は `currentStage <= maxStage` も満たす必要がある。
- 条件はEncounter定義のデータから評価し、個別IDをコードへハードコードしない。

## Resolved Target

Encounter定義の `evaluation.target` を `baseTarget` とし、カード生成時にD3を1回振る。

`resolvedTarget = floor(baseTarget / 5) × (currentStage × D3 + 3) + (baseTarget % 5)`

- `baseTarget`、D3結果の `targetRoll`、`resolvedTarget` をEncounterインスタンスへ保存する。
- UI、Preview、Commit、コスト倍率は保存済みの同一 `resolvedTarget` を使用する。
- UI再描画、フォーカス、ドラッグ、Preview、中央への復帰、CommitではD3を振り直さない。
- ボスも同じ生成時固定ルールを使用する。

## Stage-based Target Scope

- Stage 1は従来どおりパーティ全体を主対象とする。
- Stage 2から、職業などの条件に一致するグループだけへ効果を適用できる。
- Stage 3から、Encounter生成時に固定した1人を対象にできる。

選択肢またはbonusRewardの `targetEffects` は、以下の共通対象を持てる。

- `all_party`
- `target_character`
- `non_target_party`
- `all_with_job`
- `all_with_species`
- `all_with_trait`

効果は固定HP増減 `hp`、基礎値増減 `baseParameters`、対象職業の得意値増減 `primaryParameter` を持てる。職業の得意値は `jobs.json` の `primaryParameter` を正本とする。同じ職業が複数いる場合は一致する全員へ適用し、0人なら誰にも適用しない。

## Personal Encounter Target

個人Encounterは `targetSelector` を持ち、生成時に選ばれた `targetCharacterId`、表示名、職業得意パラメータをEncounterインスタンスへ保存する。

対応Selector:

- `random`
- `highest_parameter`
- `lowest_parameter`
- `lowest_hp_ratio`
- `highest_hp_missing`
- `specific_job`
- `specific_trait`

`random` を含め、対象決定は生成時の1回だけとする。UI再描画、Preview、Commitでは再選択しない。`titleTemplate` と `descriptionTemplate` の `{targetName}` は保存済みの名前で置換する。カード提示後の任意脱退で対象が不在になった場合、そのEncounterを進行させず新しいカードへ置き換える。

個人EncounterのPreviewとResultは、対象本人を `TARGET`、対象外メンバーを `OTHERS`、共通効果・Goldを `PARTY` として分けて表示する。


## Special Bonus Rewards

イベントは職業または特性の存在を条件に追加報酬を持てる。

原則:
- 特殊分岐は「追加報酬」のみ。
- 通常報酬を減らさない。
- 基本コストを増減させない。
- 成否判定を変更しない。
- 複数条件を満たした場合は原則としてすべて加算する。
- 特性そのものにはイベント用数値補正能力を持たせず、イベント側から特性を参照する。

これにより通常の交換条件を維持したまま、
現在のパーティ構成によってイベントの旨味だけが変化する。

## Job Event Availability

職業固有イベントは `requiredJobId` を持つ。現在パーティに該当職業が1人以上いる場合だけ通常Encounterの抽選候補へ含める。対象職がいない職業イベントはカードとして生成しない。

## Recovery Effects

回復報酬は以下のキーを使用できる。

- `hp_all`: 全メンバーの現在HPを固定値回復する。
- `hp_all_percent_max`: 全メンバーの最大HPに対する割合を回復する。

回復後の現在HPは最大HPを超えない。
`bonusRewards` に同じ回復キーがある場合は通常回復へ加算する。
プレビューには指定値ではなく、最大HPでclampした後の実回復量を表示する。

全員が最大HPの場合だけ内容を差し替える回復イベントは `stateVariants` の `party_full_hp` 条件を使う。VariantはEncounter生成時に1回だけ決定し、同じ名前・画像のカードへ `resolvedVariantId` と解決済み定義を保存する。PreviewとCommitではHP状態を再判定しない。

## Sparse Per-character Parameter Effects

通常イベントの一部と恒久成長を報酬に持つ通常Enemyは、`base_parameter_all` と同じ効果コンテナに次の指定を持てる。

```json
{
  "base_parameter_all": { "strength": 1 },
  "perCharacterRoll": { "chance": 0.6666666667 }
}
```

対象抽選はEncounter生成時にパーティ各人へ1回だけ行い、`resolvedCharacterEffects` に効果source、適用CharacterId、非適用CharacterIdを保存する。UI再描画・Preview・Commitでは再抽選せず、Resolverは保存済みIDだけへ元の符号付きdeltaを適用する。このため1つのEffect内では同じパラメータが `+ / 0` または `- / 0` となり、人物ごとの正負混在は発生しない。Previewは変化した人物だけを表示する。

通常Enemyの戦闘勝利報酬ではGoldを全体リソースとして従来どおり付与し、`base_parameter_all` だけを生成時固定の個別抽選対象とする。職業限定Target Effect、個人イベント、Stage 4の確定チェーン報酬は個別抽選の対象にせず、既存の対象全員効果を維持する。

## Boss Under-target Damage

Bossと戦う右選択では既存の `inverse_ratio` コストを先に計算し、要求値に未達の場合だけ不足値に応じた全員ダメージを追加する。

`shortfall = max(0, resolvedTarget - partyValue)`

`additionalDamage = floor(shortfall × shortfallDamage.perPoint)`

MVPでは全Bossの `perPoint` を1とする。要求達成時の追加ダメージは0。`resolvedTarget` と `partyValue` はカード上の要求・現在表示と同じ値を使用し、PreviewとCommitで再計算条件を変えない。既存の基本HPコスト、逆比率倍率、死亡、Trait連鎖はそのまま適用する。

## Voluntary Departure

プレイヤーはカード選択前の任意のタイミングで現在メンバーを1人選び、脱退させられる。

- 脱退予定者と、それによって発生する特性離脱連鎖を確定前に表示する。
- 確定時は通常の `member_left` としてTraitを状態安定まで再評価する。
- 任意脱退だけではEncounter数を進めない。
- 冒険中にパーティが0人になった場合はラン失敗とする。

## Priest Encounter-end Healing

初期募集を除くEncounterの確定後、生存している僧侶はパーティを回復する。

- 回復量は僧侶本人の `floor(実効精神 × 0.5)`。
- 現在HPが最大HP未満の生存メンバーだけを対象候補にする。
- 候補のうち `最大HP - 現在HP` が最も大きい1人を回復する。
- 同値の場合はパーティ表示順が先のメンバーを選ぶ。
- 複数の僧侶がいる場合はパーティ表示順に処理し、回復するたびに対象を選び直す。
- 回復後の現在HPは最大HPを超えない。
- 死亡と戦闘選択によるTrait離脱を解決した後、Encounter経過Traitを処理する前に回復する。
- 初期募集および任意脱退では回復しない。
- Bossからの撤退では回復しない。

## Boss Retreat Damage

Bossの左選択は撤退であり、Run Failureではない。各Bossは `retreat` に撤退ダメージを持つ。

```json
{
  "damageType": "max_hp_ratio_plus_flat",
  "value": 0.2,
  "flat": 10,
  "rounding": "floor",
  "goldRetainedRatio": 0.1,
  "goldRounding": "floor"
}
```

撤退確定時点のパーティから基礎6パラメータ合計が最大の1人を犠牲として死亡させる。同率はCharacterIdの昇順で固定する。職業倍率を掛けた実効値は使用しない。

次に所持Goldを `floor(現在Gold × goldRetainedRatio)` とし、犠牲者を除いたメンバーへ `floor(最大HP × value) + flat` のダメージを与える。戦闘由来なので戦士の不屈では軽減せず、狩人軽減も適用しない。追加死亡を除外した後、犠牲者を含む全死亡を原因としてTrait連鎖を状態安定まで解決する。

生存者がいれば成長・Trait内部状態を保持したまま同StageのEncounter進行を0から再開する。初期募集は行わず、Scheduled Encounterは破棄する。僧侶回復と盗賊収入は発動しない。

## Enemy Flee Cost

通常Enemyは固定値 `retreatHpDamage` を持つ。左選択では既存のGold損失・その他reject効果に加え、パーティ全員へこのHPダメージを適用する。

狩人人数をNとして、Gold損失は `floor(元Gold損失 / (1 + N))`、`retreatHpDamage` は `floor(元HPダメージ / (1 + N))` にする。HPは戦闘由来なので戦士の不屈では軽減しない。その他のreject効果は狩人によって変更しない。Boss撤退はこの計算を使用しない。

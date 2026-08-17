# Parameters

MVPでは以下の6基礎パラメータを全キャラクターが持つ。

| ID | 表示名 | 主な用途 |
|---|---|---|
| vitality | 体力 | HP、持久、環境耐性 |
| strength | 筋力 | 物理戦闘、重量物、破壊 |
| intelligence | 知力 | 魔術、知識、分析 |
| dexterity | 器用 | 罠、射撃、精密作業、回避系 |
| spirit | 精神 | 恐怖、呪い、回復、意志 |
| charisma | 魅力 | 交渉、士気、対人イベント |

## Base and Effective Values

キャラクターは基礎値 `base` を持つ。

実効値は原則として:

`effective = floor(base * jobMultiplier)`

で算出する。

イベント等による恒久成長は原則として基礎値へ加算する。

## Aggregation Types

敵・イベントは以下の方法でパーティ値を参照できる。

- `max`: パーティ内の最大実効値
- `sum`: パーティ全員の実効値合計
- `min`: パーティ内の最小実効値
- `count_at_least`: 指定値以上のメンバー人数
- `each`: 各キャラクターを個別評価

MVPではこの5方式を使用する。


## Species and Parameters

MVPでは種族による能力補正を行わない。
能力差は基礎パラメータと職業倍率のみで決定する。

## HP and Death

- 最大HP = 実効体力 × 10
- HP <= 0 で死亡
- 死亡者は即座にパーティから除外する
- 死亡による除外後、死亡・離脱を参照する特性を再評価し、状態が安定するまで離脱連鎖を解決する

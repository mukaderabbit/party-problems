# Swipe Party MVP Data Pack

## Play

[スマホ・PCで試験プレイ](https://mukaderabbit.github.io/party-problems/)

進行状況は同じ端末・ブラウザ内へ自動保存されます。

左右スワイプで人物採用・敵戦闘・イベント実行を決定する、
決定論的パーティ構築RPGのMVP用仕様・マスターデータ。

## Directory

GameDesign/
- core-rules.md
- parameters.md
- generation-rules.md
- encounter-rules.md
- job-abilities.md
- event-chain-rules.md
- trait-rules.md
- stage5-trait-events.md
- card-category-ui.md

GameData/
- jobs.json
- traits.json
- enemies.json
- events.json
- stages.json
- bosses.json

## MVP Content
- Parameters: 6
- Species: 4
- Jobs: 6
- Traits: 36（離脱条件中心。種族好き嫌い・金魚の糞6種・職業好き6種を含む）
- Enemies: 16 + Scheduled Enemy 1 + Bosses 5
- Event data records: 60（Event 59 / Scheduled Enemy 1。Stage 5は人格イベント3・報復Enemy 1）
- Stages: 5
- Provisional character portraits: 144


## Implementation Principle

GameDesign を仕様の正本とする。
GameData を数値・コンテンツの正本とする。
ゲームロジックへ職業倍率、敵要求値、イベント報酬などを直接ハードコードしない。

Codex等の実装担当モデルは、仕様やデータを独自判断で変更せず、
不足や矛盾がある場合はコード側で勝手に補完せず明示する。

- Human spawn rate: 70% (Elf/Dwarf/Beastfolk 10% each)
- Initial gold: 500G / Hire cost: 100G per member
- Max HP: effective Vitality × 10 / Death: HP <= 0

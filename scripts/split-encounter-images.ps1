param(
  [string]$SourcePath = "D:\Codex\PartyProblems\EnemyAndEvent.png",
  [string]$ProjectRoot = "D:\Codex\PartyProblems\swipe_party_mvp"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$destinationRoot = Join-Path $ProjectRoot "assets\encounters"
$manifestPath = Join-Path $ProjectRoot "GameData\encounter-images.json"
if (-not (Test-Path -LiteralPath $SourcePath -PathType Leaf)) {
  throw "Source image not found: $SourcePath"
}
if (Test-Path -LiteralPath $destinationRoot) {
  throw "Destination already exists; refusing to overwrite: $destinationRoot"
}
if (Test-Path -LiteralPath $manifestPath) {
  throw "Manifest already exists; refusing to overwrite: $manifestPath"
}

# Headers, numbered labels, grid borders, and the entire card-layout example below y=741
# are excluded. Ranges are [start, end), measured from the 1536x1024 source sheet.
$enemyColumns = @(@(8, 151), @(153, 289), @(291, 430), @(431, 563), @(565, 715))
$enemyRows = @(@(45, 258), @(285, 466), @(492, 700))
$eventColumns = @(@(726, 854), @(858, 985), @(988, 1117), @(1120, 1252), @(1255, 1393), @(1396, 1529))
$eventRows = @(@(46, 163), @(188, 309), @(333, 447), @(472, 580), @(604, 712))

$enemySources = @(
  @{ slug = "goblin"; label = "Goblin" },
  @{ slug = "wolf"; label = "Wolf" },
  @{ slug = "skeleton"; label = "Skeleton" },
  @{ slug = "bandit"; label = "Bandit" },
  @{ slug = "orc"; label = "Orc" },
  @{ slug = "giant_insect"; label = "Giant Insect" },
  @{ slug = "slime"; label = "Slime" },
  @{ slug = "harpy"; label = "Harpy" },
  @{ slug = "dark_mage"; label = "Dark Mage" },
  @{ slug = "minotaur"; label = "Minotaur" },
  @{ slug = "dark_knight"; label = "Dark Knight" },
  @{ slug = "stone_golem"; label = "Stone Golem" },
  @{ slug = "mimic"; label = "Mimic" },
  @{ slug = "ghost"; label = "Ghost" },
  @{ slug = "dragon"; label = "Dragon" }
)

$eventSources = @(
  @{ slug = "traveling_merchant"; label = "Traveling Merchant" },
  @{ slug = "roadside_treasure"; label = "Roadside Treasure" },
  @{ slug = "fallen_adventurer"; label = "Fallen Adventurer" },
  @{ slug = "temple_prayer"; label = "Temple Prayer" },
  @{ slug = "imprisoned_villager"; label = "Imprisoned Villager" },
  @{ slug = "ancient_ruins"; label = "Ancient Ruins" },
  @{ slug = "magic_spring"; label = "Magic Spring" },
  @{ slug = "abandoned_camp"; label = "Abandoned Camp" },
  @{ slug = "night_campfire"; label = "Night Campfire" },
  @{ slug = "suspicious_shadow"; label = "Suspicious Shadow" },
  @{ slug = "merchant_trade"; label = "Merchant Trade" },
  @{ slug = "bridge_repair"; label = "Bridge Repair" },
  @{ slug = "collapsed_old_man"; label = "Collapsed Old Man" },
  @{ slug = "forest_spirit"; label = "Forest Spirit" },
  @{ slug = "grimoire"; label = "Grimoire" },
  @{ slug = "village_festival"; label = "Village Festival" },
  @{ slug = "bandit_hideout"; label = "Bandit Hideout" },
  @{ slug = "ancient_stele"; label = "Ancient Stele" },
  @{ slug = "herb_gathering"; label = "Herb Gathering" },
  @{ slug = "injured_beastfolk"; label = "Injured Beastfolk" },
  @{ slug = "guide_stone"; label = "Guide Stone" },
  @{ slug = "haunted_mansion"; label = "Haunted Mansion" },
  @{ slug = "bandit_sighting"; label = "Bandit Sighting" },
  @{ slug = "sudden_weather"; label = "Sudden Weather" },
  @{ slug = "scholar_survey"; label = "Scholar Survey" },
  @{ slug = "mysterious_relic"; label = "Mysterious Relic" },
  @{ slug = "river_crossing"; label = "River Crossing" },
  @{ slug = "sky_windmill"; label = "Sky Windmill" },
  @{ slug = "giant_tree"; label = "Giant Tree" },
  @{ slug = "time_distortion"; label = "Time Distortion" }
)

# GameData and source-sheet labels are not identical. Exact and closest semantic
# matches are kept here instead of changing the canonical encounter definitions.
$encounterMappings = @{
  enemy_goblin = @("goblin_archers")
  enemy_wolf = @("dire_wolves")
  enemy_skeleton = @("cultists")
  enemy_bandit = @("bandits", "assassin", "boss_stage_1")
  enemy_orc = @("ogre")
  enemy_giant_insect = @("plague_swarm")
  enemy_slime = @("slime")
  enemy_harpy = @("siren")
  enemy_dark_mage = @("warlock")
  enemy_minotaur = @("boss_stage_2")
  enemy_dark_knight = @("duelist")
  enemy_stone_golem = @("armored_troll", "living_armor")
  enemy_mimic = @("mimic")
  enemy_ghost = @("wraith")
  enemy_dragon = @("boss_stage_3")

  event_traveling_merchant = @("crowded_market", "roadside_inn")
  event_roadside_treasure = @("locked_chest")
  event_fallen_adventurer = @()
  event_temple_prayer = @("ancient_shrine", "pilgrims")
  event_imprisoned_villager = @("village_dispute")
  event_ancient_ruins = @("boulder_slope")
  event_magic_spring = @("poison_marsh")
  event_abandoned_camp = @("training_ground")
  event_night_campfire = @("mysterious_feast")
  event_suspicious_shadow = @("haunted_pass")
  event_merchant_trade = @("merchant_haggle")
  event_bridge_repair = @("collapsed_bridge", "rope_bridge")
  event_collapsed_old_man = @("old_sage")
  event_forest_spirit = @()
  event_grimoire = @("old_library")
  event_village_festival = @("public_speech", "festival_stage")
  event_bandit_hideout = @("fearful_cave")
  event_ancient_stele = @("riddle_statue")
  event_herb_gathering = @("herbal_field", "healing_herbs")
  event_injured_beastfolk = @()
  event_guide_stone = @("stone_lift")
  event_haunted_mansion = @("graveyard")
  event_bandit_sighting = @("noble_request")
  event_sudden_weather = @("cold_rain")
  event_scholar_survey = @("arcane_exam")
  event_mysterious_relic = @("sealed_door")
  event_river_crossing = @("heavy_cart", "flooded_ruins")
  event_sky_windmill = @()
  event_giant_tree = @("fallen_tree")
  event_time_distortion = @("magic_storm")
}

$source = [System.Drawing.Bitmap]::new((Resolve-Path -LiteralPath $SourcePath).Path)
$manifest = [System.Collections.Generic.List[object]]::new()
try {
  if ($source.Width -ne 1536 -or $source.Height -ne 1024) {
    throw "Unexpected source dimensions: $($source.Width)x$($source.Height)"
  }
  New-Item -ItemType Directory -Path $destinationRoot | Out-Null

  function Export-Crop($definition, [string]$sourceType, [int]$sourceIndex, $xRange, $yRange) {
    $id = "$sourceType`_$($definition.slug)"
    $relativeDirectory = "assets/encounters/$sourceType"
    $outputDirectory = Join-Path $ProjectRoot ($relativeDirectory -replace '/', '\')
    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
    $relativePath = "$relativeDirectory/$('{0:d2}' -f $sourceIndex)-$($definition.slug).png"
    $outputPath = Join-Path $ProjectRoot ($relativePath -replace '/', '\')
    $width = $xRange[1] - $xRange[0]
    $height = $yRange[1] - $yRange[0]
    $rectangle = [System.Drawing.Rectangle]::new($xRange[0], $yRange[0], $width, $height)
    $crop = $source.Clone($rectangle, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    try {
      $crop.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $crop.Dispose()
    }
    $manifest.Add([ordered]@{
      id = $id
      sourceType = $sourceType
      sourceIndex = $sourceIndex
      sourceLabel = $definition.label
      path = $relativePath
      provisional = $true
      encounterIds = @($encounterMappings[$id])
      sourceRect = [ordered]@{ x = $xRange[0]; y = $yRange[0]; width = $width; height = $height }
    })
  }

  for ($index = 0; $index -lt $enemySources.Count; $index++) {
    Export-Crop $enemySources[$index] "enemy" ($index + 1) $enemyColumns[$index % 5] $enemyRows[[math]::Floor($index / 5)]
  }
  for ($index = 0; $index -lt $eventSources.Count; $index++) {
    Export-Crop $eventSources[$index] "event" ($index + 1) $eventColumns[$index % 6] $eventRows[[math]::Floor($index / 6)]
  }
} finally {
  $source.Dispose()
}

$manifestJson = $manifest | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($manifestPath, $manifestJson, [System.Text.UTF8Encoding]::new($false))
Write-Output "Created $($manifest.Count) provisional encounter images and $manifestPath"

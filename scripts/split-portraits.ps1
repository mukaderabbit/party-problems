param(
  [string]$SourcePath = "D:\Codex\PartyProblems\Chara.png",
  [string]$ProjectRoot = "D:\Codex\PartyProblems\swipe_party_mvp"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$destinationRoot = Join-Path $ProjectRoot "assets\characters"
$manifestPath = Join-Path $ProjectRoot "GameData\portraits.json"
if (-not (Test-Path -LiteralPath $SourcePath -PathType Leaf)) {
  throw "Source image not found: $SourcePath"
}
if (Test-Path -LiteralPath $destinationRoot) {
  throw "Destination already exists; refusing to overwrite: $destinationRoot"
}
if (Test-Path -LiteralPath $manifestPath) {
  throw "Manifest already exists; refusing to overwrite: $manifestPath"
}

$species = @("human", "elf", "dwarf", "beastfolk")
$genders = @("male", "female")
$jobs = @("warrior", "mage", "priest", "rogue", "ranger", "bard")

# Outer labels, headers, separator rules, and footer are deliberately excluded.
# Ranges are [start, end) and were measured from the 1536x1024 source sheet.
$xRanges = @(
  @(143, 373),
  @(374, 605),
  @(606, 837),
  @(838, 1069),
  @(1070, 1301),
  @(1302, 1531)
)
$yRanges = @(
  @(47, 155),
  @(156, 271),
  @(278, 396),
  @(397, 513),
  @(519, 638),
  @(639, 754),
  @(760, 878),
  @(879, 994)
)

$source = [System.Drawing.Bitmap]::new($SourcePath)
$manifest = [System.Collections.Generic.List[object]]::new()
try {
  if ($source.Width -ne 1536 -or $source.Height -ne 1024) {
    throw "Unexpected source dimensions: $($source.Width)x$($source.Height)"
  }
  New-Item -ItemType Directory -Path $destinationRoot | Out-Null

  for ($speciesIndex = 0; $speciesIndex -lt $species.Count; $speciesIndex++) {
    for ($genderIndex = 0; $genderIndex -lt $genders.Count; $genderIndex++) {
      $rowIndex = $speciesIndex * 2 + $genderIndex
      $top = $yRanges[$rowIndex][0]
      $bottom = $yRanges[$rowIndex][1]

      for ($jobIndex = 0; $jobIndex -lt $jobs.Count; $jobIndex++) {
        $groupLeft = $xRanges[$jobIndex][0]
        $groupRight = $xRanges[$jobIndex][1]
        $groupWidth = $groupRight - $groupLeft

        for ($variantIndex = 0; $variantIndex -lt 3; $variantIndex++) {
          $left = $groupLeft + [math]::Round($groupWidth * $variantIndex / 3)
          $right = $groupLeft + [math]::Round($groupWidth * ($variantIndex + 1) / 3)
          $width = $right - $left
          $height = $bottom - $top
          $variant = $variantIndex + 1
          $id = "$($species[$speciesIndex])_$($genders[$genderIndex])_$($jobs[$jobIndex])_$('{0:d2}' -f $variant)"
          $relativeDirectory = "assets/characters/$($species[$speciesIndex])/$($genders[$genderIndex])/$($jobs[$jobIndex])"
          $outputDirectory = Join-Path $ProjectRoot ($relativeDirectory -replace '/', '\')
          New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
          $relativePath = "$relativeDirectory/$('{0:d2}' -f $variant).png"
          $outputPath = Join-Path $ProjectRoot ($relativePath -replace '/', '\')

          $rectangle = [System.Drawing.Rectangle]::new($left, $top, $width, $height)
          $portrait = $source.Clone($rectangle, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
          try {
            $portrait.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
          } finally {
            $portrait.Dispose()
          }

          $manifest.Add([ordered]@{
            id = $id
            speciesId = $species[$speciesIndex]
            gender = $genders[$genderIndex]
            jobId = $jobs[$jobIndex]
            variant = $variant
            path = $relativePath
            provisional = $true
            sourceRect = [ordered]@{ x = $left; y = $top; width = $width; height = $height }
          })
        }
      }
    }
  }
} finally {
  $source.Dispose()
}

$manifestJson = $manifest | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($manifestPath, $manifestJson, [System.Text.UTF8Encoding]::new($false))
Write-Output "Created $($manifest.Count) provisional portraits and $manifestPath"

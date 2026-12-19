# Optional offline transcode pass to strip embedded AAC audio, remove B-frames,
# add 1s IDR keyframes for zero-stall mobile hardware decoding, and trim Clip 8
# to its exact 4-stride loop boundary (0.000s - 3.542s).
# Requires ffmpeg in PATH (e.g. winget install Gyan.FFmpeg).

param(
  [string]$Dir = "public\character"
)

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Error "ffmpeg not found in PATH. Install it with: winget install Gyan.FFmpeg"
  exit 1
}

$tmp = Join-Path $env:TEMP "nowcast_clips_opt"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

Get-ChildItem -Path $Dir -Filter "*.mp4" | ForEach-Object {
  $out = Join-Path $tmp $_.Name
  if ($_.Name -eq "scene8_game_run.mp4") {
    ffmpeg -y -i $_.FullName -t 3.542 `
      -c:v libx264 -profile:v main -level:v 3.1 `
      -bf 0 -g 24 -keyint_min 24 -sc_threshold 0 `
      -pix_fmt yuv420p -crf 22 -preset slow `
      -an -movflags +faststart $out
  } else {
    ffmpeg -y -i $_.FullName `
      -c:v libx264 -profile:v main -level:v 3.1 `
      -bf 0 -g 24 -keyint_min 24 -sc_threshold 0 `
      -pix_fmt yuv420p -crf 22 -preset slow `
      -an -movflags +faststart $out
  }
  if ($LASTEXITCODE -eq 0) {
    Move-Item -Force $out $_.FullName
    Write-Host "Optimized $($_.Name)"
  }
}

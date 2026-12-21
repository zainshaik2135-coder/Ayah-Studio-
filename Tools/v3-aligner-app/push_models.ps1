# Pushes the big models the aligner app reads from its external files folder (too big for the APK):
#   models/nano  Cohere Transcribe 2 Nano (Tools/aligner/cohere/export_phone_files.py)
#   models/mfa   MFA Quran Hafs acoustic model (Tools/aligner/mfa/build_assets.py)
# -App studio = the Unity app (AI Captions); default = the aligner test app. Files the other app already holds are
# copied on the phone itself (seconds), the rest is pushed from the PC.
# Install the app first (the folder belongs to it). adb push keeps going after an interrupted copy: just rerun.
param([string]$Device = "4JMNW19C25009127", [ValidateSet("aligner", "studio")][string]$App = "aligner")
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$pkg = @{ aligner = "com.ayahstudio.aligner"; studio = "com.DefaultCompany.AyahStudiounity" }
$dst = "/sdcard/Android/data/$($pkg[$App])/files/models"
$other = "/sdcard/Android/data/$($pkg[$(if ($App -eq 'studio') { 'aligner' } else { 'studio' })])/files/models"
$sets = @{
    "nano" = Join-Path $root "AssetSources\models\cohere-transcribe-2.0-nano\phone"
    "mfa"  = Join-Path $root "AssetSources\models\mfa-quran-hafs\phone"
}
foreach ($k in $sets.Keys) {
    adb -s $Device shell mkdir -p "$dst/$k"
    foreach ($f in Get-ChildItem $sets[$k] -File) {
        $remote = "$dst/$k/$($f.Name)"
        $size = "$(adb -s $Device shell "stat -c %s '$remote' 2>/dev/null")".Trim()
        if ($size -eq "$($f.Length)") { Write-Host "$k/$($f.Name): already there"; continue }
        $have = "$(adb -s $Device shell "stat -c %s '$other/$k/$($f.Name)' 2>/dev/null")".Trim()
        if ($have -eq "$($f.Length)") {
            Write-Host "$k/$($f.Name): copying on the phone"
            adb -s $Device shell "cp '$other/$k/$($f.Name)' '$remote'"
            if ($LASTEXITCODE -eq 0) { continue }
        }
        Write-Host "$k/$($f.Name): pushing $([math]::Round($f.Length / 1MB)) MB"
        adb -s $Device push $f.FullName $remote
    }
}

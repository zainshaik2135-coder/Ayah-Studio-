# Builds the bundled offline Quran dataset from the staged QPC Hafs word-by-word export.
#
# Source : AssetSources/qpc-hafs-word-by-word.json.zip  (83,668 word records)
# Names  : Tools/surah-table.tsv                          (114 surahs, public reference data)
# Output : Assets/AyahStudio/Quran/Resources/quran-uthmani.json
#
# The export ends every ayah with a numeric marker word (e.g. "1"). The app draws its own
# ayah marker, so those trailing marker words are removed here. Nothing else is altered.
#
# Validation is strict: any mismatch aborts without writing, so an incomplete dataset can
# never reach the build.

param(
    [string]$SourceZip = (Join-Path $PSScriptRoot '..\AssetSources\qpc-hafs-word-by-word.json.zip'),
    [string]$SurahTable = (Join-Path $PSScriptRoot 'surah-table.tsv'),
    [string]$OutFile = (Join-Path $PSScriptRoot '..\Assets\AyahStudio\Quran\Resources\quran-uthmani.json')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

Write-Host 'Reading surah table...'
$names = @{}
foreach ($line in (Get-Content -LiteralPath $SurahTable -Encoding UTF8 | Select-Object -Skip 1)) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $c = $line -split "`t"
    if ($c.Count -lt 5) { throw "Bad surah table row: $line" }
    $n = [int]$c[0]
    if ($names.ContainsKey($n)) { throw "Duplicate surah number $n" }
    $names[$n] = @{
        arabic          = $c[1]
        transliteration = $c[2]
        english         = $c[3]
        ayahCount       = [int]$c[4]
    }
}
if ($names.Count -ne 114) { throw "Surah table has $($names.Count) entries, expected 114." }

Write-Host 'Reading word export...'
$zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $SourceZip))
try {
    $entry = $zip.Entries | Where-Object { $_.FullName -like '*.json' } | Select-Object -First 1
    $stream = $entry.Open()
    $mem = New-Object IO.MemoryStream
    $stream.CopyTo($mem)
    $stream.Close()
    $words = [Text.Encoding]::UTF8.GetString($mem.ToArray()) | ConvertFrom-Json
} finally { $zip.Dispose(); if ($mem) { $mem.Dispose() } }

$rows = @()
foreach ($prop in $words.PSObject.Properties) {
    $v = $prop.Value
    $rows += [pscustomobject]@{
        surah = [int]$v.surah
        ayah  = [int]$v.ayah
        word  = [int]$v.word
        text  = [string]$v.text
    }
}
Write-Host "  $($rows.Count) word records."

$byAyah = @{}
foreach ($r in $rows) {
    $k = "$($r.surah):$($r.ayah)"
    if (-not $byAyah.ContainsKey($k)) { $byAyah[$k] = New-Object System.Collections.Generic.List[object] }
    $byAyah[$k].Add($r)
}
Write-Host "  $($byAyah.Count) distinct ayahs."

$digitChars = @('٠','١','٢','٣','٤','٥','٦','٧','٨','٩')
function Test-Marker([string]$t) {
    if ([string]::IsNullOrEmpty($t)) { return $false }
    foreach ($ch in $t.ToCharArray()) {
        if ($digitChars -notcontains [string]$ch) { return $false }
    }
    return $true
}

$out = New-Object System.Collections.Generic.List[object]
$totalAyahs = 0

for ($sn = 1; $sn -le 114; $sn++) {
    if (-not $names.ContainsKey($sn)) { throw "Missing surah name for $sn." }
    $expect = $names[$sn].ayahCount
    $surahAyahs = New-Object System.Collections.Generic.List[object]

    for ($an = 1; $an -le $expect; $an++) {
        $key = "$($sn):$($an)"
        if (-not $byAyah.ContainsKey($key)) { throw "Missing ayah $key." }

        $tokens = @($byAyah[$key] | Sort-Object word)
        for ($i = 0; $i -lt $tokens.Count; $i++) {
            if ($tokens[$i].word -ne ($i + 1)) {
                throw "Ayah $key has non-contiguous word numbering at index $i."
            }
        }

        # Drop the trailing ayah-number marker word when present.
        $last = $tokens[$tokens.Count - 1]
        if ($tokens.Count -gt 1 -and (Test-Marker $last.text)) {
            $kept = @($tokens | Where-Object { $_.word -ne $last.word })
        } else {
            $kept = $tokens
        }

        $text = (@($kept | ForEach-Object { $_.text }) -join ' ')
        if ([string]::IsNullOrWhiteSpace($text)) { throw "Ayah $key is empty after marker removal." }

        $surahAyahs.Add([pscustomobject]@{
            ayah      = $an
            text      = $text
            wordCount = $kept.Count
        })
    }

    if ($surahAyahs.Count -ne $expect) {
        throw "Surah $sn has $($surahAyahs.Count) ayahs, expected $expect."
    }

    $totalAyahs += $surahAyahs.Count
    $out.Add([pscustomobject]@{
        number          = $sn
        nameArabic      = $names[$sn].arabic
        transliteration = $names[$sn].transliteration
        nameEnglish     = $names[$sn].english
        ayahCount       = $surahAyahs.Count
        ayahs           = $surahAyahs
    })
    Write-Host ("  {0,3} {1,-24} {2,3} ayahs" -f $sn, $names[$sn].transliteration, $surahAyahs.Count)
}

if ($out.Count -ne 114) { throw "Produced $($out.Count) surahs, expected 114." }
if ($totalAyahs -ne 6236) { throw "Produced $totalAyahs ayahs, expected 6236." }

$payload = [pscustomobject]@{
    edition      = 'QPC Hafs (word-by-word export, grouped by ayah)'
    source       = 'AssetSources/qpc-hafs-word-by-word.json.zip'
    generatedBy  = 'Tools/build-quran-dataset.ps1'
    generatedUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    surahCount   = $out.Count
    ayahCount    = $totalAyahs
    surahs       = $out
}

$dir = Split-Path -Parent $OutFile
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$json = $payload | ConvertTo-Json -Depth 6 -Compress
[IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding($false)))

$bytes = [IO.File]::ReadAllBytes($OutFile)
$sha = [Security.Cryptography.SHA256]::Create().ComputeHash($bytes)
Write-Host ''
Write-Host "Saved : $(Resolve-Path $OutFile)"
Write-Host "Size  : $([math]::Round($bytes.Length/1KB,1)) KB"
Write-Host "SHA256: $(($sha | ForEach-Object { $_.ToString('x2') }) -join '')"
Write-Host "Total : 114 surahs / $totalAyahs ayahs"

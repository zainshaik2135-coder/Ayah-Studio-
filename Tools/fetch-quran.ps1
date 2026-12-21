# Fetches the verified Uthmani Quran text once from Quran Foundation and saves it locally.
# The app never calls this API at runtime - the output is bundled offline.
#
# Usage:
#   $env:QF_CLIENT_ID='...'; $env:QF_CLIENT_SECRET='...'; .\Tools\fetch-quran.ps1
#
# Credentials are read from the environment, never stored in the repository.

param(
    [string]$OutDir = (Join-Path $PSScriptRoot '..\AssetSources\Quran\verified')
)

$ErrorActionPreference = 'Stop'
$id  = $env:QF_CLIENT_ID
$sec = $env:QF_CLIENT_SECRET
if (-not $id -or -not $sec) { throw 'Set QF_CLIENT_ID and QF_CLIENT_SECRET environment variables first.' }

$authBase = 'https://prelive-oauth2.quran.foundation'
$apiBase  = 'https://apis-prelive.quran.foundation'

Write-Host 'Requesting access token...'
$basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${id}:${sec}"))
$token = (Invoke-RestMethod -Uri "$authBase/oauth2/token" -Method POST `
    -Headers @{ Authorization = "Basic $basic" } `
    -ContentType 'application/x-www-form-urlencoded' `
    -Body 'grant_type=client_credentials&scope=content.quran.read' -TimeoutSec 60).access_token
if (-not $token) { throw 'No access token returned.' }
$headers = @{ 'x-auth-token' = $token; 'x-client-id' = $id }

Write-Host 'Fetching chapter list...'
$chapters = Invoke-RestMethod -Uri "$apiBase/content/api/v4/chapters" -Headers $headers -TimeoutSec 60
$chapterList = @($chapters.chapters)
if ($chapterList.Count -ne 114) { throw "Expected 114 chapters, received $($chapterList.Count)." }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# Uthmani text carries a trailing end-of-ayah glyph (U+06DD + digits in most editions).
# The app draws its own marker, so strip any trailing marker and keep the raw copy for audit.
$EoA = [char]0x06DD

$surahs = @()
$total  = 0
foreach ($ch in $chapterList) {
    $num = [int]$ch.id
    $page = 1
    $verses = @()
    while ($true) {
        $url = "$apiBase/content/api/v4/verses/by_chapter/$num" +
               "?fields=text_uthmani&per_page=50&page=$page"
        $resp = Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 90
        $batch = @($resp.verses)
        if ($batch.Count -eq 0) { break }
        foreach ($v in $batch) {
            $text = [string]$v.text_uthmani
            $raw  = $text
            $i = $text.LastIndexOf($EoA)
            if ($i -ge 0) { $text = $text.Substring(0, $i) }
            $verses += [pscustomobject]@{
                ayah   = [int]$v.verse_number
                text   = $text.Trim()
                hadEoA = ($i -ge 0)
            }
        }
        $meta = $resp.pagination
        if (-not $meta -or [int]$meta.next_page -eq 0) { break }
        if ([int]$meta.next_page -le $page) { break }
        $page = [int]$meta.next_page
    }

    $verses = @($verses | Sort-Object ayah)
    for ($i = 0; $i -lt $verses.Count; $i++) {
        if ($verses[$i].ayah -ne ($i + 1)) {
            throw "Surah $num has non-contiguous ayah numbering at index $i (found $($verses[$i].ayah))."
        }
        if ([string]::IsNullOrWhiteSpace($verses[$i].text)) {
            throw "Surah $num ayah $($verses[$i].ayah) is empty."
        }
    }

    $surahs += [pscustomobject]@{
        number       = $num
        nameArabic   = [string]$ch.name_arabic
        nameSimple   = [string]$ch.name_simple
        transliteration = [string]$ch.transliterated_name
        translatedName  = [string]$ch.translated_name.name
        ayahCount    = $verses.Count
        verses       = $verses
    }
    $total += $verses.Count
    Write-Host ("  {0,3} {1,-28} {2,3} ayahs" -f $num, $ch.transliterated_name, $verses.Count)
}

if ($total -ne 6236) { throw "Expected 6236 ayahs in total, received $total." }

$payload = [pscustomobject]@{
    edition      = 'Quran Foundation Content API - text_uthmani'
    environment  = 'pre-production'
    fetchedUtc   = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    surahCount   = $surahs.Count
    ayahCount    = $total
    surahs       = $surahs
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
$jsonPath = Join-Path $OutDir 'quran-uthmani.json'
[IO.File]::WriteAllText($jsonPath, ($payload | ConvertTo-Json -Depth 8 -Compress), $utf8)

$bytes = [IO.File]::ReadAllBytes($jsonPath)
$sha   = [Security.Cryptography.SHA256]::Create().ComputeHash($bytes)
$shaHex = ($sha | ForEach-Object { $_.ToString('x2') }) -join ''

Write-Host ''
Write-Host "Saved : $jsonPath"
Write-Host "Size  : $([math]::Round($bytes.Length/1KB,1)) KB"
Write-Host "SHA256: $shaHex"
Write-Host "Total : $($surahs.Count) surahs / $total ayahs"

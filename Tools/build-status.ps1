$root = "c:\Users\cyber\OneDrive\Ayah Studio unity"
$log = Join-Path $root "Logs\AyahStudio-staticplayhead-build.log"
$apk = Join-Path $root "Builds\AyahStudio-staticplayhead.apk"
$out = Join-Path $root "Logs\build-status.txt"
$lines = @()
$lines += "now: " + (Get-Date).ToString("HH:mm:ss")
$lines += "apk exists: " + (Test-Path $apk)
if (Test-Path $log) {
    $lines += "log last write: " + (Get-Item $log).LastWriteTime.ToString("HH:mm:ss")
    $lines += "--- tail ---"
    $lines += (Get-Content $log -Tail 6)
}
$lines += "--- relevant ---"
if (Test-Path $log) {
    $lines += (Select-String -Path $log -Pattern 'APK built|Android build failed|Failed to remove|Tundra build failed|ExitCode' | ForEach-Object { $_.Line.Trim() } | Select-Object -Last 6)
}
$lines += "--- tools ---"
$lines += (Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'Unity|il2cpp|bee_backend|gradle|java' } | ForEach-Object { "{0} {1}" -f $_.Name, $_.ProcessId })
$lines | Set-Content -LiteralPath $out -Encoding UTF8
Write-Output "written"

param([string]$Platform = "EditMode", [string]$Name = "editmode-run", [string]$Filter = "")
$root = "c:\Users\cyber\OneDrive\Ayah Studio unity"
$unity = "C:\Program Files\Unity\Hub\Editor\6000.0.85f2\Editor\Unity.exe"
$results = Join-Path $root ("Logs\" + $Name + ".xml")
$log = Join-Path $root ("Logs\" + $Name + ".log")
if (Test-Path $results) { Remove-Item -LiteralPath $results -Force }
$arguments = @(
  "-batchmode",
  "-projectPath", ('"' + $root + '"'),
  "-runTests",
  "-testPlatform", $Platform,
  "-testResults", ('"' + $results + '"'),
  "-logFile", ('"' + $log + '"')
)
if ($Filter.Length -gt 0) { $arguments += @("-testFilter", ('"' + $Filter + '"')) }
# Not -Wait: that also waits for the adb/compiler processes Unity leaves behind (~10 min).
$process = Start-Process -FilePath $unity -ArgumentList $arguments -PassThru
$null = $process.Handle # else ExitCode stays empty
$process.WaitForExit()
Write-Output ("exit=" + $process.ExitCode)
if (Test-Path $results) {
  Select-String -Path $results -Pattern '<test-run ' | ForEach-Object { $_.Line.Trim() }
} else {
  Write-Output "no results file"
  Select-String -Path $log -Pattern 'error CS' | ForEach-Object { $_.Line.Trim() } | Select-Object -Unique | Select-Object -First 20
}

param([string]$Name = "AyahStudio-staticplayhead")
$root = "c:\Users\cyber\OneDrive\Ayah Studio unity"
$unity = "C:\Program Files\Unity\Hub\Editor\6000.0.85f2\Editor\Unity.exe"
$apk = Join-Path $root ("Builds\" + $Name + ".apk")
$log = Join-Path $root ("Logs\" + $Name + "-build.log")
$arguments = @(
  "-batchmode",
  "-projectPath", ('"' + $root + '"'),
  "-executeMethod", "AyahStudioApkBuilder.BuildApk",
  "-apkPath", ('"' + $apk + '"'),
  "-logFile", ('"' + $log + '"')
)
$process = Start-Process -FilePath $unity -ArgumentList $arguments -Wait -PassThru
Write-Output ("exit=" + $process.ExitCode)
if (Test-Path $apk) { Get-Item $apk | Select-Object Name, Length, LastWriteTime } else { Write-Output "no apk" }
Select-String -Path $log -Pattern 'error CS|error:|Build failed|APK built' | ForEach-Object { $_.Line.Trim() } | Select-Object -Unique | Select-Object -First 20

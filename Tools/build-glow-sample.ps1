# Builds the standalone GPU glow test bench -> Builds\GlowSample.apk (package com.ayahstudio.glowsample).
$root = "c:\Users\cyber\OneDrive\Ayah Studio unity"
$proj = Join-Path $root "Tools\glow-sample"
$unity = "C:\Program Files\Unity\Hub\Editor\6000.0.85f2\Editor\Unity.exe"
$apk = Join-Path $root "Builds\GlowSample.apk"
$log = Join-Path $root "Logs\GlowSample-build.log"
$arguments = @("-batchmode","-projectPath",('"'+$proj+'"'),"-executeMethod","SampleBuilder.Build","-apkPath",('"'+$apk+'"'),"-logFile",('"'+$log+'"'))
$p = Start-Process -FilePath $unity -ArgumentList $arguments -Wait -PassThru
Write-Output ("exit=" + $p.ExitCode)
if (Test-Path $apk) { Get-Item $apk | Select-Object Name, Length, LastWriteTime } else { Write-Output "no apk" }
Select-String -Path $log -Pattern 'error CS|error:|Build failed|APK built' | ForEach-Object { $_.Line.Trim() } | Select-Object -Unique | Select-Object -First 20

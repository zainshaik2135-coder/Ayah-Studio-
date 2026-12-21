@echo off
REM Batchmode APK build. Kept as a .bat so the quoted project path survives cmd parsing.
"C:\Program Files\Unity\Hub\Editor\6000.0.85f2\Editor\Unity.exe" -batchmode -projectPath "c:\Users\cyber\OneDrive\Ayah Studio unity" -executeMethod AyahStudioApkBuilder.BuildApk -apkPath "c:\Users\cyber\OneDrive\Ayah Studio unity\Builds\AyahStudio-dbg13.apk" -logFile "c:\Users\cyber\OneDrive\Ayah Studio unity\Logs\dbg13.log" -quit

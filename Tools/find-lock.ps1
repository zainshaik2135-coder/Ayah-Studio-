$target = 'C:\Users\cyber\OneDrive\Ayah Studio unity\Library\Bee\artifacts\Android\ManagedStripped\UnityEngine.CoreModule.dll'
Get-Process | Where-Object { $_.Id -ne $PID } | ForEach-Object {
    $proc = $_
    try {
        foreach ($m in $proc.Modules) {
            if ($m.FileName -eq $target) {
                Write-Output ("HOLDER: {0} ({1}) started {2}" -f $proc.ProcessName, $proc.Id, $proc.StartTime)
            }
        }
    } catch { }
}

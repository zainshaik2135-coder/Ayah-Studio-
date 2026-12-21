param(
  [string]$Path,
  [int]$Start,
  [int]$End,
  [string]$Replacement = ""
)
if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "no such file: $Path" }
$full = (Resolve-Path -LiteralPath $Path).Path
if ($full -notlike "*\Ayah Studio unity\*") { throw "refusing to edit a path outside the project: $full" }
$lines = Get-Content -LiteralPath $Path
if ($Start -lt 1 -or $End -gt $lines.Count -or $End -lt $Start) { throw "bad range $Start..$End of $($lines.Count)" }
$head = if ($Start -gt 1) { $lines[0..($Start - 2)] } else { @() }
$tail = if ($End -lt $lines.Count) { $lines[$End..($lines.Count - 1)] } else { @() }
$repl = if ($Replacement.Length -gt 0) { @($Replacement) } else { @() }
$out = @($head) + $repl + @($tail)
Set-Content -LiteralPath $Path -Value $out -Encoding UTF8
Write-Output ("now " + (Get-Content -LiteralPath $Path).Count + " lines")

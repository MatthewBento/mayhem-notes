param(
  [ValidateSet("Setup", "Portable")]
  [string]$Which = "Setup"
)

$prefix = if ($Which -eq "Setup") {
  "MayhemNotes-Setup-0.1.0.exe"
} else {
  "MayhemNotes-Portable-0.1.0.exe"
}

$dir = if ($PSScriptRoot) { $PSScriptRoot } else { Get-Location }
$parts = Get-ChildItem -Path $dir -Filter "$prefix.part*" | Sort-Object Name
if ($parts.Count -lt 2) {
  throw "Could not find $prefix.part* in $dir"
}

$out = Join-Path $dir $prefix
if (Test-Path $out) { Remove-Item $out }
$stream = [System.IO.File]::Open($out, "Create")
try {
  foreach ($part in $parts) {
    $input = [System.IO.File]::OpenRead($part.FullName)
    try { $input.CopyTo($stream) } finally { $input.Close() }
  }
} finally {
  $stream.Close()
}

Write-Host "Wrote $out"

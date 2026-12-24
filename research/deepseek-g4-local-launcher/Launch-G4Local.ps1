# Windows PowerShell wrapper for the G4 local launcher.
# Finds a working Python (skips the non-functional WindowsApps python alias),
# then forwards all arguments unchanged to g4_local_launcher.py.
# Example:
#   .\Launch-G4Local.ps1 -Python C:\Python\python.exe run --expected-commit ... `
#     --config-sha256 ... --bridge-dir ... --bridge-sha256 ... `
#     --owner-authorization ... --owner-authorization-sha256 ... --output-dir ...
param(
    [string]$Python = $env:T9_G4_PYTHON
)
$ErrorActionPreference = "Stop"
function Test-Python([string]$exe) {
    if ([string]::IsNullOrWhiteSpace($exe)) { return $false }
    try {
        $out = & $exe -B -c "import sys; print(sys.executable)" 2>$null
        return ($LASTEXITCODE -eq 0 -and "$out" -match "python")
    } catch { return $false }
}
if (-not (Test-Python $Python)) {
    $candidates = @()
    foreach ($name in @("python", "python3", "py")) {
        try {
            $found = & where.exe $name 2>$null
            if ($LASTEXITCODE -eq 0) {
                foreach ($line in ($found -split "`r?`n")) {
                    if ($line.Trim()) { $candidates += $line.Trim() }
                }
            }
        } catch {}
    }
    $candidates += @("C:\Users\Aynar\AppData\Local\Python\bin\python.exe")
    $Python = $null
    foreach ($cand in $candidates) {
        if (Test-Python $cand) { $Python = $cand; break }
    }
}
if ([string]::IsNullOrWhiteSpace($Python) -or -not (Test-Python $Python)) {
    Write-Error "No working Python found. Pass -Python <python.exe> or set T9_G4_PYTHON."
    exit 1
}
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here "g4_local_launcher.py"
& $Python -B $script @args
exit $LASTEXITCODE

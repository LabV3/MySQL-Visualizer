param(
    [string]$WorkbenchMain = "C:\Program Files\MySQL\MySQL Workbench\resources\app\src\main.cjs"
)

$ErrorActionPreference = "Stop"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList @(
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", "`"$PSCommandPath`"",
        "-WorkbenchMain", "`"$WorkbenchMain`""
    )
    exit 0
}

if ((Test-Path $WorkbenchMain) -and (Get-Item -Path $WorkbenchMain).IsReadOnly) {
    Set-ItemProperty -Path $WorkbenchMain -Name IsReadOnly -Value $false
}

$backupPath = "$WorkbenchMain.mwb-visual-backup"
if (Test-Path $backupPath) {
    Copy-Item -Path $backupPath -Destination $WorkbenchMain -Force
    Remove-Item -Path $backupPath -Force
    Write-Host "Restored original main.cjs from backup." -ForegroundColor Green
} elseif (Test-Path $WorkbenchMain) {
    $content = Get-Content -Path $WorkbenchMain -Raw -Encoding UTF8
    $pattern = "\r?\n?/\* MWB_VISUAL_HOOK_START \*/[\s\S]*?/\* MWB_VISUAL_HOOK_END \*/\r?\n?"
    $content = [regex]::Replace($content, $pattern, "`r`n")
    [System.IO.File]::WriteAllText($WorkbenchMain, $content, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "Removed MySQL Visualizer hook from main.cjs." -ForegroundColor Green
}

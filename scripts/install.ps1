param(
    [string]$WorkbenchMain = "C:\Program Files\MySQL\MySQL Workbench\resources\app\src\main.cjs"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $WorkbenchMain)) {
    Write-Error "MySQL Workbench main.cjs not found at: $WorkbenchMain"
    exit 1
}

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Requesting Administrator privileges to install MySQL Visualizer into MySQL Workbench..." -ForegroundColor Cyan
    Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList @(
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", "`"$PSCommandPath`"",
        "-WorkbenchMain", "`"$WorkbenchMain`""
    )
    exit 0
}

# Resolve plugin path whether invoked from .\scripts\ or from release root
$candidateDirect = Join-Path $PSScriptRoot "Source\mwb-visual-plugin.cjs"
$candidateParent = Join-Path (Split-Path -Parent $PSScriptRoot) "Source\mwb-visual-plugin.cjs"
if (Test-Path $candidateDirect) {
    $pluginPath = (Resolve-Path $candidateDirect).Path -replace "\\", "/"
} elseif (Test-Path $candidateParent) {
    $pluginPath = (Resolve-Path $candidateParent).Path -replace "\\", "/"
} else {
    Write-Error "Could not locate Source\mwb-visual-plugin.cjs relative to $PSScriptRoot"
    exit 1
}

$backupPath = "$WorkbenchMain.mwb-visual-backup"
if (-not (Test-Path $backupPath)) {
    Copy-Item -Path $WorkbenchMain -Destination $backupPath -Force
    Write-Host "Backup created: $backupPath" -ForegroundColor Green
}

if ((Get-Item -Path $WorkbenchMain).IsReadOnly) {
    Set-ItemProperty -Path $WorkbenchMain -Name IsReadOnly -Value $false
}

$content = Get-Content -Path $WorkbenchMain -Raw -Encoding UTF8

$startMarker = "/* MWB_VISUAL_HOOK_START */"
$endMarker = "/* MWB_VISUAL_HOOK_END */"
$hookBlock = @"
$startMarker
    try { await require("$pluginPath").beforeShowNativeMenu(browserWindow, request); } catch (_mwbVisualErr) {}
$endMarker
"@

if ($content -match [regex]::Escape($startMarker)) {
    $pattern = [regex]::Escape($startMarker) + "[\s\S]*?" + [regex]::Escape($endMarker)
    $content = [regex]::Replace($content, $pattern, $hookBlock.Trim())
    Write-Host "Updated existing MySQL Visualizer hook in main.cjs." -ForegroundColor Green
} else {
    $target = "    showNativeMenu(browserWindow, request);"
    if (-not $content.Contains($target)) {
        Write-Error "Could not find target hook point in $WorkbenchMain"
        exit 1
    }
    $content = $content.Replace($target, "$hookBlock`r`n$target")
    Write-Host "Installed MySQL Visualizer hook into main.cjs." -ForegroundColor Green
}

[System.IO.File]::WriteAllText($WorkbenchMain, $content, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Done! Restart MySQL Workbench, then right-click any database or table -> 'Visualize Database'." -ForegroundColor Cyan

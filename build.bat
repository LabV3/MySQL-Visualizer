@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0"

echo ============================================
echo   MySQL Visualizer - Release Build
echo ============================================

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm is not installed or not in PATH.
    exit /b 1
)

if not exist "node_modules" (
    echo [1/4] Installing production dependencies...
    call npm install --omit=dev --no-audit --no-fund
    if errorlevel 1 exit /b 1
) else (
    echo [1/4] Dependencies already present.
)

echo [2/4] Running syntax verification...
call npm run check
if errorlevel 1 (
    echo [ERROR] Syntax check failed.
    exit /b 1
)

set "RELEASE_ROOT=%~dp0release"
set "STAGE_DIR=%RELEASE_ROOT%\MySQL-Visualizer"
set "ZIP_FILE=%RELEASE_ROOT%\MySQL-Visualizer-v1.0.0.zip"

echo [3/4] Packaging release folder...
if exist "%RELEASE_ROOT%" rmdir /s /q "%RELEASE_ROOT%"
mkdir "%STAGE_DIR%"

xcopy /E /I /Q /Y "Source" "%STAGE_DIR%\Source" >nul
xcopy /E /I /Q /Y "node_modules" "%STAGE_DIR%\node_modules" >nul
copy /Y "package.json" "%STAGE_DIR%\package.json" >nul
copy /Y "README.md" "%STAGE_DIR%\README.md" >nul
copy /Y "scripts\install.ps1" "%STAGE_DIR%\install.ps1" >nul
copy /Y "scripts\uninstall.ps1" "%STAGE_DIR%\uninstall.ps1" >nul

echo [4/4] Creating release archive...
powershell -NoProfile -Command "Compress-Archive -Path '%STAGE_DIR%\*' -DestinationPath '%ZIP_FILE%' -Force"
if errorlevel 1 (
    echo [ERROR] Failed to create release zip.
    exit /b 1
)

echo.
echo [SUCCESS] Release built:
echo   Folder: %STAGE_DIR%
echo   Zip:    %ZIP_FILE%
echo.
endlocal

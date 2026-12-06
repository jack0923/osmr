@echo off
setlocal
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo [build] Node.js/npm not found. Install Node.js 22+ and retry.
  pause
  exit /b 2
)

call npm run build:app
set "exitCode=%ERRORLEVEL%"
echo.
if not "%exitCode%"=="0" (
  echo [build] Build failed with exit code %exitCode%.
  echo [build] Review the messages above, then retry.
) else (
  echo [build] Done. Executable:
  echo [build] %CD%\src-tauri\target\release\mdreader.exe
)
pause
exit /b %exitCode%
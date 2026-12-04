@echo off
rem Starts notwik in dev mode from the Windows clone %LOCALAPPDATA%\notwik-win (origin = this repository).
setlocal
set "CLONE=%LOCALAPPDATA%\notwik-win"
if not exist "%CLONE%\.git" (
  echo Windows clone not found: %CLONE%
  echo Create it with: git clone C:\_dev\notwik "%CLONE%"
  goto :fail
)
cd /d "%CLONE%" || goto :fail
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

for /f %%h in ('git rev-parse HEAD') do set "BEFORE=%%h"
git pull --ff-only || goto :fail

rem Reinstall packages only when they are missing or the lock file changed.
if not exist node_modules set NEED_CI=1
git diff --quiet %BEFORE% HEAD -- package-lock.json || set NEED_CI=1
if defined NEED_CI call npm ci || goto :fail

call npm run tauri -- dev
exit /b

:fail
echo.
echo Start failed.
pause
exit /b 1

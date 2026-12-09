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
git fetch -q origin || goto :fail
rem The clone only mirrors origin. Changes made here reach origin rebased (new hashes), so a plain pull would see diverging
rem branches. The clone is reset to origin/master unless it holds work origin does not have.
git status --porcelain --untracked-files=no | findstr . >nul && (
  echo The clone %CLONE% has uncommitted changes:
  git status --short --untracked-files=no
  echo Commit them in C:\_dev\notwik or discard them, then start again.
  goto :fail
)
git cherry origin/master HEAD | findstr /b "+" >nul && (
  echo The clone %CLONE% has commits that are not in C:\_dev\notwik:
  git cherry -v origin/master HEAD | findstr /b "+"
  echo Bring them over to C:\_dev\notwik, or reset the clone by hand, then start again.
  goto :fail
)
git reset -q --hard origin/master || goto :fail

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

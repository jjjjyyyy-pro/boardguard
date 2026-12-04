@echo off
title BoardGuard - apply fix and recheck
cd /d "C:\Users\jiayang\WorkBuddy\2026-12-04-12-39-52\dfm-agent"

set "NODE_EXE="
where node >nul 2>nul && set "NODE_EXE=node"
if not defined NODE_EXE if exist "C:\Users\jiayang\.workbuddy\binaries\node\versions\22.22.2-6\node.exe" set "NODE_EXE=C:\Users\jiayang\.workbuddy\binaries\node\versions\22.22.2-6\node.exe"
if not defined NODE_EXE if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"

if not defined NODE_EXE (
  echo [ERROR] Node.js not found. Tell the assistant: NODE_NOT_FOUND
  pause
  exit /b 1
)

echo ==========================================================
echo   BoardGuard - step 8
echo   Apply the fix plan, then read the board back again
echo ==========================================================
echo.
echo Takes about 20 seconds. Please wait for FINISHED.
echo.
"%NODE_EXE%" "tools\run.js" "tools\_apply-fix.gen.js"
echo.
echo ==========================================================
echo   FINISHED. Go back and tell the assistant: ok
echo ==========================================================
pause

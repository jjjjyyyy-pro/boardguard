@echo off
title BoardGuard - build demo board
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
echo   BoardGuard - step 3
echo   Build a demo board in EasyEDA and read it back
echo ==========================================================
echo.
echo EasyEDA will open a new project. Please do not close it.
echo Takes about 20-40 seconds.
echo.
"%NODE_EXE%" "tools\run.js" "tools\demo-build.js"
echo.
echo ==========================================================
echo   FINISHED. Go back and tell the assistant: ok
echo ==========================================================
pause

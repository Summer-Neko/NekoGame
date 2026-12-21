@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
    echo Node.js is required.
    pause
    popd
    exit /b 1
)
node "scripts\start-dev.cjs" %*
set "NEKOGAME_EXIT=%errorlevel%"
if not "%NEKOGAME_EXIT%"=="0" pause
popd
exit /b %NEKOGAME_EXIT%

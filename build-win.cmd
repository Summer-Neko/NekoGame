@echo off
setlocal
pushd "%~dp0"
where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Node.js and npm are required.
    pause
    exit /b 1
)
if not exist "node_modules\.bin\electron.cmd" (
    call npm ci
    if errorlevel 1 goto failed
)
call npm run build
if errorlevel 1 goto failed
echo Installer: %CD%\dist\test-build
pause
popd
exit /b 0

:failed
set "NEKOGAME_EXIT=%errorlevel%"
echo Windows packaging failed. Exit code: %NEKOGAME_EXIT%
pause
popd
exit /b %NEKOGAME_EXIT%

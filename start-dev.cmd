@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0"

if /i "%~1"=="--help" goto usage
if /i "%~1"=="-h" goto usage
if /i "%~1"=="help" goto usage
if /i "%~1"=="test" goto mode_test
if /i "%~1"=="fresh" goto mode_fresh
if /i "%~1"=="--test" goto mode_test
if /i "%~1"=="--fresh" goto mode_fresh
if "%~1"=="" goto choose
echo 未知参数: %~1
goto usage

:usage
echo.
echo 用法: start-dev.cmd [test^|fresh]
echo   test   带测试数据库启动，数据目录: %APPDATA%\NekoGame-dev
echo   fresh  重新开始，每次启动都会清空: %APPDATA%\NekoGame-dev-fresh
echo   不带参数时显示选择菜单。
echo.
popd
exit /b 0

:choose
echo.
echo ============================================================
echo   NekoGame 开发模式
echo ============================================================
echo.
echo   [1] 带测试数据库启动
echo       使用 %APPDATA%\NekoGame-dev 保存测试数据，重启后仍然保留。
echo.
echo   [2] 重新开始
echo       使用独立的 %APPDATA%\NekoGame-dev-fresh 数据目录，
echo       每次通过本模式启动都会清空并重新开始。
echo.
echo   [0] 退出
echo.
set "CHOICE="
set /p "CHOICE=请选择 [1/2/0]，直接回车默认 1: "
if not defined CHOICE set "CHOICE=1"
if "%CHOICE%"=="1" goto mode_test
if "%CHOICE%"=="2" goto mode_fresh
if "%CHOICE%"=="0" goto quit
if /i "%CHOICE%"=="test" goto mode_test
if /i "%CHOICE%"=="fresh" goto mode_fresh
echo 无效选择，请重新输入。
goto choose

:mode_test
set "MODE=test"
set "NEKOGAME_DEV_PROFILE=%APPDATA%\NekoGame-dev"
goto run

:mode_fresh
set "MODE=fresh"
set "FRESH_PROFILE=%APPDATA%\NekoGame-dev-fresh"
set "NEKOGAME_DEV_PROFILE=%FRESH_PROFILE%"
goto run

:run
where npm.cmd >nul 2>&1
if errorlevel 1 goto missing_node
if not exist "node_modules\.bin\electron.cmd" (
    call npm ci
    if errorlevel 1 goto failed
)
if /i "%MODE%"=="fresh" goto prepare_fresh
goto launch

:prepare_fresh
echo.
echo 重新开始模式：正在清空开发数据目录 "%FRESH_PROFILE%" ...
if exist "%FRESH_PROFILE%" rmdir /s /q "%FRESH_PROFILE%"
if exist "%FRESH_PROFILE%" goto clean_failed
echo 已清空，本次将以全新的空数据库启动。
goto launch

:clean_failed
echo 无法清空 "%FRESH_PROFILE%"。
echo 请先关闭正在运行的 NekoGame 重新开始实例后重试。
set "NEKOGAME_EXIT=1"
goto failed_message

:launch
set "NEKOGAME_DEV=1"
call npm start
if errorlevel 1 goto failed
popd
exit /b 0

:missing_node
echo Node.js and npm are required.
set "NEKOGAME_EXIT=1"
goto failed_message

:failed
set "NEKOGAME_EXIT=%errorlevel%"
:failed_message
echo Development startup failed. Exit code: %NEKOGAME_EXIT%
pause
popd
exit /b %NEKOGAME_EXIT%

:quit
popd
exit /b 0

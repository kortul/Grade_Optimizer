@echo off
setlocal
title Grade Optimizer - Deploy Multiplayer Server

echo ==========================================
echo   Grade Optimizer - Multiplayer Worker
echo   Deploy to Cloudflare
echo ==========================================
echo.

cd /d "%~dp0server"

if not exist "package.json" (
    echo ERROR: server\package.json was not found.
    echo Make sure this file is inside the Grade_Optimizer project folder.
    goto :error
)

where node.exe >nul 2>&1
if errorlevel 1 (
    echo ERROR: Node.js was not found in PATH.
    echo Install Node.js, then run this file again.
    goto :error
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo ERROR: npm.cmd was not found in PATH.
    echo Reinstall Node.js or add its folder to PATH.
    goto :error
)

if not exist "node_modules\wrangler\bin\wrangler.js" (
    echo Wrangler dependencies are missing. Installing them now...
    echo.
    call npm.cmd install
    if errorlevel 1 goto :error
)

echo.
echo Deploying multiplayer Worker to Cloudflare...
echo.
call npm.cmd run deploy
if errorlevel 1 goto :error

echo.
echo ==========================================
echo   DEPLOYMENT COMPLETED SUCCESSFULLY
echo ==========================================
echo.
pause
exit /b 0

:error
echo.
echo ==========================================
echo   DEPLOYMENT FAILED
echo   Read the error message above.
echo ==========================================
echo.
pause
exit /b 1

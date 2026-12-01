@echo off
setlocal
title Local Video Downloader
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js was not found. Install Node.js 22 or newer from https://nodejs.org/
    echo Then close this window and double-click this file again.
    pause
    exit /b 1
)
node.exe "%~dp0launch.js"
if errorlevel 1 (
    echo.
    echo The downloader could not start. Read the message above for help.
    pause
    exit /b 1
)
endlocal
@echo off
title Update Parse Mirror
rem Runs as a copy from TEMP, because the app folder gets replaced.
copy /y "%~dp0app\windows\update.ps1" "%TEMP%\parse-mirror-update.ps1" >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\parse-mirror-update.ps1" "%~dp0app"

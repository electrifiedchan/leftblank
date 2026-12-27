@echo off
rem Apply Copilot setup: builds the extension folders and walks you through installing it.
rem Double-click this file, or run it from a terminal. Nothing is sent anywhere.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1" %*
if errorlevel 1 (
  echo.
  echo Setup stopped with an error. Read the message above.
)
pause

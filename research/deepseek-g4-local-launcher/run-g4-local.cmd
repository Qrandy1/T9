@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Launch-G4Local.ps1" %*
exit /b %ERRORLEVEL%

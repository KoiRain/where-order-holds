@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0node.exe" (
  "%~dp0node.exe" "%~dp0serve-local.mjs"
) else if exist "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" (
  "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" "%~dp0serve-local.mjs"
) else (
  where node.exe >nul 2>nul
  if errorlevel 1 (
    echo Node.js 20+ is required. Install Node.js or put node.exe beside this launcher.
    pause
    exit /b 1
  )
  node "%~dp0serve-local.mjs"
)
if errorlevel 1 pause

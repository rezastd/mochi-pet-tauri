@echo off
setlocal
pushd "%~dp0"

set "PATH=%USERPROFILE%\.cargo\bin;C:\Program Files\nodejs;%PATH%"

if not exist "server\.venv\Scripts\python.exe" (
    echo [Mochi] Python virtual environment not found at server\.venv.
    exit /b 1
)

echo [Mochi] Starting Python Voice & TTS Server on port 8765...
start "Mochi Voice Server" /D "%~dp0" "%~dp0server\.venv\Scripts\python.exe" server\example_server.py --port 8765

echo [Mochi] Launching Mochi Pet desktop app...
call npm.cmd run tauri dev

popd
endlocal

@echo off
setlocal
pushd "%~dp0"

set "PATH=%USERPROFILE%\.cargo\bin;C:\Program Files\nodejs;%PATH%"

if not exist "server\.venv\Scripts\python.exe" (
    echo [Mochi] Python virtual environment not found at server\.venv.
    echo [Mochi] Voice server STT/TTS will be unavailable until server\.venv is created.
)

echo [Mochi] Launching Mochi Pet desktop app (Tauri manages the Python Voice Server headlessly)...
call npm.cmd run tauri dev

popd
endlocal

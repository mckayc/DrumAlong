@echo off
REM DrumAlong — start the local server FIRST, then open the app.
REM Port 8321 (not the common 8000, which other tools often grab).
REM The server keeps running in its own minimized window — close that
REM window when you are done, or just leave it running.
cd /d "%~dp0"
start "DrumAlong server" /min python -m http.server 8321
timeout /t 2 /nobreak >nul
start http://localhost:8321

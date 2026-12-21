@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting local server (index.html + quote proxy) ...
echo Phone: same Wi-Fi, open the LAN IP printed below.
echo Browser opens automatically; if not, open the URL manually.
echo.
python tools\serve.py --open --no-fetch
pause

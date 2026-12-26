@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist logs mkdir logs
python tools\import_valuation_csv.py >> "logs\valuation-import.log" 2>&1

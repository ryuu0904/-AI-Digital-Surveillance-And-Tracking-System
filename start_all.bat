@echo off
echo ===================================================
echo AI Surveillance System - Launching Backend & Frontend
echo ===================================================
echo.
echo 1. Launching Backend in a separate window...
start "AI Surveillance Backend" cmd /k "cd /d "%~dp0backend" && call venv\Scripts\activate.bat && python -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload"

echo 2. Launching Frontend in a separate window...
start "AI Surveillance Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo.
echo Both servers have been launched!
echo - Backend API:  http://localhost:8000
echo - Frontend UI:  http://localhost:3000
echo.
pause

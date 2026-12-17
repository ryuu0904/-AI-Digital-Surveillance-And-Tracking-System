@echo off
echo ===================================================
echo AI Surveillance System - Setup and Run (Backend)
echo ===================================================

cd /d "%~dp0"

echo Activating virtual environment...
if exist venv\Scripts\activate.bat (
    call venv\Scripts\activate.bat
) else (
    echo [ERROR] Virtual environment 'venv' not found in %~dp0
    echo Please create one using: python -m venv venv
    pause
    exit /b 1
)

echo.
echo Starting FastAPI server with Uvicorn on http://127.0.0.1:8000 ...
python -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload
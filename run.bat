@echo off
setlocal
title CAVA - Context-Aware Vision AI Launcher

if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"
if exist "C:\Program Files (x86)\nodejs" set "PATH=C:\Program Files (x86)\nodejs;%PATH%"

echo ===================================================
echo           CAVA - Context-Aware Vision AI
echo                  Launcher (Windows)
echo ===================================================
echo.

if not exist "backend\.env" (
    echo [INFO] Creating backend\.env from template...
    copy "backend\.env.example" "backend\.env" >nul
)
if not exist "frontend\.env" (
    echo [INFO] Creating frontend\.env from template...
    copy "frontend\.env.example" "frontend\.env" >nul
)

where npm >nul 2>&1
if %errorlevel% neq 0 (
    echo [NOTICE] npm not found in PATH. Starting backend directly...
    start "CAVA Backend API" cmd /k "cd backend && .\venv_win\Scripts\python.exe -m uvicorn main:app --reload --host 0.0.0.0 --port 8000"
    timeout /t 3 >nul
    explorer "http://localhost:8000/docs"
    pause
    exit /b 0
)

echo [INFO] Starting CAVA Frontend and Backend...
timeout /t 3 >nul
explorer "http://localhost:5173"
call npm run all

pause

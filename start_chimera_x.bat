@echo off
title CHIMERA X — Virtual 8051 AI Security System Launcher
echo Starting CHIMERA X FastAPI Backend (port 8000)...
start "CHIMERA X Backend" cmd /k "cd /d C:\Users\Lenovo\.gemini\antigravity\scratch\chimera-x\backend && uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

echo Starting CHIMERA X React Dashboard (port 5173)...
start "CHIMERA X Frontend" cmd /k "cd /d C:\Users\Lenovo\.gemini\antigravity\scratch\chimera-x\frontend && npm run dev"

echo Waiting briefly before opening browser...
timeout /t 4 /nobreak >nul
start http://localhost:5173
echo Done! Close the two terminal windows to stop CHIMERA X.

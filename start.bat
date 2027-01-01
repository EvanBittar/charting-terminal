@echo off
cd /d %~dp0
if exist .venv\Scripts\activate.bat call .venv\Scripts\activate.bat
start "api" cmd /k python -m uvicorn app:app
start "live" cmd /k python live.py
cd web
if not exist node_modules call npm install
start "web" cmd /k npm run dev -- --open

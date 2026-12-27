@echo off
title Red de Empresas - Servidor Local
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Python no esta instalado o no esta en el PATH.
    echo Descargalo gratis desde https://www.python.org/downloads/ (marca "Add Python to PATH").
    echo.
    echo Mientras tanto, puedes abrir frontend\index.html directamente en tu navegador en Modo Demo Local.
    pause
    exit /b 1
)

echo Iniciando servidor en http://127.0.0.1:8000 ...
start "" http://127.0.0.1:8000
python backend\server.py
pause

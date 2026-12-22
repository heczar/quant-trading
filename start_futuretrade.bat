@echo off
title FutureTrade Server
cd /d "%~dp0"
echo Iniciando FutureTrade...
where node >nul 2>&1 || (
  echo [ERROR] Node.js no esta instalado. Descarga Node.js 22 LTS en https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instalando dependencias por primera vez...
  call npm install
)
node server.js
pause

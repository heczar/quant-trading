@echo off
cd /d "%~dp0"
echo Limpiando procesos Node anteriores...
taskkill /F /IM node.exe >nul 2>&1

echo Abriendo Servidor QUANT...
start "QUANT Servidor" cmd /k "cd /d "%~dp0" && node --env-file=.env server.js"

timeout /t 2 >nul
echo Abriendo Tunel Cloudflare...
start "QUANT Tunel Cloudflare" cmd /k "cd /d "%~dp0" && start_tunnel.bat"

timeout /t 2 >nul
echo Abriendo Worker IQ Option...
start "QUANT Worker IQ Option" cmd /k "cd /d "%~dp0worker" && python iq_worker.py"

echo Todo iniciado. Puedes cerrar esta ventana.
timeout /t 3 >nul

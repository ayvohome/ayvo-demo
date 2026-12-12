@echo off
rem Ayvo lokal starten: Doppelklick genuegt. Fenster schliessen beendet den Server.
cd /d "%~dp0"
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
call npm start
pause

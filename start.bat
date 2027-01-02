@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing FruitPS dependencies...
  call npm install
)
echo Starting FruitPS Supermarket Arena...
call npm run dev
pause

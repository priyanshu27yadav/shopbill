@echo off
echo ========================================================
echo   SHOPBILL - Launching Windows Desktop Software
echo ========================================================
echo.

cd /d "%~dp0"

if exist "desktop\dist-installer\win-unpacked\ShopBill.exe" (
    start "" "desktop\dist-installer\win-unpacked\ShopBill.exe"
    exit /b 0
)

cd desktop
call npm start

@echo off
chcp 65001 >nul
echo === بناء ملف التثبيت EL-Rashed-Install.exe ===
where node >nul 2>nul || (echo لازم تثبّت Node.js الأول من https://nodejs.org ثم شغّل الملف ده تاني & pause & exit /b 1)
call npm install || (echo فشل التحميل - اتأكد من الإنترنت & pause & exit /b 1)
call npm run dist || (echo فشل البناء & pause & exit /b 1)
echo.
echo تم! الملف في مجلد dist\EL-Rashed-Install.exe
pause

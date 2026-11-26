@echo off
rem Abre la app con una direccion segura (https) para probarla en el movil, incluido el microfono.
rem Descarga una herramienta gratuita (cloudflared) dentro de esta carpeta (.tools\). Sin permisos de administrador.
chcp 65001 >nul
cd /d "%~dp0"
if not exist package.json (
  echo No encuentro la carpeta del proyecto.
  pause
  exit /b 1
)

rem 1. Node: usar el de la carpeta si existe
if exist ".node\node.exe" set "PATH=%CD%\.node;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo Abre antes "Iniciar Memorias.bat" una vez ^(prepara todo^).
  pause
  exit /b 1
)
if not exist node_modules (
  echo Abre antes "Iniciar Memorias.bat" una vez ^(prepara todo^).
  pause
  exit /b 1
)

rem 2. Herramienta del tunel
if not exist ".tools" mkdir .tools
if not exist ".tools\cloudflared.exe" (
  echo Descargando lo necesario ^(solo la primera vez^)...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -UseBasicParsing 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '.tools\cloudflared.exe' } catch { exit 1 }"
  if errorlevel 1 (
    echo No se pudo descargar. Es probable que la red de la empresa lo bloquee: prueba desde la WiFi del movil o de casa.
    del ".tools\cloudflared.exe" >nul 2>nul
    pause
    exit /b 1
  )
)

rem 3. La aplicacion y el tunel (cada uno en su ventana minimizada; se cierran al terminar)
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3001 " ^| findstr LISTENING') do taskkill /PID %%p /F >nul 2>nul
del "%TEMP%\memorias-tunel.log" >nul 2>nul
start "Memorias - aplicacion" /min cmd /c "node src\server.js > "%TEMP%\memorias-app.log" 2>&1"
timeout /t 3 >nul
start "Memorias - tunel" /min cmd /c ".tools\cloudflared.exe tunnel --no-autoupdate --url http://localhost:3001 > "%TEMP%\memorias-tunel.log" 2>&1"

echo Creando la direccion segura...
set "URL="
for /l %%i in (1,1,30) do (
  if not defined URL (
    for /f "delims=" %%u in ('powershell -NoProfile -Command "$m=Select-String -Path $env:TEMP\memorias-tunel.log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1; if($m){$m.Matches[0].Value}"') do set "URL=%%u"
    if not defined URL timeout /t 1 >nul
  )
)
if not defined URL (
  echo No se pudo crear la direccion. Probablemente la red lo bloquea; prueba desde otra WiFi.
  taskkill /FI "WINDOWTITLE eq Memorias - *" /F >nul 2>nul
  taskkill /IM cloudflared.exe /F >nul 2>nul
  pause
  exit /b 1
)

echo.
echo ==============================================
echo  Abre esto en tu movil:
echo.
echo    %URL%
echo.
echo  ^(Se abre tambien un codigo QR en el navegador^)
echo  Pulsa una tecla para PARAR. La direccion cambia cada vez.
echo ==============================================
start "" "https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=%URL%"
pause >nul

rem Al terminar, parar la aplicacion y el tunel
taskkill /IM cloudflared.exe /F >nul 2>nul
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3001 " ^| findstr LISTENING') do taskkill /PID %%p /F >nul 2>nul

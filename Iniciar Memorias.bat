@echo off
rem Arranca Mi Circulo del Tiempo en Windows. No necesita permisos de administrador:
rem si el equipo no tiene Node.js, lo descarga dentro de esta carpeta (.node\).
chcp 65001 >nul
cd /d "%~dp0"
if not exist package.json (
  echo No encuentro la carpeta del proyecto.
  pause
  exit /b 1
)

rem 1. Localizar o descargar Node.js
if exist ".node\node.exe" (
  set "PATH=%CD%\.node;%PATH%"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Descargando lo necesario ^(solo la primera vez, ~1 minuto^)...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; try { $b='https://nodejs.org/dist/latest-v22.x'; $f=((Invoke-WebRequest -UseBasicParsing \"$b/SHASUMS256.txt\").Content -split \"`n\" | Where-Object { $_ -match 'win-x64\.zip' } | Select-Object -First 1).Trim().Split(' ')[-1]; Invoke-WebRequest -UseBasicParsing \"$b/$f\" -OutFile node.zip; Expand-Archive node.zip -DestinationPath .node-tmp -Force; Move-Item (Get-ChildItem .node-tmp | Select-Object -First 1).FullName .node -Force; Remove-Item node.zip, .node-tmp -Recurse -Force } catch { exit 1 }"
    if errorlevel 1 (
      echo No se pudo descargar. Revisa tu conexion a internet.
      pause
      exit /b 1
    )
    set "PATH=%CD%\.node;%PATH%"
  )
)

rem 2. Preparar la aplicacion (solo la primera vez, o si hay componentes nuevos)
set "REHACER="
if not exist ".instalado-win" set "REHACER=1"
if not exist "node_modules" set "REHACER=1"
if defined REHACER (
  echo Preparando la aplicacion ^(puede tardar unos minutos^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Error al preparar la aplicacion.
    pause
    exit /b 1
  )
  echo ok> .instalado-win
)

rem 3. Arrancar
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3001 " ^| findstr LISTENING') do taskkill /PID %%p /F >nul 2>nul
start "" cmd /c "timeout /t 3 >nul & start http://localhost:3001"
echo Aplicacion en http://localhost:3001  ^(cierra esta ventana para pararla^)
node src\server.js
pause

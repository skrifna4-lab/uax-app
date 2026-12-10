@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul

set "APP_DIR=%~dp0"
set "PS_SCRIPT=%APP_DIR%scripts\publish-apk.ps1"
set "DEFAULT_SERVER=https://uax.skrifna.uk"

echo ============================================================
echo   UAX - Compilador y Publicador OTA para %DEFAULT_SERVER%
echo ============================================================
echo.

if not exist "%PS_SCRIPT%" (
  echo [ERROR] No se encontro "%PS_SCRIPT%"
  pause
  exit /b 1
)

REM Si se pasan argumentos directos por CLI (ej: publicar-uax.bat 3.6.3 20 "Nota 1;Nota 2")
if not "%~1"=="" (
  set "ARG_VER=%~1"
  set "ARG_CODE=%~2"
  set "ARG_NOTES=%~3"
  set "ARG_NOTIFY=%~4"
  if "%ARG_NOTIFY%"=="" set "ARG_NOTIFY=true"

  if "%ARG_CODE%"=="" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" -AutoBump -Version "%ARG_VER%" -NotesText "%ARG_NOTES%" -NotifyUsers "%ARG_NOTIFY%" -ServerUrl "%DEFAULT_SERVER%"
  ) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" -Version "%ARG_VER%" -VersionCode %ARG_CODE% -NotesText "%ARG_NOTES%" -NotifyUsers "%ARG_NOTIFY%" -ServerUrl "%DEFAULT_SERVER%"
  )
  set "EXIT_CODE=%ERRORLEVEL%"
  goto :DONE
)

REM Modo interactivo: detectar version actual y sugerir la siguiente
for /f "usebackq tokens=1,2 delims=|" %%A in (`powershell -NoProfile -Command "$t=[IO.File]::ReadAllText('%APP_DIR%android\app\build.gradle'); $v=if($t -match 'versionName\s+\"([^\"]+)\"'){$Matches[1]}else{'1.0.0'}; $c=if($t -match 'versionCode\s+(\d+)'){$Matches[1]}else{'1'}; $p=$v.Split('.'); if($p.Count -ge 3 -and $p[-1] -match '^\d+$'){$p[-1]=([int]$p[-1]+1).ToString(); $nv=$p -join '.'}else{$nv=\"$v.1\"}; $nc=[int]$c+1; Write-Output \"$v $c|$nv $nc\""`) do (
  set "CURR_INFO=%%A"
  set "NEXT_INFO=%%B"
)

for /f "tokens=1,2" %%A in ("%CURR_INFO%") do (
  set "CURR_VER=%%A"
  set "CURR_CODE=%%B"
)
for /f "tokens=1,2" %%A in ("%NEXT_INFO%") do (
  set "SUG_VER=%%A"
  set "SUG_CODE=%%B"
)

REM Verificar que UAX_PUBLISH_TOKEN exista en entorno actual o de usuario (sin imprimirlo)
for /f "usebackq" %%T in (`powershell -NoProfile -Command "$t=$env:UAX_PUBLISH_TOKEN; if(-not $t){$t=[Environment]::GetEnvironmentVariable('UAX_PUBLISH_TOKEN','User')}; if($t){Write-Output 'OK'}else{Write-Output 'MISSING'}"`) do set "TOKEN_STATUS=%%T"

echo Version actual en proyecto : v%CURR_VER% (Build %CURR_CODE%)
echo Siguiente sugerida         : v%SUG_VER% (Build %SUG_CODE%)
if "%TOKEN_STATUS%"=="OK" (
  echo Token UAX_PUBLISH_TOKEN    : Detectado en variables de entorno
) else (
  echo [AVISO] UAX_PUBLISH_TOKEN no detectado en variables de entorno.
  set /p "INPUT_TOKEN=Ingresa tu UAX_PUBLISH_TOKEN (o Enter para cancelar): "
  if "%INPUT_TOKEN%"=="" (
    echo Operacion cancelada. Configuralo con: setx UAX_PUBLISH_TOKEN "TU_TOKEN"
    set "EXIT_CODE=1"
    goto :DONE
  )
  set "UAX_PUBLISH_TOKEN=%INPUT_TOKEN%"
)

echo.
set /p "IN_VER=Nueva version [%SUG_VER%]: "
if "%IN_VER%"=="" set "IN_VER=%SUG_VER%"

set /p "IN_CODE=Nuevo Build / versionCode [%SUG_CODE%]: "
if "%IN_CODE%"=="" set "IN_CODE=%SUG_CODE%"

set /p "IN_NOTES=Notas de version (separa varias con ; ): "
if "%IN_NOTES%"=="" set "IN_NOTES=Mejoras de estabilidad, rendimiento y actualizacion OTA"

set /p "IN_PUSH=Enviar notificacion push FCM a los usuarios? [S/n]: "
set "NOTIFY_BOOL=true"
if /i "%IN_PUSH%"=="n" set "NOTIFY_BOOL=false"
if /i "%IN_PUSH%"=="no" set "NOTIFY_BOOL=false"

echo.
echo Iniciando compilacion y subida de UAX v%IN_VER% (Build %IN_CODE%)...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" -Version "%IN_VER%" -VersionCode %IN_CODE% -NotesText "%IN_NOTES%" -NotifyUsers "%NOTIFY_BOOL%" -ServerUrl "%DEFAULT_SERVER%"
set "EXIT_CODE=%ERRORLEVEL%"

:DONE
echo.
if "%EXIT_CODE%"=="0" (
  echo [OK] Compilacion y publicacion completadas en %DEFAULT_SERVER%
) else (
  echo [ERROR] El proceso termino con codigo %EXIT_CODE%
)
echo.
pause
exit /b %EXIT_CODE%

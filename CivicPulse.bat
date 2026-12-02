@echo off
setlocal EnableExtensions
title CivicPulse Launcher

rem Resolve project paths relative to this batch file location
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

set "BACKEND_DIR=%ROOT_DIR%\backend"
set "FRONTEND_DIR=%ROOT_DIR%\frontend"
set "BACKEND_PYTHON=%BACKEND_DIR%\.venv\Scripts\python.exe"
set "BACKEND_APP=%BACKEND_DIR%\app\main.py"
set "FRONTEND_PKG=%FRONTEND_DIR%\package.json"
set "BACKEND_HEALTH_URL=http://127.0.0.1:8000/health"
set "FRONTEND_URL=http://localhost:5173"

echo ============================================================
echo   CivicPulse Complete Environment Launcher
echo ============================================================
echo.

rem ------------------------------------------------------------
rem 0. Pre-flight validation of existing project files & tools
rem ------------------------------------------------------------
if not exist "%BACKEND_DIR%\" (
    echo [ERROR] Backend directory not found:
    echo         "%BACKEND_DIR%"
    echo.
    pause
    exit /b 1
)

if not exist "%BACKEND_PYTHON%" (
    echo [ERROR] Backend Python virtual environment not found:
    echo         "%BACKEND_PYTHON%"
    echo         Ensure backend\.venv exists before launching CivicPulse.
    echo.
    pause
    exit /b 1
)

if not exist "%BACKEND_APP%" (
    echo [ERROR] Backend FastAPI entrypoint not found:
    echo         "%BACKEND_APP%"
    echo.
    pause
    exit /b 1
)

if not exist "%FRONTEND_DIR%\" (
    echo [ERROR] Frontend directory not found:
    echo         "%FRONTEND_DIR%"
    echo.
    pause
    exit /b 1
)

if not exist "%FRONTEND_PKG%" (
    echo [ERROR] Frontend package.json not found:
    echo         "%FRONTEND_PKG%"
    echo.
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm was not found in PATH.
    echo         Ensure Node.js and npm are installed and available in PATH.
    echo.
    pause
    exit /b 1
)

rem ------------------------------------------------------------
rem 1. Read configured PostgreSQL host & port safely (no secrets)
rem ------------------------------------------------------------
set "PG_HOST=localhost"
set "PG_PORT=5432"
pushd "%BACKEND_DIR%" >nul
for /f "usebackq tokens=1,2 delims=|" %%A in (`.venv\Scripts\python.exe -c "from urllib.parse import urlsplit; from app.core.config import get_settings; s = get_settings(); raw = s.DATABASE_URL.get_secret_value() if s.DATABASE_URL else ''; p = urlsplit(raw) if raw else None; print((p.hostname if p and p.hostname else 'localhost') + '|' + str(p.port if p and p.port else 5432))" 2^>nul`) do (
    set "PG_HOST=%%A"
    set "PG_PORT=%%B"
)
popd >nul

rem ------------------------------------------------------------
rem 2. Inspect actual installed PostgreSQL Windows service
rem ------------------------------------------------------------
echo [CHECK] Inspecting installed PostgreSQL Windows service...
set "PG_SERVICE="
set "PG_DISPLAY="
set "PG_STATUS="
for /f "usebackq tokens=1,2,3 delims=|" %%A in (`powershell -NoProfile -Command "$s = Get-Service | Where-Object { $_.Name -like '*postgres*' -or $_.DisplayName -like '*postgres*' } | Sort-Object @{Expression={$_.Status -eq 'Running'}; Descending=$true}, Name | Select-Object -First 1; if ($s) { Write-Output ($s.Name + '|' + $s.DisplayName + '|' + $s.Status) }" 2^>nul`) do (
    set "PG_SERVICE=%%A"
    set "PG_DISPLAY=%%B"
    set "PG_STATUS=%%C"
)

if not defined PG_SERVICE (
    echo [INFO] No PostgreSQL Windows service was detected.
    echo        Checking whether PostgreSQL is already listening on %PG_HOST%:%PG_PORT%...
    pushd "%BACKEND_DIR%" >nul
    .venv\Scripts\python.exe -c "import socket; s = socket.create_connection(('%PG_HOST%', %PG_PORT%), timeout=2); s.close()" >nul 2>&1
    set "PG_PORT_RC=%errorlevel%"
    popd >nul
    if not "%PG_PORT_RC%"=="0" (
        echo [ERROR] No PostgreSQL Windows service was found on this machine,
        echo         and PostgreSQL is not accepting connections on %PG_HOST%:%PG_PORT%.
        echo         Please start your local PostgreSQL server manually and try again.
        echo.
        pause
        exit /b 1
    )
    goto pg_port_ready
)

echo [INFO] Detected service: %PG_SERVICE% (%PG_DISPLAY%)
echo [INFO] Service status:   %PG_STATUS%

if /I "%PG_STATUS%"=="Running" (
    echo [OK] PostgreSQL service "%PG_SERVICE%" is already running.
    goto check_pg_port
)

if /I "%PG_STATUS%"=="StartPending" (
    echo [WAIT] PostgreSQL service "%PG_SERVICE%" is currently starting...
    goto check_pg_port
)

rem ------------------------------------------------------------
rem 3. Service is stopped: start only if permitted
rem ------------------------------------------------------------
net session >nul 2>&1
if errorlevel 1 (
    echo.
    echo [ERROR] PostgreSQL service "%PG_SERVICE%" is currently stopped, and
    echo         administrator permission is required to start this service.
    echo.
    echo         To continue, choose one of the following:
    echo           1. Right-click CivicPulse.bat and select "Run as administrator", OR
    echo           2. Start "%PG_SERVICE%" manually from Windows Services (services.msc),
    echo              then run CivicPulse.bat again.
    echo.
    pause
    exit /b 1
)

echo [STARTING] Starting PostgreSQL service "%PG_SERVICE%"...
net start "%PG_SERVICE%"
if errorlevel 1 (
    echo.
    echo [ERROR] Failed to start PostgreSQL service "%PG_SERVICE%".
    echo         Verify the service configuration in Windows Services (services.msc)
    echo         or start PostgreSQL manually before retrying.
    echo.
    pause
    exit /b 1
)
echo [OK] PostgreSQL service "%PG_SERVICE%" started.

rem ------------------------------------------------------------
rem 4. Verify PostgreSQL is accepting connections on %PG_HOST%:%PG_PORT%
rem ------------------------------------------------------------
:check_pg_port
echo [CHECK] Verifying PostgreSQL TCP connectivity on %PG_HOST%:%PG_PORT%...
set "PG_TRIES=0"

:wait_pg_port
pushd "%BACKEND_DIR%" >nul
.venv\Scripts\python.exe -c "import socket; s = socket.create_connection(('%PG_HOST%', %PG_PORT%), timeout=2); s.close()" >nul 2>&1
set "PG_PORT_RC=%errorlevel%"
popd >nul
if "%PG_PORT_RC%"=="0" goto pg_port_ready

set /a PG_TRIES+=1
if %PG_TRIES% GEQ 10 (
    echo [ERROR] PostgreSQL is not accepting connections on %PG_HOST%:%PG_PORT%.
    echo         Verify PostgreSQL is running and configured to listen on port %PG_PORT%.
    echo.
    pause
    exit /b 1
)
timeout /t 1 /nobreak >nul 2>&1 || ping -n 2 127.0.0.1 >nul
goto wait_pg_port

:pg_port_ready
echo [OK] PostgreSQL is accepting connections on %PG_HOST%:%PG_PORT%.

rem ------------------------------------------------------------
rem 5. Verify existing CivicPulse database connection safely
rem ------------------------------------------------------------
echo [CHECK] Verifying CivicPulse database connection...
pushd "%BACKEND_DIR%" >nul
.venv\Scripts\python.exe -c "import sys; from app.database.session import verify_database_connection; ok, msg = verify_database_connection(); print(msg); sys.exit(0 if ok else 1)"
set "DB_CHECK_RC=%errorlevel%"
popd >nul
if not "%DB_CHECK_RC%"=="0" (
    echo.
    echo [ERROR] CivicPulse database connection check failed.
    echo         Verify PostgreSQL is running and backend\.env is properly configured.
    echo.
    pause
    exit /b 1
)
echo [OK] CivicPulse database connection verified.
echo.

rem ------------------------------------------------------------
rem 6. Check ports 8000 & 5173 and start Backend / Frontend
rem ------------------------------------------------------------
set "PORT_8000_BUSY=0"
set "PORT_5173_BUSY=0"
set "LAUNCHED_ANY=0"

netstat -ano | findstr /R /C:"^  *TCP  *[^ ]*:8000  *[^ ]*  *LISTENING" >nul 2>&1
if not errorlevel 1 set "PORT_8000_BUSY=1"

netstat -ano | findstr /R /C:"^  *TCP  *[^ ]*:5173  *[^ ]*  *LISTENING" >nul 2>&1
if not errorlevel 1 set "PORT_5173_BUSY=1"

if "%PORT_8000_BUSY%"=="1" (
    echo [WARNING] Port 8000 is already occupied.
    echo           Skipping backend startup to avoid duplicate instances.
    echo           Existing process on port 8000 was left untouched.
    echo.
) else (
    echo [STARTING] FastAPI backend in a new Command Prompt window...
    start "CivicPulse Backend (127.0.0.1:8000)" /D "%BACKEND_DIR%" cmd /k ".venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
    set "LAUNCHED_ANY=1"
)

echo [CHECK] Verifying FastAPI backend health endpoint (%BACKEND_HEALTH_URL%)...
set "HEALTH_TRIES=0"

:wait_backend_health
pushd "%BACKEND_DIR%" >nul
.venv\Scripts\python.exe -c "import json, sys, urllib.request; r = urllib.request.urlopen('%BACKEND_HEALTH_URL%', timeout=2); data = json.loads(r.read().decode('utf-8')); sys.exit(0 if r.status == 200 and data.get('status') == 'ok' else 1)" >nul 2>&1
set "HEALTH_RC=%errorlevel%"
popd >nul
if "%HEALTH_RC%"=="0" goto backend_healthy

set /a HEALTH_TRIES+=1
if %HEALTH_TRIES% GEQ 15 (
    echo [ERROR] FastAPI backend health check failed at %BACKEND_HEALTH_URL%.
    echo         Check the CivicPulse Backend window (or existing process on port 8000).
    echo.
    pause
    exit /b 1
)
timeout /t 1 /nobreak >nul 2>&1 || ping -n 2 127.0.0.1 >nul
goto wait_backend_health

:backend_healthy
echo [OK] FastAPI backend /health check passed.
echo.

if "%PORT_5173_BUSY%"=="1" (
    echo [WARNING] Port 5173 is already occupied.
    echo           Skipping frontend startup to avoid duplicate instances.
    echo           Existing process on port 5173 was left untouched.
    echo.
) else (
    echo [STARTING] React + Vite frontend in a new Command Prompt window...
    start "CivicPulse Frontend (localhost:5173)" /D "%FRONTEND_DIR%" cmd /k "npm run dev"
    set "LAUNCHED_ANY=1"
)

echo [CHECK] Verifying React + Vite frontend (%FRONTEND_URL%)...
set "FE_TRIES=0"

:wait_frontend
pushd "%BACKEND_DIR%" >nul
.venv\Scripts\python.exe -c "import sys, urllib.request; r = urllib.request.urlopen('%FRONTEND_URL%', timeout=3); sys.exit(0 if 200 <= r.status < 400 else 1)" >nul 2>&1
set "FE_RC=%errorlevel%"
popd >nul
if "%FE_RC%"=="0" goto frontend_ready

set /a FE_TRIES+=1
if %FE_TRIES% GEQ 15 (
    echo [ERROR] Frontend dev server did not respond at %FRONTEND_URL%.
    echo         Check the CivicPulse Frontend window for startup errors.
    echo.
    pause
    exit /b 1
)
timeout /t 1 /nobreak >nul 2>&1 || ping -n 2 127.0.0.1 >nul
goto wait_frontend

:frontend_ready
echo [OK] Frontend dev server is responding at %FRONTEND_URL%.
echo.

if "%LAUNCHED_ANY%"=="0" (
    echo [INFO] Neither server was launched because ports 8000 and 5173 are already in use.
    echo        All health checks succeeded. Open %FRONTEND_URL% in your browser.
    echo.
    pause
    exit /b 0
)

rem ------------------------------------------------------------
rem 7. Open browser only after all startup checks succeed
rem ------------------------------------------------------------
echo [OPEN] All startup checks passed. Opening %FRONTEND_URL% in your default browser...
start "" "%FRONTEND_URL%"

echo.
echo ============================================================
echo   CivicPulse Startup Complete
echo   PostgreSQL: %PG_HOST%:%PG_PORT%
echo   Backend:    http://127.0.0.1:8000
echo   Frontend:   %FRONTEND_URL%
echo   Keep the Backend and Frontend windows open while running.
echo   Close those windows (or press Ctrl+C in them) to stop.
echo ============================================================
echo.

if "%PORT_8000_BUSY%"=="1" (
    pause
    exit /b 0
)
if "%PORT_5173_BUSY%"=="1" (
    pause
    exit /b 0
)

timeout /t 3 /nobreak >nul 2>&1 || ping -n 4 127.0.0.1 >nul
exit /b 0

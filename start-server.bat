@echo off
echo =====================================
echo  CXR Reporter — Local Dev Server
echo =====================================
echo.

REM Try Python 3 first
where python >nul 2>&1
if %errorlevel%==0 (
    echo Starting Python HTTP server on http://localhost:8081
    echo Press Ctrl+C to stop.
    echo.
    start "" http://localhost:8081
    python -m http.server 8081
    goto :eof
)

REM Try Python 2 fallback
where python2 >nul 2>&1
if %errorlevel%==0 (
    echo Starting Python 2 HTTP server on http://localhost:8081
    start "" http://localhost:8081
    python2 -m SimpleHTTPServer 8081
    goto :eof
)

REM Try Node.js http-server
where npx >nul 2>&1
if %errorlevel%==0 (
    echo Starting Node http-server on http://localhost:8081
    start "" http://localhost:8081
    npx http-server -p 8081 --cors
    goto :eof
)

echo ERROR: No server found.
echo Please install Python (https://python.org) or Node.js (https://nodejs.org)
pause

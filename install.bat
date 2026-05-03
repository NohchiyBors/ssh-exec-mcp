@echo off
echo === SSH-Exec MCP: install and build ===
cd /d "%~dp0"
echo.
echo [1/3] Installing dependencies...
call npm install
if errorlevel 1 (echo ERROR: npm install failed && pause && exit /b 1)
echo.
echo [2/3] Building TypeScript...
call npm run build
if errorlevel 1 (echo ERROR: build failed && pause && exit /b 1)
echo.
echo [3/3] Done! dist/index.js is ready.
echo.
echo Add to claude_desktop_config.json:
echo {
echo   "mcpServers": {
echo     "ssh-exec": {
echo       "command": "node",
echo       "args": ["%~dp0dist/index.js"]
echo     }
echo   }
echo }
echo.
pause

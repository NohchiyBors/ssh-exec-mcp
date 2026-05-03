@echo off
setlocal

set "INNER=%~dp0"
:: Remove trailing backslash
if "%INNER:~-1%"=="\" set "INNER=%INNER:~0,-1%"

:: Parent folder = one level up
for %%I in ("%INNER%") do set "OUTER=%%~dpI"
if "%OUTER:~-1%"=="\" set "OUTER=%OUTER:~0,-1%"

echo Moving contents of:
echo   %INNER%
echo into:
echo   %OUTER%
echo.

:: Move all files and folders from inner to outer
for /d %%D in ("%INNER%\*") do (
    set "NAME=%%~nxD"
    if /i not "%%~nxD"=="." if /i not "%%~nxD"==".." (
        echo [DIR]  %%~nxD
        move /y "%%D" "%OUTER%\" >nul
    )
)
for %%F in ("%INNER%\*") do (
    echo [FILE] %%~nxF
    move /y "%%F" "%OUTER%\" >nul
)

:: Remove this script itself last (it was already moved above if it's in INNER)
echo.
echo Done. You can delete the now-empty folder:
echo   %INNER%
echo.
pause

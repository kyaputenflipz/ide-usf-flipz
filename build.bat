@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ===  Stethoscore - criar o programa (.exe)  ===
echo.
set PY=
where py >nul 2>nul && set PY=py
if not defined PY where python >nul 2>nul && set PY=python
if not defined PY (
  echo  [ERRO] Nao encontrei o Python neste computador.
  echo  Instale-o em https://www.python.org/downloads/  e marque "Add python.exe to PATH".
  echo.
  pause
  exit /b 1
)
echo  [1/2] A instalar o PyInstaller...
%PY% -m pip install --upgrade --quiet pip pyinstaller
if errorlevel 1 goto erro
echo  [2/2] A criar o Stethoscore.exe (demora 1-2 minutos)...
%PY% -m PyInstaller --noconfirm --clean --onefile --windowed --log-level WARN ^
  --name "Stethoscore" --icon "stethoscore\icon.ico" ^
  --add-data "stethoscore\web;web" --add-data "stethoscore\default_indicators.json;." ^
  --paths stethoscore stethoscore\app.py
if errorlevel 1 goto erro
rmdir /s /q build >nul 2>nul
del /q "Stethoscore.spec" >nul 2>nul
echo.
echo  PRONTO!  O programa esta em:  %cd%\dist\Stethoscore.exe
echo  Copie esse ficheiro para o computador do trabalho.
echo.
explorer dist
pause
exit /b 0
:erro
echo.
echo  [ERRO] Algo correu mal. Tire um print desta janela e envie-o.
pause
exit /b 1

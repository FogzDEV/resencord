@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem ======== EDITE AQUI ========
rem Codigo que os amigos usam pra criar conta (deixe vazio pra cadastro aberto)
set CODIGO_CONVITE=
set NOME_SERVIDOR=Resencord
set CANAIS_TEXTO=geral,jogos,memes
set CANAIS_VOZ=Sala 1,Sala 2
set PORT=3000
rem ============================

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  O Node.js nao esta instalado. Baixe em https://nodejs.org e rode este arquivo de novo.
  echo.
  pause
  exit /b
)

start "" http://localhost:%PORT%
node server.js
pause

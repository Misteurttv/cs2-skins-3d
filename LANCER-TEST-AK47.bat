@echo off
chcp 65001 >nul
title CS2 Skins 3D
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils-cz\fabriquer.ps1" -Test
if errorlevel 1 pause

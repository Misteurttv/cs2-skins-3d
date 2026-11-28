@echo off
chcp 65001 >nul
title CS2 Skins 3D (test M4A4)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils-cz\fabriquer.ps1" -Test -Arme weapon_m4a1 -NomArme M4A4 -Complet
if errorlevel 1 pause

# CS2 Skins 3D - fabrique les skins des armes de CS2 en 3D, à partir du jeu installé.
#
# Lancé par LANCER-TEST-AK47.bat (test : AK-47 seulement) ou LANCER-TOUTES-LES-ARMES.bat (tout).
# Tout est rangé dans C:\CounterZone-3D :
#   outils\      Node.js, .NET, ValveResourceFormat, cwebp, l'outil C# compilé (téléchargés une seule fois)
#   resultat\    ce qui est fabriqué (relancer ne refait que ce qui a changé)
#   a-envoyer\   rapport.zip (contrôle) et pour-le-site\ (tous les fichiers, prêts pour un site web)
#   journal.txt  tout ce qui s'est passé (utile en cas de souci)
# Le jeu est seulement LU (jamais modifié). Aucun compte, aucun mot de passe, aucune clé n'est demandé.

param([switch]$Test, [string]$Arme = 'weapon_ak47', [string]$NomArme = 'AK-47', [switch]$Complet)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Racine   = 'C:\CounterZone-3D'
$Outils   = Join-Path $Racine 'outils'
$Resultat = Join-Path $Racine 'resultat'
$Envoi    = Join-Path $Racine 'a-envoyer'
$Projet   = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Force -Path $Racine, $Outils, $Resultat, $Envoi | Out-Null
Start-Transcript -Path (Join-Path $Racine 'journal.txt') -Force | Out-Null

function Etape($n, $texte) { Write-Host ''; Write-Host "=== Etape $n : $texte ===" -ForegroundColor Yellow }
function Ok($texte) { Write-Host "  OK  $texte" -ForegroundColor Green }
function Stop-Erreur($texte) {
  Write-Host ''
  Write-Host "  PROBLEME : $texte" -ForegroundColor Red
  Write-Host "  Le detail est dans $Racine\journal.txt" -ForegroundColor Red
  Stop-Transcript | Out-Null
  Read-Host 'Appuie sur Entree pour fermer'
  exit 1
}
# Toute erreur imprévue : on l'affiche et on garde la fenêtre ouverte (au lieu de la fermer d'un coup).
trap { Stop-Erreur "erreur imprevue : $($_.Exception.Message)" }

function Telecharger($url, $fichier) {
  Write-Host "  Telechargement de $url ..."
  try { Invoke-WebRequest -Uri $url -OutFile $fichier -UseBasicParsing } catch { Stop-Erreur "telechargement impossible ($url) : $($_.Exception.Message)" }
}
function Verifier-Empreinte($fichier, $attendu) {
  $h = (Get-FileHash -Algorithm SHA256 -Path $fichier).Hash.ToLower()
  if ($h -ne $attendu.ToLower()) { Remove-Item $fichier -Force; Stop-Erreur "le fichier $fichier n'est pas le bon (empreinte $h au lieu de $attendu)" }
}
function Lancer($exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { Stop-Erreur "$([IO.Path]::GetFileName($exe)) s'est arrete avec le code $LASTEXITCODE" }
}

Write-Host ''
Write-Host '  CS2 SKINS 3D - Fabrication des skins en 3D' -ForegroundColor Cyan
if ($Test) { Write-Host "  Mode TEST : $NomArme seulement" -ForegroundColor Cyan } else { Write-Host '  Mode COMPLET : toutes les armes' -ForegroundColor Cyan }

# ---------------------------------------------------------------------------------------------------------------
Etape 1 'Verifications'
if (-not [Environment]::Is64BitOperatingSystem) { Stop-Erreur 'il faut un Windows 64 bits' }
$libre = [math]::Round((Get-PSDrive C).Free / 1GB)
$besoin = 30; if ($Test) { $besoin = 8 }
if ($libre -lt $besoin) { Stop-Erreur "il n'y a que $libre Go de libre sur le disque C: (il en faut au moins $besoin)" }
Ok "$libre Go libres sur C:"
if (Get-Process -Name cs2 -ErrorAction SilentlyContinue) { Stop-Erreur 'CS2 est ouvert : ferme le jeu puis relance' }
Ok 'CS2 est ferme'

# ---------------------------------------------------------------------------------------------------------------
Etape 2 'Recherche de CS2 sur ton PC'
$cs2 = $null
$candidats = @()
try {
  $steam = (Get-ItemProperty -Path 'HKCU:\Software\Valve\Steam' -ErrorAction Stop).SteamPath -replace '/', '\'
  $candidats += $steam
  $vdf = Join-Path $steam 'steamapps\libraryfolders.vdf'
  if (Test-Path $vdf) { foreach ($m in [regex]::Matches((Get-Content $vdf -Raw), '"path"\s+"([^"]+)"')) { $candidats += ($m.Groups[1].Value -replace '\\\\', '\') } }
} catch { }
foreach ($lib in $candidats) {
  $d = Join-Path $lib 'steamapps\common\Counter-Strike Global Offensive'
  if (Test-Path (Join-Path $d 'game\csgo\pak01_dir.vpk')) { $cs2 = $d; break }
}
if (-not $cs2) {
  Write-Host "  Je n'ai pas trouve CS2 tout seul."
  $cs2 = Read-Host '  Colle le chemin du dossier "Counter-Strike Global Offensive" puis Entree'
  $cs2 = $cs2.Trim('"', ' ')
  if (-not (Test-Path (Join-Path $cs2 'game\csgo\pak01_dir.vpk'))) { Stop-Erreur "pas de game\csgo\pak01_dir.vpk dans $cs2" }
}
Ok "CS2 trouve : $cs2"

# ---------------------------------------------------------------------------------------------------------------
Etape 3 "Installation des outils (une seule fois, dans $Outils)"
# Node.js (version 22, celle « LTS »), vérifié avec la liste d'empreintes officielle.
$node = Join-Path $Outils 'node\node.exe'
if (-not (Test-Path $node)) {
  $sums = Join-Path $Outils 'SHASUMS256.txt'
  Telecharger 'https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt' $sums
  $ligne = Get-Content $sums | Where-Object { $_ -match 'node-v22[\d.]+-win-x64\.zip$' } | Select-Object -First 1
  if (-not $ligne) { Stop-Erreur 'version de Node.js introuvable' }
  $hash, $nom = $ligne -split '\s+'
  $zip = Join-Path $Outils $nom
  Telecharger "https://nodejs.org/dist/latest-v22.x/$nom" $zip
  Verifier-Empreinte $zip $hash
  Expand-Archive -Path $zip -DestinationPath $Outils -Force
  Rename-Item (Join-Path $Outils ($nom -replace '\.zip$', '')) 'node'
  Remove-Item $zip, $sums -Force
}
Ok "Node.js : $(& $node --version)"

# .NET 10 (pour compiler l'outil qui lit les fichiers du jeu), par le script officiel de Microsoft.
$dotnet = Join-Path $Outils 'dotnet\dotnet.exe'
if (-not (Test-Path $dotnet)) {
  $inst = Join-Path $Outils 'dotnet-install.ps1'
  Telecharger 'https://dot.net/v1/dotnet-install.ps1' $inst
  & powershell -NoProfile -ExecutionPolicy Bypass -File $inst -Channel 10.0 -InstallDir (Join-Path $Outils 'dotnet') -NoPath
  if (-not (Test-Path $dotnet)) { Stop-Erreur "l'installation de .NET 10 n'a pas marche" }
  Remove-Item $inst -Force
}
Ok ".NET : $(& $dotnet --version)"

# ValveResourceFormat 20.1 (la bibliothèque qui sait lire les fichiers de Valve), version officielle vérifiée.
$feed = Join-Path $Outils 'vrf-feed'
$vrf = Join-Path $feed 'ValveResourceFormat.20.1.7467.nupkg'
if (-not (Test-Path $vrf)) {
  New-Item -ItemType Directory -Force -Path $feed | Out-Null
  Telecharger 'https://github.com/ValveResourceFormat/ValveResourceFormat/releases/download/20.1/ValveResourceFormat.nupkg' $vrf
  Verifier-Empreinte $vrf '640e8612e09654ac2e0e9c74d076e0ddc1f72ea61ba6e7f5efeaa84565f9d3ee'
}
Ok 'ValveResourceFormat 20.1'

# cwebp 1.6.0 (Google), pour compresser les textures en WebP.
$cwebp = Join-Path $Outils 'libwebp-1.6.0-windows-x64\bin\cwebp.exe'
if (-not (Test-Path $cwebp)) {
  $zip = Join-Path $Outils 'libwebp.zip'
  Telecharger 'https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-1.6.0-windows-x64.zip' $zip
  Expand-Archive -Path $zip -DestinationPath $Outils -Force
  Remove-Item $zip -Force
  if (-not (Test-Path $cwebp)) { Stop-Erreur "cwebp introuvable apres l'installation" }
}
Ok 'cwebp'

# ---------------------------------------------------------------------------------------------------------------
Etape 4 "Compilation de l'outil qui lit les fichiers du jeu"
$env:DOTNET_ROOT = Join-Path $Outils 'dotnet'
$env:DOTNET_CLI_HOME = Join-Path $Outils 'dotnet-home'
$env:NUGET_PACKAGES = Join-Path $Outils 'nuget-packages'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_NOLOGO = '1'
$src = Join-Path $Projet 'pipeline\shader-dump'
@"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="vrf-release" value="$feed" />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
  </packageSources>
  <packageSourceMapping>
    <packageSource key="vrf-release"><package pattern="ValveResourceFormat" /></packageSource>
    <packageSource key="nuget.org"><package pattern="*" /></packageSource>
  </packageSourceMapping>
</configuration>
"@ | Set-Content -Path (Join-Path $src 'nuget.config') -Encoding UTF8
$tool = Join-Path $Outils 'shader-dump\shader-dump.exe'
Lancer $dotnet @('build', $src, '-c', 'Release', '-o', (Join-Path $Outils 'shader-dump'), "-p:BaseIntermediateOutputPath=$(Join-Path $Outils 'shader-dump-obj')\", '-v', 'quiet', '-nologo')
if (-not (Test-Path $tool)) { Stop-Erreur "l'outil n'a pas ete compile" }
Ok 'outil pret'

# ---------------------------------------------------------------------------------------------------------------
$env:CS2_SOURCE = $cs2
$env:CS2_EXTRACTED = $Resultat
$env:CS2_CATALOG = Join-Path $Racine 'catalogue'
$env:CS2_REFERENCE = Join-Path $Racine 'references'
$env:SHADER_DUMP = $tool
$env:CWEBP = $cwebp
Set-Location $Projet

Etape 5 'Lecture des shaders du jeu (quelques secondes)'
foreach ($s in 'csgo_customweapon', 'csgo_customglove') {
  Lancer $tool @('--vpk', (Join-Path $cs2 'game\csgo\shaders_vulkan_dir.vpk'), '--shader', $s, '--out', (Join-Path $Resultat 'shaders-raw'))
}
Lancer $node @('pipeline\convert-shaders.mjs')
Ok 'shaders convertis'

Etape 6 'Fabrication des armes (le plus long : laisse tourner)'
$debut = Get-Date
if ($Test) { Lancer $node @('pipeline\build.mjs', '--guns-only', '--only', $Arme) }
else { Lancer $node @('pipeline\build.mjs', '--guns-only') }
Ok "armes fabriquees en $([math]::Round(((Get-Date) - $debut).TotalMinutes, 1)) min"

Etape 7 'Compression des textures en WebP'
Lancer $node @('pipeline\compress.mjs')
Ok 'textures compressees'

Etape 8 'Preparation de ce qu il faut envoyer'
$nomZip = 'rapport.zip'; if ($Test) { $nomZip = "test-$($NomArme.ToLower() -replace '[^a-z0-9]', '').zip" }
$dossier = Join-Path $Envoi 'dossier-rapport'
$pourSite = Join-Path $Envoi 'pour-le-site'
$paquet = @('outils-cz\paquet.mjs', '--sortie', $dossier)
if ($Test) { $paquet += '--test'; if ($Complet) { $paquet += '--complet' } } else { $paquet += @('--site', $pourSite) }
Lancer $node $paquet
New-Item -ItemType Directory -Force -Path (Join-Path $dossier 'rapport') | Out-Null
Copy-Item (Join-Path $Racine 'journal.txt') (Join-Path $dossier 'rapport\journal.txt') -ErrorAction SilentlyContinue
$zipFinal = Join-Path $Envoi $nomZip
if (Test-Path $zipFinal) { Remove-Item $zipFinal -Force }
Compress-Archive -Path (Join-Path $dossier '*') -DestinationPath $zipFinal -CompressionLevel Optimal
Remove-Item $dossier -Recurse -Force
$taille = [math]::Round((Get-Item $zipFinal).Length / 1MB, 1)
Ok "$nomZip ($taille Mo)"

Write-Host ''
Write-Host '  TERMINE !' -ForegroundColor Green
Write-Host "  1) Rapport de controle : $zipFinal" -ForegroundColor Green
if (-not $Test) {
  $go = [math]::Round(((Get-ChildItem -Path $pourSite -Recurse -File | Measure-Object -Property Length -Sum).Sum) / 1GB, 2)
  Write-Host "  2) Tous les fichiers 3D : $pourSite\modeles-3d ($go Go)" -ForegroundColor Green
}
Stop-Transcript | Out-Null
Start-Process explorer.exe "/select,`"$zipFinal`""
Read-Host 'Appuie sur Entree pour fermer'

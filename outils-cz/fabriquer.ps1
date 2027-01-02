# CS2 Skins 3D - fabrique les skins des armes de CS2 en 3D, à partir du jeu installé.
#
# Lancé par LANCER.bat (menu) (armes, couteaux, gants, agents,
# stickers, patchs, porte-clés). Ce qui est déjà fait est gardé : relancer ne fabrique que ce qui manque.
# Tout est rangé dans C:\CounterZone-3D :
#   outils\      Node.js, .NET, ValveResourceFormat, cwebp, l'outil C# compilé (téléchargés une seule fois)
#   resultat\    ce qui est fabriqué (relancer ne refait que ce qui a changé)
#   a-envoyer\   rapport.zip (contrôle) et pour-le-site\ (tous les fichiers, prêts pour un site web)
#   journal.txt  tout ce qui s'est passé (utile en cas de souci)
# Le jeu est seulement LU (jamais modifié). Aucun compte, aucun mot de passe, aucune clé n'est demandé.

param([switch]$Test, [string]$Arme = 'weapon_ak47', [string]$NomArme = 'AK-47', [switch]$Complet, [string]$Choix = '')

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

# Chaque étape : son numéro sur 8, un sablier, et le titre de la fenêtre (visible même fenêtre réduite).
function Titre($t) { try { $Host.UI.RawUI.WindowTitle = $t } catch { } }

# La barre fixe tout en bas (comme « apt » sous Linux) : elle avance sur TOUT le travail, les lignes défilent au-dessus.
# Le dessin pendant les étapes 6 à 8 est fait par pipeline\lib\barre.mjs. Une vieille fenêtre qui ne sait pas faire : pas de barre, rien ne change.
$script:BarreOk = $false
$script:BarreFin = 0
$script:BarreParts = @{}
$e = [string][char]27
function Ouvrir-Barre {
  try {
    if ([Console]::IsOutputRedirected -or [Console]::WindowHeight -lt 8) { return }
    if ($env:OS -eq 'Windows_NT') {
      $api = Add-Type -Name CzFenetre -Namespace Cz -PassThru -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int n);
[DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m);
[DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);
'@
      $h = $api::GetStdHandle(-11); $m = [uint32]0
      if (-not $api::GetConsoleMode($h, [ref]$m)) { return }
      if (-not $api::SetConsoleMode($h, ($m -bor 4))) { return }
    }
    $script:BarreOk = $true
    $script:BarreDebut = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()
    $env:CZ_BARRE = '1'; $env:CZ_BARRE_DEBUT = [string]$script:BarreDebut
    # une ligne libre sous le texte, puis la dernière ligne est réservée
    [Console]::Write("`n$($e)7$e[1;$([Console]::WindowHeight - 1)r$($e)8$e[1A")
  } catch { $script:BarreOk = $false; $env:CZ_BARRE = '' }
}
function Barre([double]$pct, $texte) {
  if (-not $script:BarreOk) { return }
  try {
    $l = [Console]::WindowWidth; $h = [Console]::WindowHeight
    $tete = 'Progression : [' + ([string][math]::Floor($pct)).PadLeft(3) + '%]'
    $place = $l - $tete.Length - 1; $fin = ''
    if ($texte -and ($place - $texte.Length - 4) -ge 12) { $fin = " $texte" }
    $n = [math]::Max(4, $place - $fin.Length - 3); $plein = [int][math]::Round($n * $pct / 100)
    [Console]::Write("$($e)7$e[1;$($h - 1)r$e[$h;1H$e[2K$e[42;30m$tete$e[0m [$('#' * $plein)$('.' * ($n - $plein))]$fin$($e)8")
  } catch { }
}
function Fermer-Barre {
  if (-not $script:BarreOk) { return }
  $script:BarreOk = $false; $env:CZ_BARRE = ''
  try { [Console]::Write("$($e)7$e[r$e[$([Console]::WindowHeight);1H$e[2K$($e)8") } catch { }
}
# Quelle place prend chaque étape dans la barre : selon ce qui a été choisi.
function Partager-Barre([string[]]$etapes) {
  $poids = @{ '1' = 1; '2' = 1; '3' = 3; '4' = 3; '5' = 2; '6' = 60; '7' = 15; '7a' = 2; '7b' = 40; '8' = 12 }
  $total = 0; foreach ($x in $etapes) { $total += $poids[$x] }
  $ici = 0.0; foreach ($x in $etapes) { $script:BarreParts[$x] = @($ici, ($ici + 100.0 * $poids[$x] / $total)); $ici += 100.0 * $poids[$x] / $total }
}
function Etape($n, $texte) {
  $env:CZ_ETAPE = "$n/8"
  if ($script:BarreParts.ContainsKey("$n")) {
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $env:CZ_BARRE_DE = $script:BarreParts["$n"][0].ToString($inv); $env:CZ_BARRE_A = $script:BarreParts["$n"][1].ToString($inv)
    # l'étape 6 enchaîne plusieurs travaux (modèles, matériaux, textures...)
    if ("$n" -eq '6') { $env:CZ_BARRE_TRAVAUX = '7' } else { $env:CZ_BARRE_TRAVAUX = '1' }
    Barre $script:BarreParts["$n"][0] "etape $n/8"
  }
  Write-Host ''
  Write-Host "=== Etape $n sur 8 : $texte ===" -ForegroundColor Yellow
  Write-Host "  ⏳ En cours... ne ferme pas la fenetre" -ForegroundColor DarkYellow
  Titre "⏳ Etape $n/8 - $texte"
}
function Ok($texte) { Write-Host "  OK  $texte" -ForegroundColor Green }
function Stop-Erreur($texte) {
  Fermer-Barre
  Write-Host ''
  Write-Host '  ╔══════════════════════════════════════════════════════╗' -ForegroundColor Red
  Write-Host '  ║   ❌  ERREUR : la fabrication s est arretee          ║' -ForegroundColor Red
  Write-Host '  ╚══════════════════════════════════════════════════════╝' -ForegroundColor Red
  Write-Host "  Probleme : $texte" -ForegroundColor Red
  Write-Host "  Le detail est dans $Racine\journal.txt" -ForegroundColor Red
  Write-Host '  Relance LANCER.bat : ce qui est deja fait est garde.' -ForegroundColor Red
  Titre '❌ ERREUR - CS2 Skins 3D'
  try { [console]::Beep(330, 400) } catch { }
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
# Le menu : quoi fabriquer (ce qui est déjà fait n'est jamais refait, et reste sur le site).
$argsBuild = @()
$argsMaps = @()
$nomChoix = ''
if ($Test) { Write-Host "  Mode TEST : $NomArme seulement" -ForegroundColor Cyan }
else {
  if (-not $Choix) {
    Write-Host ''
    Write-Host '  Que veux-tu fabriquer ? (ce qui est deja fait n est pas refait)' -ForegroundColor Cyan
    Write-Host '    1  TOUT d un coup (armes, couteaux, gants, agents, stickers, patchs, porte-cles, charms 3D, pins, poulets, maps 3D, animations)'
    Write-Host '    2  Toutes les armes'
    Write-Host '    3  Les couteaux'
    Write-Host '    4  Les gants'
    Write-Host '    5  Les agents'
    Write-Host '    6  Stickers, patchs et porte-cles (leurs images)'
    Write-Host '    7  Une seule arme (tu tapes son nom, ex. USP)'
    Write-Host '    8  Les charms en 3D (porte-cles a accrocher sur les armes)'
    Write-Host '    9  Les maps en 3D (Mirage, Inferno, Dust 2... allegees pour le site)'
    Write-Host '   10  Les animations en main (toutes les armes et les couteaux, avec les gants : sortie, inspect, tir ou coups, recharge, et leurs SONS)'
    Write-Host '   11  Pins, patchs et poulets de compagnie en 3D'
    do { $Choix = (Read-Host '  Ton choix (1 a 11)').Trim() } while ($Choix -notmatch '^([1-9]|10|11)$')
  }
  switch ($Choix) {
    '1' { $nomChoix = 'TOUT' }
    '2' { $argsBuild = @('--categories', 'armes'); $nomChoix = 'toutes les armes' }
    '3' { $argsBuild = @('--categories', 'couteaux'); $nomChoix = 'les couteaux' }
    '4' { $argsBuild = @('--categories', 'gants'); $nomChoix = 'les gants' }
    '5' { $argsBuild = @('--categories', 'agents'); $nomChoix = 'les agents' }
    '6' { $argsBuild = @('--categories', 'bibliotheque'); $nomChoix = 'stickers, patchs et porte-cles' }
    '8' { $argsBuild = @('--categories', 'charms'); $nomChoix = 'les charms en 3D' }
    '10' { $argsBuild = @('--categories', 'animations'); $nomChoix = 'les animations en main' }
    '11' { $argsBuild = @('--categories', 'bibliotheque,extras'); $nomChoix = 'pins, patchs et poulets de compagnie en 3D' }
    '9' {
      $m = (Read-Host '  Toutes les maps : appuie sur Entree. Une seule : tape son nom (ex. mirage)').Trim()
      if ($m) { $argsMaps = @('--map', $m); $nomChoix = "la map : $m" } else { $nomChoix = 'toutes les maps en 3D' }
    }
    '7' {
      do { $a = (Read-Host '  Nom de l arme (ex. USP, AK-47, M4A4, AWP)').Trim() } while (-not $a)
      $argsBuild = @('--arme', $a); $nomChoix = "l arme : $a"
    }
  }
  Write-Host "  Fabrication : $nomChoix" -ForegroundColor Cyan
}
$lesEtapes = @('1', '2', '3', '4', '5')
if ($Test -or $Choix -ne '9') { $lesEtapes += @('6', '7') }
if (-not $Test -and ($Choix -eq '1' -or $Choix -eq '10')) { $lesEtapes += '7a' }
if (-not $Test -and ($Choix -eq '1' -or $Choix -eq '9')) { $lesEtapes += '7b' }
Partager-Barre ($lesEtapes + '8')
Ouvrir-Barre

# ---------------------------------------------------------------------------------------------------------------
Etape 1 'Verifications'
if (-not [Environment]::Is64BitOperatingSystem) { Stop-Erreur 'il faut un Windows 64 bits' }
$libre = [math]::Round((Get-PSDrive C).Free / 1GB)
$besoin = 30; if ($Test) { $besoin = 8 } elseif ($Choix -eq '9') { $besoin = 15 }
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

$avecMaps = (-not $Test) -and ($Choix -eq '1' -or $Choix -eq '9')
# Les fonds de map de la vue en main : avec TOUT et avec les animations, à partir des captures du dossier references.
$avecFonds = (-not $Test) -and ($Choix -eq '1' -or $Choix -eq '10')
$seulementMaps = (-not $Test) -and $Choix -eq '9'
if (-not $seulementMaps) {
Etape 6 'Fabrication des skins en 3D (le plus long : laisse tourner, le pourcentage s affiche)'
$debut = Get-Date
$env:CZ_DEBUT = [string][DateTimeOffset]::Now.ToUnixTimeMilliseconds()
if (-not $Test) {
  # La liste des couteaux, gants et agents (fichiers publics ByMykel/CSGO-API, téléchargés une seule fois).
  try { & $node 'pipeline\fetch-catalog.mjs' } catch { }
  if ($LASTEXITCODE -ne 0) { Stop-Erreur 'la liste des couteaux, gants et agents n a pas pu etre telechargee (verifie internet et relance)' }
}
Write-Host '  Ce qui est deja fabrique est garde : seul ce qui manque est fait.' -ForegroundColor Cyan
if ($Test) { Lancer $node @('pipeline\build.mjs', '--guns-only', '--only', $Arme) }
else { Lancer $node (@('pipeline\build.mjs') + $argsBuild) }
Ok "skins fabriques en $([math]::Round(((Get-Date) - $debut).TotalMinutes, 1)) min"

Etape 7 'Compression des textures en WebP'
Lancer $node @('pipeline\compress.mjs')
Ok 'textures compressees'
} else { $env:CZ_DEBUT = [string][DateTimeOffset]::Now.ToUnixTimeMilliseconds() }

if ($avecFonds) {
  $refs = Join-Path $Racine 'references'
  New-Item -ItemType Directory -Force -Path $refs | Out-Null
  $captures = @(Get-ChildItem -Path $refs -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -match '^\.jpe?g$' })
  if ($captures.Count) {
    Etape '7a' "Fonds de map de la vue en main ($($captures.Count) capture(s) dans references)"
    Lancer $node @('pipeline\build-maps.mjs')
    Ok 'fonds de map faits (une map qui rate est notee dans fonds-ratees.json, les autres sont gardees)'
  } else {
    Write-Host "  Fonds de map : aucune capture dans $refs (mets-y par exemple ancient.jpg, voir le README)" -ForegroundColor DarkYellow
  }
}

# Les outils d'allègement 3D (glTF Transform et meshoptimizer, depuis npm), installés une seule fois dans pipeline\node_modules.
# Servent aux maps 3D ET à l'allègement des modèles envoyés au site (étape 8). Renvoie $true s'ils sont là.
function Installer-Outils3D {
  $pip = Join-Path $Projet 'pipeline'
  $marque = Join-Path $pip 'node_modules\.cz-installe'
  $lock = Join-Path $pip 'package-lock.json'
  if (-not (Test-Path $marque) -or ((Get-Item $lock).LastWriteTime -gt (Get-Item $marque).LastWriteTime)) {
    Write-Host '  Installation des outils 3D (une seule fois)...' -ForegroundColor DarkYellow
    Push-Location $pip
    & $node (Join-Path $Outils 'node\node_modules\npm\bin\npm-cli.js') ci --no-audit --no-fund --loglevel=error | Out-Host
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) { return $false }
    Set-Content -Path $marque -Value (Get-Date -Format o)
  }
  return $true
}

if ($avecMaps) {
  Etape '7b' 'Maps en 3D (chaque map est exportee puis allegee : quelques minutes par map)'
  if (-not (Installer-Outils3D)) { Stop-Erreur 'les outils 3D n ont pas pu etre installes (verifie internet et relance)' }
  $debutMaps = Get-Date
  Lancer $node (@('--max-old-space-size=8192', 'pipeline\build-maps-3d.mjs') + $argsMaps)
  Ok "maps faites en $([math]::Round(((Get-Date) - $debutMaps).TotalMinutes, 1)) min"
}

Etape 8 'Preparation de ce qu il faut envoyer'
if (-not $Test) {
  # Les modèles 3D sont allégés sans perte pour le site : il faut les outils 3D (s'ils manquent, on envoie tel quel).
  if (-not (Installer-Outils3D)) { Write-Host '  Outils 3D pas installes (internet ?) : les modeles seront envoyes sans allegement.' -ForegroundColor DarkYellow }
}
$nomZip = 'rapport.zip'; if ($Test) { $nomZip = "test-$($NomArme.ToLower() -replace '[^a-z0-9]', '').zip" }
$dossier = Join-Path $Envoi 'dossier-rapport'
$pourSite = Join-Path $Envoi 'pour-le-site'
$paquet = @('outils-cz\paquet.mjs', '--sortie', $dossier)
if ($Test) { $paquet += '--test'; if ($Complet) { $paquet += '--complet' } } else { $paquet += @('--site', $pourSite, '--nouveautes', (Join-Path $Envoi 'nouveautes-seulement')) }
Lancer $node $paquet
New-Item -ItemType Directory -Force -Path (Join-Path $dossier 'rapport') | Out-Null
Copy-Item (Join-Path $Racine 'journal.txt') (Join-Path $dossier 'rapport\journal.txt') -ErrorAction SilentlyContinue
$zipFinal = Join-Path $Envoi $nomZip
if (Test-Path $zipFinal) { Remove-Item $zipFinal -Force }
Write-Host '  ⏳ Mise en zip du rapport...' -ForegroundColor DarkYellow
Compress-Archive -Path (Join-Path $dossier '*') -DestinationPath $zipFinal -CompressionLevel Optimal
Remove-Item $dossier -Recurse -Force
$taille = [math]::Round((Get-Item $zipFinal).Length / 1MB, 1)
Ok "$nomZip ($taille Mo)"
Barre 100 'termine'
Start-Sleep -Milliseconds 700
Fermer-Barre

Write-Host ''
Write-Host '  ╔══════════════════════════════════════════════════════╗' -ForegroundColor Green
Write-Host '  ║   ✅  C EST FINI ! Tu peux fermer cette fenetre.      ║' -ForegroundColor Green
Write-Host '  ╚══════════════════════════════════════════════════════╝' -ForegroundColor Green
Titre '✅ TERMINE - CS2 Skins 3D'
try { [console]::Beep(660, 150); [console]::Beep(880, 250) } catch { }
Write-Host "  1) Rapport de controle : $zipFinal" -ForegroundColor Green
if (-not $Test) {
  $go = [math]::Round(((Get-ChildItem -Path $pourSite -Recurse -File | Measure-Object -Property Length -Sum).Sum) / 1GB, 2)
  Write-Host "  2) Tous les fichiers 3D : $pourSite\modeles-3d ($go Go)" -ForegroundColor Green
  if (Test-Path (Join-Path $pourSite 'modeles-3d\maps')) { Write-Host "     (les maps 3D sont dans $pourSite\modeles-3d\maps)" -ForegroundColor Green }
  $nouv = Join-Path $Envoi 'nouveautes-seulement'
  if (Test-Path $nouv) {
    $gn = [math]::Round(((Get-ChildItem -Path $nouv -Recurse -File | Measure-Object -Property Length -Sum).Sum) / 1GB, 2)
    Write-Host "  3) Seulement les NOUVEAUX fichiers : $nouv\modeles-3d ($gn Go) - a coller par-dessus ton dossier modeles-3d" -ForegroundColor Green
  }
}
Stop-Transcript | Out-Null
Start-Process explorer.exe "/select,`"$zipFinal`""
Read-Host 'Appuie sur Entree pour fermer'

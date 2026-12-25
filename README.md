# CS2 Skins 3D

Fabrique **les skins de Counter-Strike 2 en 3D**, à partir de **ton propre jeu installé** : les 35 armes (environ 1 500 skins), **les couteaux, les gants et les agents**, avec **toutes les usures**, **tous les motifs (seeds)**, les emplacements de **stickers** et de **porte-clés**, l'image officielle de chaque skin, et la bibliothèque des **stickers, patchs et porte-clés** (leurs images). Les fichiers obtenus sont à toi : tu peux les afficher sur ton site avec la visionneuse 3D incluse, sans dépendre d'un autre site.

*English below.*

## Ce qu'il faut
- Windows 10 ou 11 (64 bits), CS2 installé par Steam.
- 60 Go libres sur C: pour tout (30 Go pour les armes seules).
- Une connexion internet la première fois (le logiciel télécharge ses outils officiels : Node.js, .NET, ValveResourceFormat, cwebp).

Aucun compte, aucun mot de passe, aucune clé. Le jeu est seulement **lu**, jamais modifié.

## Utilisation
1. Télécharge le projet (**Code → Download ZIP**) et extrais-le dans `C:\CounterZone-3D\logiciel`.
2. Ferme CS2.
3. Double-clique sur `LANCER.bat` : un **menu** te demande quoi fabriquer :
   1. **tout d'un coup** (armes, couteaux, gants, agents, stickers, patchs, porte-clés, charms en 3D, maps en 3D) ;
   2. toutes les armes ; 3. les couteaux ; 4. les gants ; 5. les agents ; 6. stickers, patchs et porte-clés ;
   7. **une seule arme** : tu tapes son nom (ex. `USP`, `AK-47`, `M4` fait la M4A4 et la M4A1-S) ;
   8. **les charms en 3D** (les porte-clés à accrocher sur les armes, avec leur motif) ;
   9. **les maps en 3D** (Mirage, Inferno, Dust 2…) : toutes, ou une seule si tu tapes son nom (ex. `mirage`). Chaque map est
      allégée pour un site web : sans le ciel, les murs invisibles, la végétation et les petits objets, formes simplifiées,
      seulement la couleur des textures (WebP 512 px), le tout compressé (meshopt). Résultat dans
      `a-envoyer\pour-le-site\modeles-3d\maps\` (un fichier `.glb` par map et la liste `maps-3d.json`).
   10. **les animations en main** : le couteau dans la main avec les gants, comme en jeu. Le logiciel fabrique (ou complète)
      les couteaux, les gants et les bras des agents, puis leurs animations : **sortie** du couteau (touche 3), **inspect**
      (F, et de temps en temps un **inspect rare**), **coups** (clic gauche / clic droit) et l'**inspect des gants** (G).
      Et **toutes les armes** déjà fabriquées, M4A1-S et USP-S comprises : sortie, inspect, **tir** et **recharge**. Leurs skins ne
      sont pas refaits. Leurs **sons** aussi (tir, chargeur, culasse, couteau), avec l'instant où chaque animation les joue.
      Et les **fonds de map** si tu as mis des captures dans `C:\CounterZone-3D\references` (voir plus bas).
      **TOUT** (choix 1) fait aussi tout ça.
4. Pendant le travail, le **pourcentage** et le temps restant s'affichent (ex. `[ 42 %] textures : 630/1500 (encore ~12 min)`).
5. À la fin, la fenêtre affiche un **contrôle automatique** et ouvre le dossier des résultats.

**Rien n'est fait deux fois.** Ce qui est déjà fabriqué est gardé : si tu as déjà les AK-47, refaire « tout » ne fabrique que ce qui manque. Faire seulement les gants n'efface pas les armes déjà faites. Si le PC s'éteint en plein travail, relance : ça reprend là où ça s'était arrêté.

Tout est rangé dans `C:\CounterZone-3D` :
- `outils\` : les outils téléchargés (une seule fois) ;
- `resultat\` : ce qui a été fabriqué. Relancer ne refait **que ce qui a changé**, par exemple après une nouvelle caisse ;
- `a-envoyer\pour-le-site\modeles-3d\` : tous les fichiers 3D, prêts pour un site web ;
- `a-envoyer\nouveautes-seulement\modeles-3d\` : seulement ce qui a été fabriqué ou changé pendant ce lancement, à coller par-dessus le dossier `modeles-3d` que tu as déjà (pas besoin de tout recopier) ;
- `a-envoyer\rapport.zip` : le rapport de contrôle ;
- `journal.txt` : tout ce qui s'est passé, utile en cas de souci.

Pour tout supprimer : efface `C:\CounterZone-3D`.

### Les fonds de map de la vue en main (Ancient, Mirage…)
Le fond derrière le couteau en main est **une capture d'écran du jeu**, prise par toi :
1. Lance une partie privée sur la map (ex. Ancient), mets-toi où tu veux.
2. Dans la console : `sv_cheats 1`, puis `cl_drawhud 0` et `r_drawviewmodel 0` (plus de HUD ni de mains).
3. Prends la capture avec **F12** (Steam), en 1920×1080 ou plus.
4. Copie-la dans `C:\CounterZone-3D\references`, **nommée comme la map** : `ancient.jpg`, `mirage.jpg`, `ancient_night.jpg`…
   (en JPEG ; « Paramètres Steam → En jeu → Capture » permet de choisir le format).
5. Relance avec le choix 10 (ou TOUT).

Seules les maps qui ont une **scène d'inspection** dans le jeu sont possibles (Mirage, Dust 2, Inferno, Ancient, Ancient de nuit,
Anubis, Nuke, Overpass, Vertigo, Cache, Train, Italy, Office, Baggage, Warehouse) : la lumière du couteau vient de cette scène.
Une capture qui ne marche pas est notée dans `fonds-ratees.json` ; les autres sont gardées.

**À m'envoyer après le choix 10** : le `rapport.zip`. Il contient `firstperson/animations-diagnostic.json`, la liste des
animations trouvées dans ton jeu : s'il en manque une (sortie, tir, recharge, inspect rare, inspect des gants), je règle le choix avec.

### Si Windows bloque le logiciel
Le logiciel compile son outil de lecture sur ton PC, et cet outil n'est pas signé. Le **Contrôle intelligent des applications** de Windows 11 (actif surtout sur les PC installés récemment) peut donc le bloquer, avec le message « Une stratégie de contrôle d'application a bloqué ce fichier ». Ça ne casse rien : le logiciel s'arrête simplement avec ce message.

Pour savoir si tu es concerné : **Sécurité Windows → Contrôle des applications et du navigateur → Contrôle intelligent des applications**. S'il est sur « Désactivé », tout va bien.

C'est une protection de Windows : le logiciel ne cherche pas à la contourner. À toi de décider si tu la gardes.

### Afficher les skins
La visionneuse 3D (dossier `viewer/`, three.js et WebGL2) affiche chaque skin avec le vrai shader du jeu : usure, motif, stickers, porte-clés et captures. Voir `docs/`.

## Droits
- Le **code** est sous licence MIT (voir `LICENSE`). Il est basé sur [cs2-combo-viewer](https://github.com/shb327/cs2-combo-viewer), dont la visionneuse vient de ChainSkins (MIT).
- Les **fichiers fabriqués** (modèles, textures, images) viennent du jeu et **appartiennent à Valve**. Usage personnel : ne les redistribue pas.
- Projet non affilié à Valve.

---

## English

Builds **every CS2 gun skin in 3D from your own installed game**: 35 weapons, about 1,500 finishes, every wear and pattern seed, sticker and keychain slots, and the official icon of each skin. A three.js viewer that runs the game's own paint shader in WebGL2 is included.

**Requirements:** Windows 10/11 64-bit, CS2 installed via Steam, 30 GB free on C:.

**How to use:**
1. Extract the project to `C:\CounterZone-3D\logiciel`.
2. Close CS2.
3. Run `LANCER.bat`: a menu lets you build everything at once (guns, knives, gloves, agents, stickers, patches, charm icons and 3D charms), one family, or a single gun by name (e.g. `USP`). Progress is shown as a percentage. Nothing already built is built again, and an interrupted run resumes where it stopped; `a-envoyer\nouveautes-seulement` holds only the files new in this run.

Results go to `C:\CounterZone-3D\a-envoyer`. Re-running only rebuilds what changed.

The game is only read, never modified. The compiled extraction tool is unsigned, so Windows 11 Smart App Control may block it (it stops with a clear message; the tool does not try to get around it).

Code is MIT (based on cs2-combo-viewer and ChainSkins, both MIT). The generated assets belong to Valve: personal use only, do not redistribute. Not affiliated with Valve.

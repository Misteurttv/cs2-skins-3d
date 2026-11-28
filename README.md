# CS2 Skins 3D

Fabrique **tous les skins des armes de Counter-Strike 2 en 3D**, à partir de **ton propre jeu installé** : 35 armes, environ 1 500 skins, avec **toutes les usures**, **tous les motifs (seeds)**, les emplacements de **stickers** et de **porte-clés**, et l'image officielle de chaque skin. Les fichiers obtenus sont à toi : tu peux les afficher sur ton site avec la visionneuse 3D incluse, sans dépendre d'un autre site.

*English below.*

## Ce qu'il faut
- Windows 10 ou 11 (64 bits), CS2 installé par Steam.
- 30 Go libres sur C: (8 Go pour un test).
- Une connexion internet la première fois (le logiciel télécharge ses outils officiels : Node.js, .NET, ValveResourceFormat, cwebp).

Aucun compte, aucun mot de passe, aucune clé. Le jeu est seulement **lu**, jamais modifié.

## Utilisation
1. Télécharge le projet (**Code → Download ZIP**) et extrais-le dans `C:\CounterZone-3D\logiciel`.
2. Ferme CS2.
3. Double-clique sur un des fichiers :
   - `LANCER-TEST-AK47.bat` : test rapide sur l'AK-47 ;
   - `LANCER-TEST-M4A4.bat` : test complet de la M4A4 ;
   - `LANCER-TOUTES-LES-ARMES.bat` : toutes les armes (plusieurs heures).
4. À la fin, la fenêtre affiche un **contrôle automatique** (une ligne par arme) et ouvre le dossier des résultats.

Tout est rangé dans `C:\CounterZone-3D` :
- `outils\` : les outils téléchargés (une seule fois) ;
- `resultat\` : ce qui a été fabriqué. Relancer ne refait **que ce qui a changé**, par exemple après une nouvelle caisse ;
- `a-envoyer\pour-le-site\modeles-3d\` : tous les fichiers 3D, prêts pour un site web ;
- `a-envoyer\rapport.zip` : le rapport de contrôle ;
- `journal.txt` : tout ce qui s'est passé, utile en cas de souci.

Pour tout supprimer : efface `C:\CounterZone-3D`.

### Si Windows bloque le logiciel
Le logiciel compile son outil de lecture sur ton PC, et cet outil n'est pas signé. Le **Contrôle intelligent des applications** de Windows 11 peut donc le bloquer (message « Une stratégie de contrôle d'application a bloqué ce fichier »). C'est une protection de Windows : à toi de décider si tu la gardes ou non.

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
3. Run `LANCER-TEST-AK47.bat` (quick test) or `LANCER-TOUTES-LES-ARMES.bat` (everything, several hours).

Results go to `C:\CounterZone-3D\a-envoyer`. Re-running only rebuilds what changed.

The game is only read, never modified. The compiled extraction tool is unsigned, so Windows 11 Smart App Control may block it.

Code is MIT (based on cs2-combo-viewer and ChainSkins, both MIT). The generated assets belong to Valve: personal use only, do not redistribute. Not affiliated with Valve.

---

**Mots-clés / Keywords :** CS2, Counter-Strike 2, CS:GO, skins, 3D, skin viewer, 3D skin viewer, weapon skins, paint kits, finishes, float, wear, pattern seed, stickers, keychains, charms, inspect, GLB, glTF, three.js, WebGL2, Source 2, VPK, ValveResourceFormat, Source 2 Viewer, extractor, exporter, AK-47, M4A4, M4A1-S, AWP, Glock-18, USP-S, Desert Eagle, self-hosted, open source, modèles 3D, armes, extraction, visionneuse 3D.

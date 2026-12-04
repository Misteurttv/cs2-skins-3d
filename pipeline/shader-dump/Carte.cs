// Counter Zone : la commande « map ». Exporte le monde d'une map de CS2 (maps/<map>/world.vwrld_c) en glTF :
// <out>/<map>.gltf + <map>.bin + les textures en PNG à côté. Le pipeline (build-maps-3d.mjs) l'allège ensuite pour le site.
// Seulement les formes et la couleur de base des matériaux : pas d'animations, pas de physique.

using SteamDatabase.ValvePak;
using ValveResourceFormat;
using ValveResourceFormat.IO;

static class Carte
{
    public static void Exporter(string vpkPath, string outDir)
    {
        var nom = Path.GetFileNameWithoutExtension(vpkPath);
        using var package = new Package();
        package.Read(vpkPath);
        // Avec le chemin du paquet : la bibliothèque lit gameinfo.gi (game/csgo) et ouvre aussi pak01.
        using var loader = new GameFileLoader(package, vpkPath);
        var chemin = $"maps/{nom}/world.vwrld";
        using var monde = loader.LoadFileCompiled(chemin) ?? throw new FileNotFoundException("pas de monde dans " + Path.GetFileName(vpkPath) + " (" + chemin + "_c)");
        Directory.CreateDirectory(outDir);
        var exporter = new GltfModelExporter(loader)
        {
            ProgressReporter = new Progress<string>(_ => { }),
            ExportMaterials = true,
            ExportAnimations = false,
            AdaptTextures = true,   // textures déjà converties pour le glTF (couleur de base séparée)
            SatelliteImages = true, // textures en fichiers à côté : moins de mémoire qu'un seul gros .glb
            ExportExtras = true,    // noms des objets et des matériaux : le pipeline s'en sert pour trier
        };
        exporter.Export(monde, Path.Combine(outDir, nom + ".gltf"), CancellationToken.None);
        Console.WriteLine(nom + " : exportée");
    }
}

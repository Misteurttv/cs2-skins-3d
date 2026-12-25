// Counter Zone : les sons des armes en main.
//   sound        vsnd → le son tel qu'il est dans le jeu (.wav ou .mp3 ; le rapport donne le fichier écrit)
//   clipevents   vnmclip → JSON : tout ce que l'animation contient sauf ses mouvements (dont ses sons et leur instant)
//   soundevents  vsndevts → JSON : ce que joue chaque nom de son (ex. Weapon_AK47.Clipout → les fichiers vsnd)

using System.Text.Json.Nodes;
using ValveResourceFormat;
using ValveResourceFormat.ResourceTypes;

static partial class Extract
{
    /// <summary>Écrit le son. Certains fichiers ne contiennent qu'un aiguillage (pas de son à eux) : erreur, avec leur sorte.</summary>
    static string SoundFile(Resource resource, string outPath, JsonObject entry)
    {
        var s = resource.Blocks.OfType<Sound>().LastOrDefault(b => b.StreamingDataSize > 0);
        if (s == null)
        {
            // Un aiguillage vers d'autres sons (au hasard, en couches…) : leurs noms, pour aller les chercher.
            var refs = new SortedSet<string>(StringComparer.Ordinal);
            foreach (var b in resource.Blocks.OfType<BinaryKV3>()) try { Citations(Kv(b.Data), refs); } catch (Exception) { /* bloc sans intérêt ici */ }
            if (refs.Count > 0) entry["refs"] = new JsonArray(refs.Select(x => (JsonNode)x).ToArray());
            throw new InvalidDataException("pas de son dans ce fichier : " + (resource.DataBlock?.GetType().Name ?? "vide"));
        }
        var file = Path.ChangeExtension(outPath, s.SoundType switch { Sound.AudioFileType.MP3 => ".mp3", Sound.AudioFileType.AAC => ".aac", _ => ".wav" });
        File.WriteAllBytes(file, s.GetSound());
        return file;
    }

    static void Citations(JsonNode? n, SortedSet<string> refs)
    {
        if (n is JsonObject o) foreach (var p in o) Citations(p.Value, refs);
        else if (n is JsonArray a) foreach (var x in a) Citations(x, refs);
        else if (n is JsonValue v && v.TryGetValue<string>(out var t) && t.EndsWith(".vsnd", StringComparison.OrdinalIgnoreCase)) refs.Add(t.Replace('\\', '/').ToLowerInvariant());
    }

    /// <summary>Un fichier vdata (scripts/weapons.vdata : les armes du jeu, leurs sons et leurs chargeurs).</summary>
    static JsonNode VData(Resource resource)
    {
        // Le bloc des données seulement : les autres (RED2…) parlent de la fabrication du fichier.
        if (resource.DataBlock is BinaryKV3 b && Kv(b.Data) is JsonObject { Count: > 0 } o && !o.ContainsKey("flc_file_list")) return o;
        throw new InvalidDataException("vdata illisible : " + (resource.DataBlock?.GetType().Name ?? "vide"));
    }

    /// <summary>Les mouvements (des Mo de nombres) sont retirés : il reste la durée, les événements, les réglages.</summary>
    static JsonNode ClipEvents(Resource resource)
    {
        var o = Kv(((BinaryKV3)resource.DataBlock!).Data) ?? new JsonObject();
        Alleger(o);
        return o;
    }

    static void Alleger(JsonNode? n)
    {
        if (n is JsonObject o)
        {
            foreach (var k in o.Select(p => p.Key).Where(k => k.Contains("ompress", StringComparison.Ordinal) || k is "m_rootMotion" or "m_syncTrack").ToList()) o.Remove(k);
            foreach (var p in o) Alleger(p.Value);
        }
        else if (n is JsonArray a) foreach (var x in a) Alleger(x);
    }

    static JsonNode SoundEvents(Resource resource) => resource.DataBlock is BinaryKV3 kv
        ? Kv(kv.Data) ?? new JsonObject()
        : new JsonObject { ["texte"] = resource.DataBlock?.ToString() };
}

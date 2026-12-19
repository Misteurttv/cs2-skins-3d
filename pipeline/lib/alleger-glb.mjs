// Counter Zone : allège un modèle 3D (.glb) SANS rien changer à ce qu'il contient.
//
// On garde exactement les mêmes nombres (positions, normales, os…) : la compression meshopt « sans perte » range
// seulement les données autrement, pour qu'elles prennent beaucoup moins de place une fois envoyées (le site les
// envoie en plus compressées en gzip). La visionneuse sait déjà les lire (elle a le décodeur meshopt).
// Pas de « quantification » (qui arrondit les nombres) et pas de réordonnancement des sommets : certaines parties de
// la visionneuse lisent les positions telles quelles (vue en main, yeux des agents), donc on n'y touche pas.
//
// Utilisé par outils-cz/paquet.mjs au moment de préparer le dossier pour le site : les fichiers du jeu extraits
// (dans C:\cs2-data) ne sont jamais modifiés.

import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

let io = null
async function lecteur() {
  if (io) return io
  await MeshoptDecoder.ready
  await MeshoptEncoder.ready
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
  return io
}

/** Le .glb allégé (un Buffer), ou null s'il ne gagne rien (ou s'il est déjà compressé) : on garde alors l'original. */
export async function allegerGlb(octets) {
  const io = await lecteur()
  const doc = await io.readBinary(new Uint8Array(octets))
  const root = doc.getRoot()
  if (root.listExtensionsUsed().some((x) => x.extensionName === 'EXT_meshopt_compression')) return null
  if (!root.listMeshes().length) return null
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const sortie = Buffer.from(await io.writeBinary(doc))
  return sortie.length < octets.length * 0.95 ? sortie : null
}

/** Version du réglage : si on change la façon d'alléger, les fichiers déjà allégés sont refaits. */
export const VERSION_ALLEGEMENT = 'meshopt-sans-perte-1'

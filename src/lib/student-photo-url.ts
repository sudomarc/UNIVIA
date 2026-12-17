/**
 * Résout une référence de photo d'élève stockée.
 *
 * Gère deux types de références :
 * 1. Chemins racine-relatifs vers des assets publics versionnés (ex: /students/verifycheck-student-boy.png)
 * 2. Références Supabase Storage — anciennement bucket public 'students',
 *    maintenant bucket privé 'student-photos' par établissement.
 *
 * Pour le bucket privé, l'URL doit être signée côté serveur via l'API Supabase
 * (createSignedUrl). Cette fonction retourne le chemin d'objet pour usage
 * serveur, ou l'URL publique pour les assets racine/https.
 *
 * NOTE: En production, l'URL signée doit être générée via l'API admin :
 *   const { data } = await supabaseAdmin.storage
 *     .from('student-photos')
 *     .createSignedUrl(path, 60 * 60); // 1h
 *   return data.signedUrl;
 */

export function studentPhotoSrc(
  photoUrl: string | null | undefined,
  supabaseUrl: string | null | undefined
): string | null {
  if (!photoUrl) return null;

  // Chemins racine-relatifs (assets publics versionnés) : inchangés
  if (photoUrl.startsWith("/")) return photoUrl;

  // URLs absolues (CDN, etc.) : inchangées
  if (/^https?:\/\//i.test(photoUrl)) return photoUrl;

  // Références Supabase Storage legacy (ancien bucket public 'students') :
  // fail-closed. L'inventaire Production (#162) a montré 0 objet dans ce
  // bucket et aucune référence `students/...` en base ; générer une URL
  // publique ne servirait qu'à réexposer un futur dépôt. La résolution
  // serveur ne sert plus que le bucket privé via URL signée.
  if (photoUrl.startsWith("students/")) {
    return null;
  }

  // Nouveau format : bucket privé 'student-photos'
  // Format : 'student-photos/<school_id>/filename.png'
  // L'URL signée doit être générée côté serveur via createSignedUrl
  // Cette fonction retourne le chemin d'objet pour usage serveur
  if (photoUrl.startsWith("student-photos/")) {
    // En mode serveur, générer l'URL signée via l'admin client
    // Ici on retourne le chemin pour que l'appelant génère l'URL signée
    return photoUrl;
  }

  // Chemin d'objet brut sans préfixe bucket connu : fail-closed, jamais
  // d'URL publique construite par devinette.
  void supabaseUrl;
  return null;
}

/**
 * Génère une URL signée pour une photo élève (bucket privé).
 * À utiliser côté serveur UNIQUEMENT (nécessite service_role ou admin authentifié
 * avec droits sur le bucket 'student-photos').
 */
export async function createStudentPhotoSignedUrl(
  supabaseAdmin: ReturnType<typeof import("@/lib/supabase-admin").createSupabaseAdmin>,
  photoPath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  if (!photoPath || !photoPath.startsWith("student-photos/")) {
    return null;
  }

  // createSignedUrl attend le chemin d'objet DANS le bucket, sans le
  // préfixe `student-photos/` déjà porté par la référence stockée.
  const objectPath = photoPath.slice("student-photos/".length);
  if (!objectPath) return null;
  const { data, error } = await supabaseAdmin.storage
    .from("student-photos")
    .createSignedUrl(objectPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

/**
 * Résout une référence de photo élève côté serveur pour un établissement donné.
 * Génère des URLs signées pour le bucket privé, retourne les URLs publiques/racines.
 *
 * @param photoUrl - La référence photo depuis la base de données
 * @param supabaseAdmin - Client Supabase admin (service_role)
 * @param schoolId - ID de l'établissement (pour validation du bucket privé)
 * @param supabaseUrl - URL Supabase (pour compatibilité bucket public legacy)
 * @returns URL résolue ou null
 */
export async function resolveStudentPhotoUrlServer(
  photoUrl: string | null | undefined,
  supabaseAdmin: ReturnType<typeof import("@/lib/supabase-admin").createSupabaseAdmin>,
  schoolId: string,
  supabaseUrl: string
): Promise<string | null> {
  if (!photoUrl) return null;

  // Chemins racine-relatifs (assets publics versionnés) : inchangés
  if (photoUrl.startsWith("/")) return photoUrl;

  // URLs absolues (CDN, etc.) : inchangées
  if (/^https?:\/\//i.test(photoUrl)) return photoUrl;

  // Nouveau format : bucket privé 'student-photos'
  // Format : 'student-photos/<school_id>/filename.png'
  // Générer une URL signée côté serveur
  if (photoUrl.startsWith("student-photos/")) {
    const pathParts = photoUrl.split("/");
    if (pathParts.length !== 3) {
      return null; // Format invalide
    }
    const pathSchoolId = pathParts[1];
    // Sécurité : vérifier que le chemin appartient à l'établissement
    if (pathSchoolId !== schoolId) {
      return null; // Tentative d'accès inter-établissement
    }
    return createStudentPhotoSignedUrl(supabaseAdmin, photoUrl);
  }

  // Références legacy (ancien bucket public 'students') et chemins bruts
  // sans préfixe connu : fail-closed (#162). Aucune URL publique n'est
  // générée ; seuls les assets racine-relatifs versionnés, les URLs
  // absolues déjà stockées et le bucket privé signé sont servis.
  void supabaseUrl;
  return null;
}

/**
 * Construction du chemin d'objet pour une photo d'élève dans le bucket privé.
 * Format : student-photos/<school_id>/<filename>
 */
export function buildStudentPhotoPath(
  schoolId: string,
  filename: string
): string {
  return `student-photos/${schoolId.toLowerCase()}/${filename}`;
}

/**
 * Vérifie si une référence photo utilise le nouveau format privé.
 */
export function isPrivateStudentPhoto(photoUrl: string | null | undefined): boolean {
  return !!photoUrl && photoUrl.startsWith("student-photos/");
}

/**
 * Vérifie si une référence photo utilise l'ancien format public.
 */
export function isLegacyPublicStudentPhoto(photoUrl: string | null | undefined): boolean {
  return !!photoUrl && photoUrl.startsWith("students/");
}
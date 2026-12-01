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

  // Références Supabase Storage legacy (bucket public 'students')
  // Format attendu : 'students/filename.png' ou 'students/school_id/filename.png'
  // On les traite comme chemins publics pour compatibilité temporaire
  if (!supabaseUrl) return null;
  if (photoUrl.startsWith("students/")) {
    const base = supabaseUrl.replace(/\/+$/, "");
    const path = photoUrl.replace(/^\/+/, "");
    return `${base}/storage/v1/object/public/${path}`;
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

  // Chemin d'objet bruto (sans préfixe bucket) - traiter comme public legacy
  if (supabaseUrl) {
    const base = supabaseUrl.replace(/\/+$/, "");
    const path = photoUrl.replace(/^\/+/, "");
    return `${base}/storage/v1/object/public/${path}`;
  }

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

  const { data, error } = await supabaseAdmin.storage
    .from("student-photos")
    .createSignedUrl(photoPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

/**
 * Construction du chemin d'objet pour une photo d'élève dans le bucket privé.
 * Format : student-photos/<school_id>/<filename>
 */
export function buildStudentPhotoPath(
  schoolId: string,
  filename: string
): string {
  return `student-photos/${schoolId}/${filename}`;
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
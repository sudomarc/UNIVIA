/**
 * Barre de commande « Que veux-tu faire ? » (disposition 2, tranche 1).
 *
 * On navigue par intention : « notes », « présence », « impayés »…
 * mènent aux routes existantes du rôle. Une intention n'existe que si
 * sa route cible est déjà dans la navigation du rôle (ou les
 * utilitaires Mon compte / Paramètres / Notifications du shell) :
 * la commande ne peut donc jamais proposer une page que le rôle n'a
 * pas, ni un module gelé. Les élèves par nom (tranche 2) passent par
 * l'API tenant /search gardée côté serveur — voir plus bas.
 */
import {
  hrefSuffix,
  settingsSectionForRole,
  type SchoolNavigationItem,
} from "./school-navigation.ts";
import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";

export type CommandItem = {
  id: string;
  label: string;
  hint: string;
  href: string;
  kind: "intention" | "page" | "eleve";
  keywords: string;
};

type Intention = {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  /** Suffixes de routes candidates, par ordre de préférence. */
  targets: readonly string[];
  /** Lien profond ajouté à la cible (sous-vue comptabilité…). */
  query?: string;
  /** Rôles pour qui l'intention a un sens (cible ambiguë selon le rôle). */
  roles?: readonly SchoolRole[];
};

const INTENTIONS: readonly Intention[] = [
  {
    id: "presence-scan",
    // Pas de caméra sur cette page : saisie/scan du portail, libellé
    // honnête, mots-clés scanner conservés pour la recherche.
    label: "Pointer une présence",
    hint: "Pointage au portail, scan QR ou saisie",
    keywords: "scan scanner presence qr pointage portail arrivee",
    targets: ["attendance", "qr"],
  },
  {
    id: "presence-liste",
    label: "Voir les présences",
    hint: "Présents, absents, retards",
    keywords: "presence absents absences retards liste appel",
    targets: ["attendance"],
  },
  {
    id: "notes",
    label: "Notes",
    hint: "Saisie et consultation des notes",
    keywords: "notes moyennes evaluations controles bulletin resultats",
    // Hors pilote : Notes. En pilote, seul l'enseignant a un espace
    // pédagogique ; pour les autres, /school-life = frais, pas notes.
    targets: ["grades"],
    roles: ["director", "admin", "registrar", "teacher"],
  },
  {
    id: "eleves",
    label: "Élèves",
    hint: "Listes par classe et scolarité",
    keywords: "eleves etudiants inscrits scolarite listes",
    // En pilote la Scolarité est gelée : la fiche élève vit sur QR.
    targets: ["scolarite", "qr", "classes"],
  },
  {
    id: "impayes",
    label: "Impayés",
    hint: "Échéances et relances",
    keywords: "impayes retards paiement echeances relances dus soldes",
    // Finance seulement : la comptabilité (vue à traiter) est
    // réservée au comptable. Direction/Administration n'ont pas de
    // cible honnête (Rapports ne montre qu'un agrégat, ni liste ni
    // relances) : l'intention ne leur est pas proposée.
    targets: ["accounting"],
    query: "vue=a-traiter",
    roles: ["accountant"],
  },
  {
    id: "encaissement",
    label: "Encaisser un paiement",
    hint: "Comptabilité des élèves",
    keywords: "encaisser paiement recu especes orange money versement",
    targets: ["accounting"],
    query: "vue=operations",
  },
  {
    id: "classes",
    label: "Classes & cours",
    hint: "Classes, cours, emploi du temps",
    keywords: "classes cours emploi du temps horaires salles",
    targets: ["classes", "timetable"],
  },
  {
    id: "seances",
    label: "Séances",
    hint: "Séances d'enseignement",
    keywords: "seances cours enseignement",
    targets: ["sessions"],
    roles: ["director", "admin", "registrar", "teacher"],
  },
  {
    id: "emploi-du-temps",
    label: "Emploi du temps",
    hint: "Classes, enseignants et salles",
    keywords: "emploi du temps horaires planning salles cours",
    targets: ["timetable"],
  },
  {
    id: "frais",
    label: "Frais scolaires",
    hint: "Grilles de frais par classe",
    keywords: "frais scolarite grilles tarifs montants",
    targets: ["school-life"],
    roles: ["director", "admin", "registrar"],
  },
  {
    id: "structure-lmd",
    label: "Structure LMD",
    hint: "Facultés, départements, formations",
    keywords: "structure lmd facultes departements formations maquettes",
    targets: ["academic-structure"],
  },
  {
    id: "paie",
    label: "Paie des enseignants",
    hint: "Salaires à partir des heures validées",
    keywords: "paie salaire enseignants taux horaire",
    targets: ["payroll"],
  },
  {
    id: "cartes-qr",
    label: "Cartes QR des élèves",
    hint: "Imprimer ou réémettre une carte",
    keywords: "cartes qr imprimer reemettre badge",
    targets: ["qr"],
  },
  {
    id: "admissions",
    label: "Admissions",
    hint: "Candidatures et inscriptions",
    keywords: "admissions candidatures inscriptions candidats",
    targets: ["admissions"],
  },
  {
    id: "equipe",
    label: "Équipe et rôles",
    hint: "Comptes de l'établissement",
    keywords: "equipe comptes roles invitations utilisateurs personnel",
    // /team redirige vers cette section du hub Paramètres.
    targets: ["settings?section=acces"],
  },
  {
    id: "rapports",
    label: "Rapports",
    hint: "Indicateurs de l'établissement",
    keywords: "rapports indicateurs statistiques kpi bilan",
    targets: ["reports"],
  },
  {
    id: "theme",
    label: "Thème et apparence",
    hint: "Clair, Sombre, Éditorial, Système",
    keywords:
      "theme apparence sombre clair editorial systeme couleurs mon compte mot de passe profil session",
    targets: ["account", "settings"],
  },
  {
    id: "parametres",
    label: "Paramètres",
    // Hint remplacé par rôle dans buildCommandItems (sections
    // réellement visibles du hub pour ce rôle).
    hint: "Mon compte et apparence",
    keywords: "parametres reglages licence abonnement ecole",
    targets: ["settings", "account"],
  },
  {
    id: "notifications",
    label: "Notifications",
    hint: "Alertes et messages reçus",
    keywords: "notifications alertes messages",
    targets: ["notifications"],
  },
  {
    id: "support",
    label: "Support",
    hint: "Aide et contact Carbone",
    keywords: "support aide contact probleme question",
    targets: ["support"],
  },
  {
    id: "aujourdhui",
    label: "Aujourd'hui",
    hint: "Reprendre où tu étais",
    keywords: "accueil aujourdhui reprendre tableau de bord",
    targets: ["dashboard"],
  },
];

export function normalizeCommandText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[’']/g, " ")
    .trim();
}

/**
 * Hint Paramètres honnête par rôle : seules les sections du hub
 * réellement visibles pour ce rôle (même visibilité que
 * SettingsHub : établissement/accès/licence/données selon le poste,
 * compte + notifications pour tous).
 */
function settingsHintForRole(role: SchoolRole): string {
  switch (role) {
    case "director":
    case "admin":
      return "Établissement, accès, licence et données";
    case "accountant":
      return "Licence, données et mon compte";
    case "registrar":
      return "Année scolaire et mon compte";
    default:
      return "Mon compte, thème et notifications";
  }
}

/**
 * Construit les résultats possibles pour un rôle : intentions dont la
 * cible existe dans sa navigation + toutes ses pages. `navigation`
 * doit déjà être filtrée par rôle (getSchoolNavigation + extras +
 * utilitaires) ; les items désactivés sont exclus. `role` tranche
 * les cibles ambiguës (frais vs espace pédagogique sur /school-life,
 * section Paramètres du poste, notes gelées en pilote).
 *
 * Déduplication : une page déjà visée par une intention (même
 * pathname, query ignorée) n'apparaît pas une seconde fois comme
 * « Page » ; les intentions à lien profond (impayés →
 * ?vue=a-traiter, encaisser → ?vue=operations) restent distinctes
 * entre elles.
 */
export function buildCommandItems(
  navigation: readonly SchoolNavigationItem[],
  role?: SchoolRole
): CommandItem[] {
  const available = navigation.filter((item) => !item.disabled);
  // Clé = suffixe + query éventuelle : « settings?section=acces »
  // (Équipe) ne se confond pas avec « settings » (Paramètres).
  const byTarget = new Map<string, SchoolNavigationItem>();
  for (const item of available) {
    const query = item.href.split("?")[1];
    const key = query ? `${hrefSuffix(item.href)}?${query}` : hrefSuffix(item.href);
    if (!byTarget.has(key)) byTarget.set(key, item);
    if (!byTarget.has(hrefSuffix(item.href))) {
      byTarget.set(hrefSuffix(item.href), item);
    }
  }

  const intentions: CommandItem[] = [];
  for (const intention of INTENTIONS) {
    if (intention.roles && (!role || !intention.roles.includes(role))) continue;
    const target = intention.targets
      .map((suffix) => byTarget.get(suffix))
      .find((item): item is SchoolNavigationItem => Boolean(item));
    if (!target) continue;
    let href = target.href;
    if (intention.id === "parametres" && role) {
      // Section du poste dans le hub, pas le hub générique.
      href = `${href.split("?")[0]}?section=${settingsSectionForRole(role)}`;
    } else if (
      intention.query &&
      hrefSuffix(target.href) === "accounting" &&
      !href.includes("?")
    ) {
      href = `${href}?${intention.query}`;
    }
    intentions.push({
      id: `intention:${intention.id}`,
      label: intention.label,
      hint:
        intention.id === "parametres" && role
          ? settingsHintForRole(role)
          : intention.hint,
      href,
      kind: "intention",
      keywords: intention.keywords,
    });
  }

  // Déduplication par pathname, query ignorée : « Paramètres »
  // (settings?section=…) ne double pas la page Paramètres
  // (settings), « Impayés » (accounting?vue=a-traiter) ne double
  // pas la page Comptabilité.
  const intentionPathnames = new Set(
    intentions.map((item) => item.href.split("?")[0])
  );
  const pages: CommandItem[] = available
    .filter((item) => !intentionPathnames.has(item.href.split("?")[0]))
    .map((item) => ({
      id: `page:${item.href}`,
      label: item.label,
      hint: "Page",
      href: item.href,
      kind: "page" as const,
      keywords: "",
    }));

  return [...intentions, ...pages];
}

function scoreItem(item: CommandItem, tokens: readonly string[]): number | null {
  const label = normalizeCommandText(item.label);
  const haystack = `${label} ${normalizeCommandText(item.hint)} ${item.keywords}`;
  let score = item.kind === "intention" ? 2 : 0;
  for (const token of tokens) {
    if (!haystack.includes(token)) return null;
    if (label === token) score += 40;
    else if (label.startsWith(token)) score += 24;
    else if (label.includes(token)) score += 12;
    else if (item.keywords.split(" ").some((word) => word.startsWith(token))) score += 8;
    else score += 3;
  }
  return score;
}

/**
 * Recherche insensible aux accents/casse, tous les mots doivent
 * correspondre (« notes classe »). Requête vide : intentions d'abord,
 * puis pages — l'écran d'ouverture de la commande.
 */
export function searchCommandItems(
  items: readonly CommandItem[],
  query: string,
  limit = 12
): CommandItem[] {
  const tokens = normalizeCommandText(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return items.slice(0, limit);
  return items
    .map((item, index) => ({ item, index, score: scoreItem(item, tokens) }))
    .filter((entry): entry is { item: CommandItem; index: number; score: number } =>
      entry.score !== null
    )
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** Navigation clavier : flèches avec bouclage, -1 si aucun résultat. */
export function moveCommandSelection(
  current: number,
  delta: number,
  length: number
): number {
  if (length <= 0) return -1;
  if (current < 0) return delta >= 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

/* ---------- Recherche d'élèves par nom (tranche 2) ----------
 * La commande ne cherche des élèves que par l'API tenant existante
 * GET /api/schools/{slug}/search, qui revérifie côté serveur :
 * accès établissement (resolveSchoolAccess), rôle academic_write,
 * entitlement module academic, rate-limit, et filtre school_id +
 * is_demo sur chaque requête. Ici, on ne fait que décider si la
 * requête vaut la peine d'être envoyée et comment lire l'intention ;
 * aucun nom n'est cherché pour un rôle sans academic_write. */

export type StudentCommandSegment = "scolarite" | "presence" | "notes";

export type StudentCommandQuery = {
  /** Terme à envoyer à l'API search (nom ou matricule). */
  term: string;
  segment: StudentCommandSegment;
  /** Vrai si l'utilisateur a nommé le segment (« notes Aïcha »). */
  explicitSegment: boolean;
};

const SEGMENT_PREFIXES: readonly { words: readonly string[]; segment: StudentCommandSegment }[] = [
  { words: ["notes", "note", "moyenne", "moyennes", "bulletin"], segment: "notes" },
  { words: ["presence", "presences", "absences", "absence"], segment: "presence" },
  { words: ["fiche", "eleve", "etudiant", "scolarite"], segment: "scolarite" },
];

/**
 * Lit « notes Aïcha », « présence Mamadou » ou un simple nom.
 * Retourne null si le terme est trop court pour l'API (2 caractères)
 * ou contient des caractères que l'API refuserait.
 */
export function parseStudentCommand(query: string): StudentCommandQuery | null {
  const trimmed = query.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  const normalized = normalizeCommandText(trimmed);
  const tokens = normalized.split(" ").filter(Boolean);
  let segment: StudentCommandSegment = "scolarite";
  let explicitSegment = false;
  let term = trimmed;
  const prefix = SEGMENT_PREFIXES.find((entry) => entry.words.includes(tokens[0]));
  // « notes » seul est une intention page, pas un nom d'élève.
  if (prefix && tokens.length === 1) return null;
  if (prefix && tokens.length > 1) {
    segment = prefix.segment;
    explicitSegment = true;
    term = trimmed.split(" ").slice(1).join(" ");
  }
  if (term.length < 2 || term.length > 80) return null;
  if (!/^[\p{L}\p{M}\p{N} .-]+$/u.test(term)) return null;
  return { term, segment, explicitSegment };
}

/** Seuls les rôles academic_write peuvent chercher des élèves. */
export function canSearchStudents(role: SchoolRole): boolean {
  return roleCanAccess(role, "academic_write");
}

export type StudentSearchHit = { id: string; label: string; detail: string };

/**
 * Transforme les résultats API en items de commande. Le segment
 * Notes n'est ouvert que hors pilote (module gelé pendant le
 * pilote : on ouvre la fiche sur Scolarité, sans exposer les notes).
 */
export function studentCommandItems(
  slug: string,
  hits: readonly StudentSearchHit[],
  segment: StudentCommandSegment,
  pilotMode: boolean
): CommandItem[] {
  const effective: StudentCommandSegment =
    segment === "notes" && pilotMode ? "scolarite" : segment;
  // En pilote les notes sont gelées : on ouvre la fiche et on le dit,
  // sans promettre un segment Notes qui n'existe pas encore.
  const notesUnavailable = segment === "notes" && pilotMode;
  const segmentLabel =
    effective === "notes" ? "Notes" : effective === "presence" ? "Présence" : "Fiche";
  return hits.slice(0, 5).map((hit) => ({
    id: `eleve:${hit.id}:${effective}`,
    label: `${hit.label} · ${segmentLabel}`,
    hint: notesUnavailable
      ? "Notes non disponibles pendant le pilote — fiche élève"
      : hit.detail || "Fiche élève",
    href: `/${slug}/qr?eleve=${encodeURIComponent(hit.id)}&segment=${effective}`,
    kind: "eleve" as const,
    keywords: "",
  }));
}

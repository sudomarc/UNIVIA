/**
 * Barre de commande « Que veux-tu faire ? » (disposition 2, tranche 1).
 *
 * On navigue par intention : « notes », « présence », « impayés »…
 * mènent aux routes existantes du rôle. Une intention n'existe que si
 * sa route cible est déjà dans la navigation du rôle (ou les
 * utilitaires Mon compte / Paramètres / Notifications du shell) :
 * la commande ne peut donc jamais proposer une page que le rôle n'a
 * pas, ni un module gelé. Aucune donnée élève n'est cherchée ici —
 * les fiches par nom arriveront avec la tranche parcours critiques.
 */
import type { SchoolNavigationItem } from "./school-navigation.ts";
import type { SchoolRole } from "./school-permissions.ts";

export type CommandItem = {
  id: string;
  label: string;
  hint: string;
  href: string;
  kind: "intention" | "page";
  keywords: string;
};

type Intention = {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  /** Suffixes de routes candidates, par ordre de préférence. */
  targets: readonly string[];
};

const INTENTIONS: readonly Intention[] = [
  {
    id: "presence-scan",
    label: "Scanner une présence",
    hint: "Présence QR au portail",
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
    targets: ["grades", "school-life"],
  },
  {
    id: "eleves",
    label: "Élèves",
    hint: "Listes par classe et scolarité",
    keywords: "eleves etudiants inscrits scolarite listes",
    targets: ["scolarite", "classes", "school-life"],
  },
  {
    id: "impayes",
    label: "Impayés",
    hint: "Échéances et relances",
    keywords: "impayes retards paiement echeances relances dus soldes",
    targets: ["accounting", "reports"],
  },
  {
    id: "encaissement",
    label: "Encaisser un paiement",
    hint: "Comptabilité des élèves",
    keywords: "encaisser paiement recu especes orange money versement",
    targets: ["accounting"],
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
    targets: ["sessions", "school-life"],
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
    targets: ["team"],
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
    keywords: "theme apparence sombre clair editorial systeme couleurs",
    targets: ["account", "settings"],
  },
  {
    id: "parametres",
    label: "Paramètres",
    hint: "Établissement, licence, données",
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

function hrefSuffix(href: string): string {
  return href.split("/").filter(Boolean).pop() ?? "";
}

export function normalizeCommandText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[’']/g, " ")
    .trim();
}

/**
 * Construit les résultats possibles pour un rôle : intentions dont la
 * cible existe dans sa navigation + toutes ses pages. `navigation`
 * doit déjà être filtrée par rôle (getSchoolNavigation + extras +
 * utilitaires) ; les items désactivés sont exclus.
 */
export function buildCommandItems(
  navigation: readonly SchoolNavigationItem[],
  role?: SchoolRole
): CommandItem[] {
  const available = navigation.filter((item) => !item.disabled);
  const bySuffix = new Map<string, SchoolNavigationItem>();
  for (const item of available) {
    if (!bySuffix.has(hrefSuffix(item.href))) bySuffix.set(hrefSuffix(item.href), item);
  }

  const intentions: CommandItem[] = [];
  for (const intention of INTENTIONS) {
    // Agent de pointage : son scanner vit sur Aujourd'hui (les pages
    // Présences/QR le redirigent), l'intention y mène donc pour lui.
    const targets =
      intention.id === "presence-scan" && role === "attendance_agent"
        ? ["attendance", "dashboard"]
        : intention.targets;
    const target = targets
      .map((suffix) => bySuffix.get(suffix))
      .find((item): item is SchoolNavigationItem => Boolean(item));
    if (!target) continue;
    intentions.push({
      id: `intention:${intention.id}`,
      label: intention.label,
      hint: intention.hint,
      href: target.href,
      kind: "intention",
      keywords: intention.keywords,
    });
  }

  const pages: CommandItem[] = available.map((item) => ({
    id: `page:${item.href}`,
    label: item.label,
    hint: "Page",
    href: item.href,
    kind: "page",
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

/**
 * Interface d'action (#588/#589/#590) : logique pure partagée app + démo.
 *
 * - Tri de la file de travail par urgence (type bloquant) puis ancienneté.
 * - Plan d'action de masse : éligibles / exclus avec raison, jamais
 *   d'échec silencieux, plafond dur, aucune traversée d'établissement
 *   (le serveur revérifie tenant + rôle ligne par ligne).
 * - Écran « maintenant » : l'action du moment par rôle, attachée à
 *   l'heure réelle (Africa/Conakry) et aux cours du jour ; hors horaire,
 *   la prochaine action réelle, jamais un vide décoratif.
 * Aucune écriture ici.
 */
import {
  canTransition,
  isReadOnlyActor,
  type ActionDecision,
  type ActionRequestStatus,
  type ActorRole,
} from "./action-requests.ts";
import type { SchoolRole } from "./school-permissions.ts";

/* ---------------- Tri de la file ---------------- */

/** Poids d'urgence : ce qui bloque les autres passe devant. */
const TYPE_URGENCY: Record<string, number> = {
  deliberation_validation: 100,
  room_change: 90,
  schedule_change: 85,
  student_alert: 80,
  fee_discount: 70,
  scholarship_approval: 65,
  expense_approval: 60,
  leave_request: 55,
  grade_contestation: 50,
  absence_justification: 45,
  guardian_absence_justification: 45,
  payment_declaration: 40,
  guardian_payment_declaration: 40,
  application_fee_declaration: 40,
  attestation: 35,
  certificate: 35,
  application_completion: 30,
  candidate_appointment: 25,
  appointment: 25,
  option_enrollment: 20,
  outing_authorization: 20,
  guardian_message: 15,
};

export type QueueItem = {
  id: string;
  type: string;
  status: ActionRequestStatus;
  created_at: string;
  amount_gnf?: number | null;
};

export function queueUrgency(item: QueueItem, nowMs: number): number {
  const ageHours = Math.max(0, (nowMs - Date.parse(item.created_at)) / 3_600_000);
  // L'ancienneté pèse sans écraser le type bloquant : +1/heure, plafond 72 h.
  return (TYPE_URGENCY[item.type] ?? 10) + Math.min(ageHours, 72);
}

/** File triée : urgence décroissante, puis plus ancienne d'abord. */
export function sortWorkQueue<T extends QueueItem>(items: readonly T[], nowMs: number): T[] {
  return [...items].sort((a, b) => {
    const diff = queueUrgency(b, nowMs) - queueUrgency(a, nowMs);
    if (diff !== 0) return diff;
    return Date.parse(a.created_at) - Date.parse(b.created_at);
  });
}

/** Ancienneté lisible : « il y a 3 h », « il y a 2 j ». */
export function ageLabel(createdAt: string, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(createdAt)) / 60_000));
  if (minutes < 60) return minutes <= 1 ? "à l'instant" : `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "il y a 1 j" : `il y a ${days} j`;
}

/* ---------------- Actions de masse (#589) ---------------- */

export const BULK_MAX = 50;

export type BulkPlan<T> = {
  eligible: T[];
  excluded: { item: T; reason: string }[];
  totalAmountGnf: number;
};

/**
 * Planifie une décision groupée sans l'exécuter : seules les demandes
 * du rôle traitant (admin suppléant), dans un état transitionnable,
 * sont éligibles. Refus groupé impossible sans motif. Étudiant/parent
 * lecture seule : aucune éligible.
 */
export function planBulkDecision<
  T extends QueueItem & { handler_role: string },
>(input: {
  items: readonly T[];
  selectedIds: readonly string[];
  decision: ActionDecision;
  reason?: string | null;
  actorRole: ActorRole;
}): BulkPlan<T> {
  const byId = new Map(input.items.map((item) => [item.id, item]));
  const eligible: T[] = [];
  const excluded: { item: T; reason: string }[] = [];
  const seen = new Set<string>();
  for (const id of input.selectedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const item = byId.get(id);
    if (!item) continue;
    if (eligible.length + excluded.length >= BULK_MAX) {
      excluded.push({ item, reason: `plafond de ${BULK_MAX} par lot` });
    } else if (isReadOnlyActor(input.actorRole)) {
      excluded.push({ item, reason: "lecture seule (étudiant/parent)" });
    } else if (input.decision === "cancelled") {
      excluded.push({ item, reason: "annulation individuelle uniquement" });
    } else if (input.actorRole !== item.handler_role && input.actorRole !== "admin") {
      excluded.push({ item, reason: "réservée au rôle traitant" });
    } else if (!canTransition(item.status, input.decision)) {
      excluded.push({ item, reason: `état « ${item.status} » non transitionnable` });
    } else if (
      input.decision === "rejected" &&
      (!input.reason || input.reason.trim().length < 3)
    ) {
      excluded.push({ item, reason: "motif de refus requis" });
    } else {
      eligible.push(item);
    }
  }
  return {
    eligible,
    excluded,
    totalAmountGnf: eligible.reduce((sum, item) => sum + (item.amount_gnf ?? 0), 0),
  };
}

export type BulkResultLine = { id: string; ok: boolean; error?: string };

/** Résumé ligne par ligne, aucun échec silencieux. */
export function summarizeBulkResults(results: readonly BulkResultLine[]): {
  succeeded: number;
  failed: BulkResultLine[];
  label: string;
} {
  const failed = results.filter((line) => !line.ok);
  const succeeded = results.length - failed.length;
  const label =
    failed.length === 0
      ? `${succeeded} traitée${succeeded > 1 ? "s" : ""}, aucun échec.`
      : `${succeeded} traitée${succeeded > 1 ? "s" : ""}, ${failed.length} refusée${failed.length > 1 ? "s" : ""} (détail ci-dessous).`;
  return { succeeded, failed, label };
}

/* ---------------- Écran « maintenant » (#590) ---------------- */

export type NowCourse = {
  nom: string;
  classe: string | null;
  salle: string | null;
  heure_debut: string;
  heure_fin: string;
};

export type NowFocus = {
  /** now = en cours, next = prochain aujourd'hui, queue = file, empty = rien */
  state: "now" | "next" | "queue" | "empty";
  title: string;
  detail: string;
  actionLabel: string | null;
  href: string | null;
};

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

const QUEUE_FOCUS: Record<SchoolRole, { title: string; detail: string; action: string; path: string }> = {
  director: {
    title: "Décisions qui bloquent l'école",
    detail: "demande(s) attendent votre décision ; les autres rôles avancent quand vous tranchez.",
    action: "Trancher dans la file",
    path: "dashboard",
  },
  admin: {
    title: "File de travail de l'établissement",
    detail: "demande(s) à traiter ou à débloquer.",
    action: "Ouvrir la file",
    path: "dashboard",
  },
  registrar: {
    title: "Demandes et dossiers du jour",
    detail: "demande(s) dans votre file (justificatifs, contestations, salles).",
    action: "Traiter la file",
    path: "dashboard",
  },
  accountant: {
    title: "Encaissements et exceptions du jour",
    detail: "demande(s) dans votre file ; les paiements à valider sont en Comptabilité.",
    action: "Ouvrir la Comptabilité",
    path: "accounting",
  },
  teacher: {
    title: "Vos demandes en cours",
    detail: "demande(s) attendent votre réponse ou celle de la Scolarité.",
    action: "Voir la file",
    path: "dashboard",
  },
  admissions: {
    title: "Dossiers candidats du jour",
    detail: "dossier(s) ou demande(s) à instruire.",
    action: "Instruire les dossiers",
    path: "admissions",
  },
  attendance_agent: {
    title: "Pointage des cours assignés",
    detail: "demande(s) dans votre file ; le scan se fait en Présences.",
    action: "Ouvrir le pointage",
    path: "attendance",
  },
};

/**
 * L'action du moment. Enseignant/agent : le cours en cours ou le
 * prochain (appel/scan immédiats). Autres rôles : la file qui bloque.
 * Hors horaire et file vide : prochaine action réelle nommée, pas un
 * vide décoratif. `queueCount=null` = file indisponible (non déployée).
 */
export function buildNowFocus(input: {
  role: SchoolRole;
  slug: string;
  /** Heure locale Conakry "HH:mm". */
  heure: string;
  coursesToday: readonly NowCourse[];
  queueCount: number | null;
  paymentsPending?: number | null;
}): NowFocus {
  const { role, slug } = input;
  const now = minutes(input.heure);
  const courses = [...input.coursesToday].sort(
    (a, b) => minutes(a.heure_debut) - minutes(b.heure_debut)
  );
  const current = courses.find(
    (course) => now >= minutes(course.heure_debut) && now <= minutes(course.heure_fin)
  );
  const next = courses.find((course) => minutes(course.heure_debut) > now);
  const courseDetail = (course: NowCourse) =>
    [course.classe, course.salle ? `salle ${course.salle}` : null, `${course.heure_debut}–${course.heure_fin}`]
      .filter(Boolean)
      .join(" · ");

  if (role === "teacher" || role === "attendance_agent") {
    const href = `/${slug}/${role === "teacher" ? "school-life" : "attendance"}`;
    if (current) {
      return {
        state: "now",
        title: `Maintenant : ${current.nom}`,
        detail: courseDetail(current),
        actionLabel: role === "teacher" ? "Faire l'appel / ouvrir le cours" : "Scanner les cartes QR",
        href,
      };
    }
    if (next) {
      return {
        state: "next",
        title: `Prochain cours : ${next.nom} à ${next.heure_debut}`,
        detail: courseDetail(next),
        actionLabel: role === "teacher" ? "Préparer le cours" : "Préparer le pointage",
        href,
      };
    }
    if (input.queueCount && input.queueCount > 0) {
      return {
        state: "queue",
        title: "Plus de cours aujourd'hui",
        detail: `${input.queueCount} demande(s) restent dans votre file.`,
        actionLabel: "Traiter la file",
        href: `/${slug}/dashboard`,
      };
    }
    return {
      state: "empty",
      title: "Rien ne vous attend",
      detail:
        courses.length > 0
          ? "Les cours du jour sont terminés et votre file est vide."
          : "Aucun cours programmé aujourd'hui et votre file est vide.",
      actionLabel: null,
      href: null,
    };
  }

  if (role === "accountant" && input.paymentsPending && input.paymentsPending > 0) {
    return {
      state: "queue",
      title: `${input.paymentsPending} paiement(s) à valider`,
      detail: "Exceptions d'encaissement du jour : valider les conformes, rejeter avec motif.",
      actionLabel: "Valider les paiements",
      href: `/${slug}/accounting`,
    };
  }

  const focus = QUEUE_FOCUS[role];
  if (input.queueCount === null) {
    return {
      state: "queue",
      title: focus.title,
      detail: "File d'actions indisponible pour le moment ; les écrans de travail restent accessibles.",
      actionLabel: focus.action,
      href: `/${slug}/${focus.path}`,
    };
  }
  if (input.queueCount > 0) {
    return {
      state: "queue",
      title: focus.title,
      detail: `${input.queueCount} ${focus.detail}`,
      actionLabel: focus.action,
      href: `/${slug}/${focus.path}`,
    };
  }
  if (next && (role === "director" || role === "registrar" || role === "admin")) {
    return {
      state: "next",
      title: `File vide. Prochain cours : ${next.nom} à ${next.heure_debut}`,
      detail: courseDetail(next),
      actionLabel: "Voir les présences",
      href: `/${slug}/attendance`,
    };
  }
  return {
    state: "empty",
    title: "Rien ne vous attend",
    detail: "Votre file est vide. Les indicateurs sont dans Rapports.",
    actionLabel: "Ouvrir Rapports",
    href: `/${slug}/reports`,
  };
}

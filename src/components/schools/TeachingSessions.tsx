"use client";

import { useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

/**
 * Écran des séances datées (#182) : liste tenant-scopée, création
 * depuis une affectation active et annulation motivée via l'API
 * tenant, qui revérifie rôle, période d'affectation et conflits
 * enseignant/groupe/salle/capacité côté serveur. Un enseignant ne
 * voit que ses séances et ne peut ni créer ni annuler.
 */

export type SessionRow = {
  id: string;
  teaching_assignment_id: string;
  teacher_id: string;
  student_group_id: string | null;
  room: string | null;
  room_capacity: number | null;
  starts_at: string;
  ends_at: string;
  status: string;
  cancel_reason: string | null;
  recurrence_key?: string | null;
  recurrence_index?: number | null;
};

export type AssignmentOption = {
  id: string;
  label: string;
};

const ERROR_LABEL: Record<string, string> = {
  conflit_enseignant: "Conflit : l’enseignant a déjà une séance sur ce créneau.",
  conflit_groupe: "Conflit : le groupe a déjà une séance sur ce créneau.",
  conflit_salle: "Conflit : la salle est déjà occupée sur ce créneau.",
  capacite_salle_insuffisante: "La capacité de la salle est inférieure à l’effectif du groupe.",
  affectation_hors_periode: "L’affectation ne couvre pas cette date.",
  affectation_introuvable: "Affectation introuvable dans cet établissement.",
  creneau_invalide: "Créneau invalide : la fin doit suivre le début.",
  fonctionnalite_non_deployee:
    "Fonctionnalité non déployée : la migration des séances n’est pas encore appliquée.",
  permission_seances_requise: "Votre rôle ne permet pas de gérer les séances.",
  motif_requis: "Un motif d’annulation est requis.",
  recurrence_frequence_invalide: "Récurrence invalide : seule la fréquence hebdomadaire est supportée.",
  recurrence_intervalle_invalide: "Récurrence invalide : intervalle de 1 à 4 semaines.",
  recurrence_occurrences_invalides:
    "Récurrence invalide : entre 2 et 52 occurrences.",
  recurrence_key_invalide: "Clé de génération récurrente invalide.",
  recurrence_key_conflit:
    "Cette clé de génération a déjà servi pour une autre affectation.",
};

function label(error: string): string {
  return ERROR_LABEL[error] ?? "Opération impossible. Réessayez.";
}

function when(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Conakry",
  }).format(new Date(iso));
}

export default function TeachingSessions({
  slug,
  canManage,
  assignments,
  initialSessions,
  unavailable,
}: {
  slug: string;
  canManage: boolean;
  assignments: AssignmentOption[];
  initialSessions: SessionRow[];
  unavailable: boolean;
}) {
  const [sessions, setSessions] = useState(initialSessions);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recurring, setRecurring] = useState(false);
  // Clé d'idempotence stable pour ce formulaire : un double envoi ou un
  // rejeu après erreur réseau ne crée pas de doublons côté serveur.
  const [recurrenceKey, setRecurrenceKey] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `rec-${Date.now()}`
  );

  async function refresh() {
    const res = await fetch(`/api/schools/${slug}/teaching-sessions`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as {
      teaching_sessions?: SessionRow[];
      error?: string;
    } | null;
    if (!res.ok) throw new Error(body?.error ?? "seances_indisponibles");
    setSessions(body?.teaching_sessions ?? []);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const starts = String(form.get("starts_at") ?? "");
    const ends = String(form.get("ends_at") ?? "");
    try {
      const res = await fetch(`/api/schools/${slug}/teaching-sessions`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          teaching_assignment_id: String(form.get("teaching_assignment_id") ?? ""),
          starts_at: starts ? new Date(starts).toISOString() : "",
          ends_at: ends ? new Date(ends).toISOString() : "",
          room: String(form.get("room") ?? "").trim() || null,
          room_capacity: form.get("room_capacity")
            ? Number(form.get("room_capacity"))
            : null,
          ...(recurring
            ? {
                recurrence: {
                  frequency: "weekly",
                  interval_weeks: Number(form.get("interval_weeks") ?? 1),
                  occurrences: Number(form.get("occurrences") ?? 0),
                },
                recurrence_key: recurrenceKey,
              }
            : {}),
        }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(body?.error ?? "creation_seance_impossible");
      await refresh();
      event.currentTarget.reset();
      setRecurring(false);
      setRecurrenceKey(
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `rec-${Date.now()}`
      );
    } catch (err) {
      setError(label(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(false);
    }
  }

  async function cancel(session: SessionRow) {
    const reason = window.prompt("Motif d’annulation de la séance :")?.trim() ?? "";
    if (reason.length < 3) {
      setError(label("motif_requis"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/schools/${slug}/teaching-sessions`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: session.id, action: "cancel", cancel_reason: reason }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(body?.error ?? "annulation_impossible");
      await refresh();
    } catch (err) {
      setError(label(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(false);
    }
  }

  if (unavailable) {
    return (
      <div className={styles.empty}>
        Fonctionnalité non déployée : la migration des séances n’est pas encore
        appliquée. Aucune séance n’est simulée.
      </div>
    );
  }

  return (
    <div className={styles.manager}>
      {error && <p className={styles.error}>{error}</p>}
      {canManage && (
        <form className={styles.formGrid} onSubmit={create}>
          <label className={styles.field}>
            Affectation
            <select name="teaching_assignment_id" required className={styles.input}>
              {assignments.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            Début
            <input name="starts_at" type="datetime-local" required className={styles.input} />
          </label>
          <label className={styles.field}>
            Fin
            <input name="ends_at" type="datetime-local" required className={styles.input} />
          </label>
          <label className={styles.field}>
            Salle
            <input name="room" maxLength={120} className={styles.input} />
          </label>
          <label className={styles.field}>
            Capacité de la salle
            <input name="room_capacity" type="number" min={1} className={styles.input} />
          </label>
          <label className={styles.field}>
            <span>
              <input
                type="checkbox"
                checked={recurring}
                onChange={(event) => setRecurring(event.currentTarget.checked)}
              />{" "}
              Répéter chaque semaine (récurrence bornée)
            </span>
          </label>
          {recurring && (
            <>
              <label className={styles.field}>
                Toutes les (semaines)
                <select name="interval_weeks" className={styles.input} defaultValue={1}>
                  <option value={1}>1 semaine</option>
                  <option value={2}>2 semaines</option>
                  <option value={3}>3 semaines</option>
                  <option value={4}>4 semaines</option>
                </select>
              </label>
              <label className={styles.field}>
                Nombre d’occurrences (2 à 52, première comprise)
                <input
                  name="occurrences"
                  type="number"
                  min={2}
                  max={52}
                  required
                  className={styles.input}
                />
              </label>
              <p className={styles.hint}>
                Génération tout-ou-rien : si une occurrence sort de la période
                d’affectation ou entre en conflit, aucune séance n’est créée.
                Chaque occurrence pourra ensuite être annulée seule, avec motif.
              </p>
            </>
          )}
          <button type="submit" className={styles.button} disabled={busy || assignments.length === 0}>
            {busy
              ? "Enregistrement…"
              : recurring
                ? "Générer les séances"
                : "Créer la séance"}
          </button>
          {assignments.length === 0 && (
            <p className={styles.hint}>Aucune affectation active : créez d’abord une affectation.</p>
          )}
        </form>
      )}
      {sessions.length === 0 ? (
        <div className={styles.empty}>Aucune séance datée pour le moment.</div>
      ) : (
        <ul className={styles.moduleList}>
          {sessions.map((session) => (
            <li key={session.id} className={styles.listRow}>
              <span>
                <strong>{when(session.starts_at)}</strong> → {when(session.ends_at)}
                {session.room ? ` · Salle ${session.room}` : ""}
                {session.recurrence_key
                  ? ` · Récurrence, occurrence ${(session.recurrence_index ?? 0) + 1}`
                  : ""}
                {session.status === "cancelled"
                  ? ` · Annulée (${session.cancel_reason ?? "motif non renseigné"})`
                  : ""}
              </span>
              {canManage && session.status === "scheduled" && (
                <button
                  type="button"
                  className={styles.buttonSecondary}
                  disabled={busy}
                  onClick={() => cancel(session)}
                >
                  Annuler
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

type Role = "director" | "admin" | "accountant" | "registrar" | "teacher" | "admissions";
type ActorRole = "dev" | "director" | "admin";
type Member = {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  role: Role;
  status: "active" | "suspended";
  teacher_id: string | null;
  created_at: string;
  last_sign_in_at: string | null;
};
type Teacher = { id: string; nom: string; prenom: string | null };

const ROLE_LABEL: Record<Role, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur");
  return body as T;
}

function labelError(code: string): string {
  const labels: Record<string, string> = {
    equipe_indisponible: "Impossible de charger l'équipe.",
    invitation_impossible: "L'invitation n'a pas pu être envoyée.",
    affectation_impossible_invitation_envoyee: "L'invitation e-mail a été envoyée, mais l'affectation à l'établissement a échoué. N'invite pas à nouveau cette adresse : vérifie le compte dans Supabase Auth et contacte le support technique.",
    role_non_enregistre_compte_invite_sans_acces: "Le compte a été créé, mais son rôle n'a pas été enregistré. Aucun accès n'a été accordé ; une intervention technique est nécessaire.",
    compte_existant: "Un compte existe déjà pour cette adresse.",
    compte_deja_rattache: "Ce compte est déjà rattaché à un établissement.",
    enseignant_invalide: "La fiche enseignant sélectionnée n'est pas valide.",
    role_non_autorise: "Tu ne peux pas attribuer ce rôle.",
    dernier_directeur_protege: "Il faut conserver au moins un directeur actif.",
    modification_propre_compte_interdite: "Tu ne peux pas modifier ton propre accès ici.",
    url_retour_auth_non_configuree: "L'URL de finalisation des invitations n'est pas configurée.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
    association_enseignant_requise: "Associe une fiche enseignant avant de donner le rôle Enseignant.",
    gestion_directeur_reservee_dev: "Seul le Super Admin peut modifier le compte Directeur.",
    gestion_admin_reservee_direction: "Un administrateur ne peut pas modifier un autre administrateur.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie les champs et réessaie.";
}

export default function TeamManager({ slug, actorRole }: { slug: string; actorRole: ActorRole }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Role>("accountant");
  const [teacherId, setTeacherId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");

  const filteredMembers = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    return members.filter((member) => {
      const matchesText = !term || [
        member.full_name,
        member.email,
        ROLE_LABEL[member.role],
      ].some((value) => value.toLocaleLowerCase("fr").includes(term));
      const matchesStatus = statusFilter === "all" || member.status === statusFilter;
      return matchesText && matchesStatus;
    });
  }, [members, query, statusFilter]);

  const roles: Role[] = actorRole === "dev"
    ? ["director", "admin", "accountant", "registrar", "teacher", "admissions"]
    : actorRole === "director"
      ? ["admin", "accountant", "registrar", "teacher", "admissions"]
      : ["accountant", "registrar", "teacher", "admissions"];

  const load = useCallback(async () => {
    setError("");
    try {
      const result = await readJson<{ members: Member[]; teachers: Teacher[]; current_user_id: string }>(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/members`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setMembers(result.members);
      setTeachers(result.teachers);
      setCurrentUserId(result.current_user_id);
    } catch (cause) {
      setError(labelError(cause instanceof Error ? cause.message : "equipe_indisponible"));
    }
  }, [slug]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/members`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          full_name: fullName,
          role,
          teacher_id: role === "teacher" ? teacherId : null,
        }),
      }));
      setEmail("");
      setFullName("");
      setRole("accountant");
      setTeacherId("");
      setNotice("Invitation envoyée. La personne devra définir son mot de passe pour activer son accès.");
      await load();
    } catch (cause) {
      setError(labelError(cause instanceof Error ? cause.message : "invitation_impossible"));
    } finally {
      setBusy(false);
    }
  }

  async function update(member: Member, change: { role?: Role; status?: "active" | "suspended"; teacher_id?: string | null }) {
    setError("");
    setNotice("");
    try {
      await readJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/members/${encodeURIComponent(member.user_id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      }));
      setNotice("Accès mis à jour.");
      await load();
    } catch (cause) {
      setError(labelError(cause instanceof Error ? cause.message : "mise_a_jour_membre_impossible"));
    }
  }

  return (
    <section className={styles.manager}>
      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Inviter un membre</h2>
        <form onSubmit={invite}>
          <div className={styles.formGrid}>
            <label className={styles.field}>Nom complet *
              <input className={styles.input} required minLength={2} maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} />
            </label>
            <label className={styles.field}>Adresse e-mail *
              <input className={styles.input} required type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label className={styles.field}>Rôle
              <select className={styles.select} value={role} onChange={(event) => setRole(event.target.value as Role)}>
                {roles.map((value) => <option key={value} value={value}>{ROLE_LABEL[value]}</option>)}
              </select>
            </label>
            {role === "teacher" ? (
              <label className={styles.field}>Fiche enseignant *
                <select className={styles.select} required value={teacherId} onChange={(event) => setTeacherId(event.target.value)}>
                  <option value="">Choisir une fiche</option>
                  {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.prenom ? `${teacher.prenom} ${teacher.nom}` : teacher.nom}</option>)}
                </select>
              </label>
            ) : null}
          </div>
          <div className={styles.actions} style={{ marginTop: 12 }}>
            <button className={styles.button} type="submit" disabled={busy || (role === "teacher" && !teacherId)}>
              {busy ? "Envoi…" : "Envoyer l'invitation"}
            </button>
          </div>
        </form>
      </div>

      <div className={styles.pagination}>
        <div>
          <h2 className={styles.panelTitle}>Membres de l&apos;établissement</h2>
          <p className={styles.hint}>{members.length} membre(s) · {members.filter((member) => member.status === "active").length} actif(s) · {members.filter((member) => member.status === "suspended").length} suspendu(s).</p>
        </div>
        <button className={styles.buttonSecondary} type="button" onClick={() => void load()}>Actualiser</button>
      </div>
      <div className={styles.toolbar}>
        <label className={styles.field}>
          Rechercher
          <input className={styles.input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom, e-mail ou rôle" />
        </label>
        <label className={styles.field}>
          Statut
          <select className={styles.select} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | "active" | "suspended")}>
            <option value="all">Tous les statuts</option>
            <option value="active">Actifs</option>
            <option value="suspended">Suspendus</option>
          </select>
        </label>
        <span className={styles.muted}>{filteredMembers.length} résultat(s)</span>
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead><tr><th>Utilisateur</th><th>Rôle</th><th>Enseignant associé</th><th>État</th><th>Dernière connexion</th><th>Action</th></tr></thead>
          <tbody>
            {filteredMembers.map((member) => {
              const isProtected = member.user_id === currentUserId || (actorRole !== "dev" && (
                member.role === "director" || (actorRole === "admin" && member.role === "admin")
              ));
              return (
              <tr key={member.id}>
                <td><span className={styles.name}>{member.full_name || member.email}</span><br /><span className={styles.muted}>{member.email}</span></td>
                <td>
                  <select className={styles.select} value={member.role} onChange={(event) => void update(member, { role: event.target.value as Role })} disabled={isProtected}>
                    {roles.includes(member.role) ? null : <option value={member.role}>{ROLE_LABEL[member.role]}</option>}
                    {roles.map((value) => <option key={value} value={value} disabled={value === "teacher" && member.role !== "teacher"}>{ROLE_LABEL[value]}</option>)}
                  </select>
                </td>
                <td>
                  {member.role === "teacher" ? (
                    <select className={styles.select} value={member.teacher_id ?? ""} disabled={isProtected} onChange={(event) => void update(member, { teacher_id: event.target.value || null })}>
                      <option value="">Non associé</option>
                      {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.prenom ? `${teacher.prenom} ${teacher.nom}` : teacher.nom}</option>)}
                    </select>
                  ) : roles.includes("teacher") && !isProtected ? (
                    <select className={styles.select} defaultValue="" aria-label={`Associer ${member.email} comme enseignant`} onChange={(event) => {
                      if (event.target.value) void update(member, { role: "teacher", teacher_id: event.target.value });
                    }}>
                      <option value="">Affecter comme enseignant…</option>
                      {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.prenom ? `${teacher.prenom} ${teacher.nom}` : teacher.nom}</option>)}
                    </select>
                  ) : "—"}
                </td>
                <td><span className={member.status === "active" ? styles.statusSuccess : styles.statusDanger}>{member.status === "active" ? "Actif" : "Suspendu"}</span></td>
                <td>{member.last_sign_in_at ? new Date(member.last_sign_in_at).toLocaleString("fr-FR", { timeZone: "Africa/Conakry" }) : "Jamais"}</td>
                <td>
                  <button className={styles.buttonSecondary} type="button" disabled={isProtected} onClick={() => void update(member, { status: member.status === "active" ? "suspended" : "active" })}>
                    {member.status === "active" ? "Suspendre" : "Réactiver"}
                  </button>
                </td>
              </tr>
              );
            })}
            {!filteredMembers.length ? <tr><td colSpan={6} className={styles.empty}>{members.length ? "Aucun membre ne correspond à cette sélection." : "Aucun membre rattaché à cet établissement."}</td></tr> : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

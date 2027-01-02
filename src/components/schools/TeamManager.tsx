"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type CSSProperties } from "react";
import styles from "@/components/schools/SchoolWorkspace.module.css";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";

type Role = "director" | "admin" | "accountant" | "registrar" | "teacher" | "admissions" | "attendance_agent";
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
  attendance_agent: "Agent de pointage",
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
    role_non_autorise: "Vous ne pouvez pas attribuer ce rôle.",
    dernier_directeur_protege: "Il faut conserver au moins un directeur actif.",
    modification_propre_compte_interdite: "Vous ne pouvez pas modifier votre propre accès ici.",
    url_retour_auth_non_configuree: "L'URL de finalisation des invitations n'est pas configurée.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
    association_enseignant_requise: "Associe une fiche enseignant avant de donner le rôle Enseignant.",
    gestion_directeur_reservee_dev: "Seul le Super Admin peut modifier le compte Directeur.",
    gestion_admin_reservee_direction: "Un administrateur ne peut pas modifier un autre administrateur.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifiez les champs et réessayez.";
}

export default function TeamManager({ slug, actorRole, embedded = false }: { slug: string; actorRole: ActorRole; embedded?: boolean }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Role>("accountant");
  const [teacherId, setTeacherId] = useState("");
  const [busy, setBusy] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");
  const [loading, setLoading] = useState(true);

  const filteredMembers = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    return members.filter((member) => {
      const matchesText = !term || [
        member.full_name,
        member.email,
        ROLE_LABEL[member.role] ?? member.role,
      ].some((value) => value.toLocaleLowerCase("fr").includes(term));
      const matchesStatus = statusFilter === "all" || member.status === statusFilter;
      return matchesText && matchesStatus;
    });
  }, [members, query, statusFilter]);

  const roles: Role[] = actorRole === "dev"
    ? ["director", "admin", "accountant", "registrar", "teacher", "admissions", "attendance_agent"]
    : actorRole === "director"
      ? ["admin", "accountant", "registrar", "teacher", "admissions", "attendance_agent"]
      : ["accountant", "registrar", "teacher", "admissions", "attendance_agent"];

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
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
    } finally {
      setLoading(false);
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
      setShowInvite(false);
      setNotice("Invitation envoyée.");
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
    const snapshot = members;
    setMembers((current) => current.map((entry) => entry.id === member.id ? { ...entry, ...change } : entry));
    try {
      await readJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/members/${encodeURIComponent(member.user_id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      }));
      setNotice("Accès mis à jour.");
    } catch (cause) {
      setMembers(snapshot);
      setError(labelError(cause instanceof Error ? cause.message : "mise_a_jour_membre_impossible"));
    }
  }

  return (
    <section className={styles.manager}>
      <div className={styles.pageHeader}>
        <div className={styles.pageIntro}>
          {embedded ? null : <h2 className={styles.title}>Équipe</h2>}
          <p className={styles.lead}>{members.length} membre{members.length > 1 ? "s" : ""}</p>
        </div>
        <div className={styles.headerActions}><ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", onSelect: () => void load() }]} /><button className={styles.button} type="button" onClick={() => setShowInvite(true)}>+ Inviter</button></div>
      </div>
      <Modal isOpen={showInvite} onClose={() => setShowInvite(false)} title="Inviter un membre" size="md">
        <form onSubmit={invite} className={styles.manager}>
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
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
            <button className={styles.buttonSecondary} type="button" onClick={() => setShowInvite(false)}>Annuler</button>
            <button className={styles.button} type="submit" disabled={busy || (role === "teacher" && !teacherId)}>
              {busy ? "Envoi…" : "Inviter"}
            </button>
          </div>
        </form>
      </Modal>

      <div className={styles.toolbar}>
        <label className={styles.searchBar}>
          <input className={styles.input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un membre…" aria-label="Rechercher un membre" />
        </label>
        <button className={styles.buttonSecondary} type="button" aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>Filtres</button>
        {showFilters ? (
          <label className={styles.field}>Statut
            <select className={styles.select} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | "active" | "suspended")}>
              <option value="all">Tous les statuts</option>
              <option value="active">Actifs</option>
              <option value="suspended">Suspendus</option>
            </select>
          </label>
        ) : null}
      </div>
      {error && !showInvite ? (
        <div className={styles.noticeRow}>
          <p className={styles.error} role="alert">{error}</p>
          <button type="button" className={styles.buttonSecondary} onClick={() => void load()}>Réessayer</button>
        </div>
      ) : null}
      {notice ? <p className={styles.success} role="status">{notice}</p> : null}

      <div className={styles.panel}><div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead><tr><th>Utilisateur</th><th>Rôle</th><th>Enseignant associé</th><th>État</th><th>Dernière connexion</th><th>Action</th></tr></thead>
          <tbody>
            {filteredMembers.map((member, index) => {
              const isProtected = member.user_id === currentUserId || (actorRole !== "dev" && (
                member.role === "director" || (actorRole === "admin" && member.role === "admin")
              ));
              return (
              <tr key={member.id} className="u-cascade-row" style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
                <td><span className={styles.name}>{member.full_name || member.email}</span><br /><span className={styles.muted}>{member.email}</span></td>
                <td>
                  <select className={styles.select} value={member.role} onChange={(event) => void update(member, { role: event.target.value as Role })} disabled={isProtected}>
                    {roles.includes(member.role) ? null : <option value={member.role}>{ROLE_LABEL[member.role] ?? member.role}</option>}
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
                  {isProtected ? "—" : (
                    <ActionMenu
                      label={"Actions pour " + (member.full_name || member.email)}
                      items={[{ label: member.status === "active" ? "Suspendre l'accès" : "Réactiver l'accès", danger: member.status === "active", onSelect: () => void update(member, { status: member.status === "active" ? "suspended" : "active" }) }]}
                    />
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {loading && !members.length ? (
        <div className={styles.skeletonList} role="status" aria-label="Chargement de l'équipe">
          {[0, 1, 2].map((row) => (
            <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
          ))}
        </div>
      ) : null}
      {!loading && !filteredMembers.length ? (
        <EmptyState
          title={members.length ? "Aucun résultat" : "Aucun membre"}
          description={members.length ? "Essayez un autre nom ou retirez les filtres." : "Invitez le premier membre de l'équipe."}
          action={members.length ? undefined : <button className={styles.button} type="button" onClick={() => setShowInvite(true)}>+ Inviter</button>}
        />
      ) : null}
      </div>
    </section>
  );
}

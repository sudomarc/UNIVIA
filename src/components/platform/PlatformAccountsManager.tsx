
"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import styles from "./PlatformConsole.module.css";
import { ConfirmModal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ActionMenu } from "@/components/ui/ActionMenu";

type PlatformAccount = {
  user_id: string;
  email: string;
  full_name: string;
  email_confirmed_at: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  school_id: string;
  school_name: string;
  school_slug: string;
  school_status: string;
  role: string;
  membership_status: "active" | "suspended";
};

type StatusFilter = "all" | "active" | "suspended";
type RoleFilter = "all" | "director" | "admin" | "accountant" | "registrar" | "teacher" | "admissions";

const ROLE_LABEL: Record<string, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
};

const ERROR_LABEL: Record<string, string> = {
  session_invalide: "La session a expiré. Reconnectez-vous.",
  role_dev_requis: "Cette rubrique est réservée au Super Administrateur.",
  comptes_indisponibles: "Impossible de charger les comptes des établissements.",
  identifiant_invalide: "Identifiant de compte invalide.",
  compte_ecole_introuvable: "Ce compte n’est plus rattaché à un établissement.",
  nom_invalide: "Le nom doit contenir entre 2 et 100 caractères.",
  mot_de_passe_invalide: "Le nouveau mot de passe doit contenir 12 caractères minimum et 72 octets UTF-8 maximum.",
  mise_a_jour_compte_impossible: "La mise à jour du compte a échoué.",
  configuration_admin_indisponible: "Le service d’administration est momentanément indisponible.",
  trop_de_requetes: "Trop de modifications. Réessayez dans une minute.",
  champs_non_autorises: "La modification demandée n’est pas autorisée.",
  aucune_modification: "Aucune modification à enregistrer.",
  statut_invalide: "Le statut demandé n’est pas valide.",
  dernier_directeur_protege: "Le dernier directeur actif de cet établissement ne peut pas être suspendu.",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((body as { error?: string }).error ?? "configuration_admin_indisponible");
  }
  return body as T;
}

function dateLabel(value: string | null): string {
  if (!value) return "Jamais";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function PlatformAccountsManager() {
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCount, setVisibleCount] = useState(25);
  const [confirmStatus, setConfirmStatus] = useState<PlatformAccount | null>(null);
  const [confirmPasswordFor, setConfirmPasswordFor] = useState<PlatformAccount | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState("");
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestVersion.current;
    setLoading(true);
    setError("");
    try {
      const result = await readJson<{ accounts: PlatformAccount[] }>(
        await fetch("/api/platform/accounts", {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      if (requestId === requestVersion.current) setAccounts(result.accounts);
    } catch (cause) {
      if (requestId === requestVersion.current) {
        const code = cause instanceof Error ? cause.message : "comptes_indisponibles";
        setError(ERROR_LABEL[code] ?? "Impossible de charger les comptes.");
      }
    } finally {
      if (requestId === requestVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    return accounts.filter((account) => {
      const textMatches = !term || [
        account.email,
        account.full_name,
        account.school_name,
        account.school_slug,
        ROLE_LABEL[account.role] ?? account.role,
      ].some((value) => value.toLocaleLowerCase("fr").includes(term));
      const roleMatches = roleFilter === "all" || account.role === roleFilter;
      const statusMatches = statusFilter === "all" || account.membership_status === statusFilter;
      return textMatches && roleMatches && statusMatches;
    });
  }, [accounts, query, roleFilter, statusFilter]);

  const activeCount = accounts.filter((account) => account.membership_status === "active").length;
  const suspendedCount = accounts.length - activeCount;

  function openEditor(account: PlatformAccount) {
    setEditingId(account.user_id);
    setFullName(account.full_name);
    setPassword("");
    setConfirmPassword("");
    setRowError("");
    setNotice("");
  }

  async function saveAccount(event: FormEvent<HTMLFormElement> | null, account: PlatformAccount) {
    event?.preventDefault();
    setRowError("");
    setNotice("");

    if (password && password !== confirmPassword) {
      setRowError("Les deux mots de passe ne correspondent pas.");
      return;
    }
    if (password && (
      password.trim().length < 12 ||
      new TextEncoder().encode(password).length > 72
    )) {
      setRowError("mot_de_passe_invalide");
      return;
    }

    const payload: { full_name?: string; password?: string } = {};
    if (fullName.trim() !== account.full_name.trim()) payload.full_name = fullName.trim();
    if (password) payload.password = password;
    if (Object.keys(payload).length === 0) {
      setRowError("aucune_modification");
      return;
    }
    if (password && confirmPasswordFor?.user_id !== account.user_id) {
      setConfirmPasswordFor(account);
      return;
    }
    setConfirmPasswordFor(null);

    setSaving(true);
    try {
      const result = await readJson<{ password_updated: boolean; audit_warning: boolean }>(
        await fetch("/api/platform/accounts/" + encodeURIComponent(account.user_id), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      setEditingId(null);
      setPassword("");
      setConfirmPassword("");
      setNotice(result.audit_warning
        ? "Compte modifié, mais le journal d’audit n’a pas pu enregistrer l’opération."
        : result.password_updated
          ? "Mot de passe remplacé. Communiquez-le au titulaire par un canal sûr."
          : "Nom du compte mis à jour.");
      await load();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "configuration_admin_indisponible";
      setRowError(ERROR_LABEL[code] ?? "La modification du compte a échoué.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(account: PlatformAccount) {
    const nextStatus = account.membership_status === "active" ? "suspended" : "active";
    setConfirmStatus(null);
    setError("");
    setNotice("");
    setStatusBusyId(account.user_id);
    const snapshot = accounts;
    setAccounts((current) => current.map((entry) => entry.user_id === account.user_id ? { ...entry, membership_status: nextStatus } : entry));
    try {
      const result = await readJson<{ audit_warning?: boolean }>(
        await fetch("/api/platform/accounts/" + encodeURIComponent(account.user_id), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        })
      );
      setNotice(result.audit_warning
        ? "Statut modifié (journal d’audit indisponible)."
        : nextStatus === "suspended" ? "Compte suspendu." : "Compte réactivé.");
    } catch (cause) {
      setAccounts(snapshot);
      const code = cause instanceof Error ? cause.message : "configuration_admin_indisponible";
      setError(ERROR_LABEL[code] ?? "Le changement de statut a échoué.");
    } finally {
      setStatusBusyId(null);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>Comptes</h1>
          <p className={styles.lead}>{accounts.length} compte{accounts.length > 1 ? "s" : ""} d’établissement</p>
        </div>
        <div className={styles.headerActions}>
          <ActionMenu label="Plus d'actions" items={[{ label: "Actualiser", disabled: loading, onSelect: () => void load() }]} />
        </div>
      </header>

      <section className={styles.metrics} aria-label="Indicateurs des comptes">
        <article className={styles.metric}>
          <div className={styles.metricLabel}>Actifs</div>
          <div className={styles.metricValue}>{loading || error ? "—" : activeCount}</div>
        </article>
        <article className={styles.metric}>
          <div className={styles.metricLabel}>Suspendus</div>
          <div className={styles.metricValue}>{loading || error ? "—" : suspendedCount}</div>
        </article>
      </section>

      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {rowError ? <p className={styles.error} role="alert">{ERROR_LABEL[rowError] ?? rowError}</p> : null}

      <div className={styles.toolbar}>
        <label className={styles.searchBar}>
          <input className={styles.input} type="search" value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(25); }} placeholder="Rechercher un compte…" aria-label="Rechercher un nom, un e-mail ou un établissement" />
        </label>
        <button type="button" className={styles.buttonSecondary} aria-expanded={showFilters} onClick={() => setShowFilters((value) => !value)}>Filtres</button>
        {showFilters ? (
          <>
            <label className={styles.field}>
              Rôle
              <select className={styles.select} value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as RoleFilter)}>
                <option value="all">Tous les rôles</option>
                <option value="director">Directeur</option>
                <option value="admin">Administrateur</option>
                <option value="accountant">Comptable</option>
                <option value="registrar">Responsable scolarité</option>
                <option value="teacher">Enseignant</option>
                <option value="admissions">Admissions</option>
              </select>
            </label>
            <label className={styles.field}>
              État
              <select className={styles.select} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
                <option value="all">Tous les états</option>
                <option value="active">Actif</option>
                <option value="suspended">Suspendu</option>
              </select>
            </label>
          </>
        ) : null}
      </div>

      <section className={styles.panel}>
        {loading && !accounts.length ? (
          <div className={styles.skeletonList} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={styles.skeletonRow}><span className={styles.skeletonAvatar} /><span className={styles.skeletonLine} /><span className={styles.skeletonLineShort} /></div>
            ))}
          </div>
        ) : null}
        {!loading && !error && filtered.length === 0 ? (
          <EmptyState title={accounts.length ? "Aucun résultat" : "Aucun compte"} description={accounts.length ? "Essayez un autre terme ou retirez les filtres." : undefined} />
        ) : null}

        {filtered.length > 0 ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Compte</th>
                  <th>Établissement</th>
                  <th>Rôle</th>
                  <th>Accès</th>
                  <th>Dernière connexion</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, visibleCount).map((account) => (
                  <Fragment key={account.user_id}>
                    <tr>
                      <td>
                        <div className={styles.primaryText}>{account.full_name || "Nom non renseigné"}</div>
                        <div className={styles.secondaryText}>{account.email}</div>
                        <div className={styles.secondaryText}>{account.email_confirmed_at ? "E-mail confirmé" : "E-mail non confirmé"}</div>
                      </td>
                      <td>
                        <div className={styles.primaryText}>{account.school_name}</div>
                        <div className={styles.secondaryText}>/{account.school_slug}{account.school_status !== "active" ? " · Établissement désactivé" : ""}</div>
                      </td>
                      <td>{ROLE_LABEL[account.role] ?? account.role}</td>
                      <td>
                        <span className={account.membership_status === "active" ? styles.status + " " + styles.statusActive : styles.status + " " + styles.statusSuspended}>
                          {account.membership_status === "active" ? "Actif" : "Suspendu"}
                        </span>
                      </td>
                      <td>{dateLabel(account.last_sign_in_at)}</td>
                      <td>
                        <ActionMenu
                          label={"Actions pour " + (account.full_name || account.email)}
                          items={[
                            { label: editingId === account.user_id ? "Fermer l'édition" : "Modifier…", onSelect: () => openEditor(account) },
                            { label: account.membership_status === "active" ? "Suspendre…" : "Réactiver…", danger: account.membership_status === "active", disabled: statusBusyId !== null, onSelect: () => setConfirmStatus(account) },
                          ]}
                        />
                      </td>
                    </tr>
                    {editingId === account.user_id ? (
                      <tr>
                        <td colSpan={6}>
                          <form className={styles.editor} onSubmit={(event) => void saveAccount(event, account)}>
                            <div className={styles.editorGrid}>
                              <label className={styles.field}>
                                Nom affiché
                                <input className={styles.input} value={fullName} onChange={(event) => setFullName(event.target.value)} minLength={2} maxLength={100} />
                              </label>
                              <label className={styles.field}>
                                Nouveau mot de passe
                                <input className={styles.input} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} placeholder="Laisser vide pour conserver" />
                              </label>
                              <label className={styles.field}>
                                Confirmer le nouveau mot de passe
                                <input className={styles.input} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={12} placeholder="Répéter le nouveau mot de passe" />
                              </label>
                            </div>
                            <p className={styles.muted}>E-mail et rôle inchangés. Mot de passe : 12 caractères minimum.</p>
                            {rowError ? <p className={styles.error} role="alert">{ERROR_LABEL[rowError] ?? rowError}</p> : null}
                            <div className={styles.actions}>
                              <button className={styles.button} type="submit" disabled={saving || (password !== "" && password !== confirmPassword)}>
                                {saving ? "Enregistrement…" : "Enregistrer"}
                              </button>
                              <button className={styles.buttonSecondary} type="button" disabled={saving} onClick={() => {
                                setEditingId(null);
                                setPassword("");
                                setConfirmPassword("");
                                setRowError("");
                              }}>Annuler</button>
                            </div>
                          </form>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
      {filtered.length > visibleCount ? (
        <div className={styles.pagination}>
          <span className={styles.hint}>{visibleCount} sur {filtered.length}</span>
          <button type="button" className={styles.buttonSecondary} onClick={() => setVisibleCount((value) => value + 25)}>Afficher plus</button>
        </div>
      ) : null}
      <ConfirmModal
        isOpen={confirmStatus !== null}
        onClose={() => setConfirmStatus(null)}
        onConfirm={() => { if (confirmStatus) void changeStatus(confirmStatus); }}
        title={confirmStatus?.membership_status === "active" ? "Suspendre le compte" : "Réactiver le compte"}
        message={confirmStatus ? `${confirmStatus.email} · ${confirmStatus.school_name}` : ""}
        confirmLabel={confirmStatus?.membership_status === "active" ? "Suspendre" : "Réactiver"}
        variant={confirmStatus?.membership_status === "active" ? "danger" : "primary"}
        confirmLoading={statusBusyId !== null}
      />
      <ConfirmModal
        isOpen={confirmPasswordFor !== null}
        onClose={() => setConfirmPasswordFor(null)}
        onConfirm={() => {
          const account = confirmPasswordFor;
          if (account) void saveAccount(null, account);
        }}
        title="Remplacer le mot de passe"
        message={confirmPasswordFor ? `Le mot de passe actuel de ${confirmPasswordFor.email} ne sera plus valable.` : ""}
        confirmLabel="Remplacer"
        variant="danger"
        confirmLoading={saving}
      />
    </div>
  );
}

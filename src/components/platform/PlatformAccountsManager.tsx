"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "@/components/dashboard/Management.module.css";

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

const ROLE_LABEL: Record<string, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
};

const ERROR_LABEL: Record<string, string> = {
  session_invalide: "La session a expiré. Reconnecte-toi.",
  role_dev_requis: "Cette rubrique est réservée au Super Admin.",
  comptes_indisponibles: "Impossible de charger les comptes des établissements.",
  identifiant_invalide: "Identifiant de compte invalide.",
  compte_ecole_introuvable: "Ce compte n’est plus rattaché à un établissement.",
  nom_invalide: "Le nom doit contenir entre 2 et 100 caractères.",
  mot_de_passe_invalide: "Le nouveau mot de passe doit contenir au moins 12 caractères (72 maximum).",
  mise_a_jour_compte_impossible: "La mise à jour du compte a échoué.",
  configuration_admin_indisponible: "Le service d’administration est momentanément indisponible.",
  trop_de_requetes: "Trop de modifications. Réessaie dans une minute.",
  champs_non_autorises: "La modification demandée n’est pas autorisée.",
  aucune_modification: "Aucune modification à enregistrer.",
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = (body as { error?: string }).error ?? "configuration_admin_indisponible";
    throw new Error(code);
  }
  return body as T;
}

function dateLabel(value: string | null): string {
  if (!value) return "Jamais";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function AccountCard({ account, onUpdated }: {
  account: PlatformAccount;
  onUpdated: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(account.full_name);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password && password !== confirmPassword) {
      setError("Les deux mots de passe ne correspondent pas.");
      return;
    }
    if (password && (password.trim().length < 12 || password.length > 72)) {
      setError(ERROR_LABEL.mot_de_passe_invalide);
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    const payload: { full_name?: string; password?: string } = {};
    if (fullName.trim() && fullName.trim() !== account.full_name.trim()) {
      payload.full_name = fullName.trim();
    }
    if (password) payload.password = password;
    if (Object.keys(payload).length === 0) {
      setError("Aucune modification à enregistrer.");
      setBusy(false);
      return;
    }

    try {
      const result = await readJson<{ password_updated: boolean; audit_warning: boolean }>(
        await fetch("/api/platform/accounts/" + encodeURIComponent(account.user_id), {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      setPassword("");
      setConfirmPassword("");
      setEditing(false);
      setNotice(result.audit_warning
        ? "Compte modifié, mais l’enregistrement de l’audit a échoué. Vérifie le journal."
        : result.password_updated
          ? "Compte mis à jour. Le nouveau mot de passe est actif ; communique-le au titulaire par un canal sûr."
          : "Nom du compte mis à jour.");
      await onUpdated();
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "configuration_admin_indisponible";
      setError(ERROR_LABEL[code] ?? "La modification du compte a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={styles.panel} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ minWidth: 220 }}>
          <strong className={styles.name}>{account.full_name || "Nom non renseigné"}</strong>
          <p style={{ margin: "4px 0", color: "#53657a", fontSize: 13 }}>{account.email}</p>
          <p style={{ margin: "4px 0", color: "#718096", fontSize: 12 }}>
            {account.school_name} · {ROLE_LABEL[account.role] ?? account.role} · {account.membership_status === "active" ? "Accès actif" : "Accès suspendu"}
          </p>
          <p style={{ margin: "4px 0", color: "#718096", fontSize: 12 }}>
            {account.email_confirmed_at ? "E-mail confirmé" : "E-mail non confirmé"} · Dernière connexion : {dateLabel(account.last_sign_in_at)}
          </p>
        </div>
        <button type="button" className={styles.buttonSecondary} onClick={() => {
          setEditing((value) => !value);
          setError("");
          setNotice("");
          setFullName(account.full_name);
        }}>
          {editing ? "Fermer" : "Modifier le compte"}
        </button>
      </div>

      {notice ? <p className={styles.success} role="status">{notice}</p> : null}
      {error ? <p className={styles.error} role="alert">{ERROR_LABEL[error] ?? error}</p> : null}

      {editing ? (
        <form onSubmit={save}>
          <div className={styles.formGrid}>
            <label className={styles.field}>
              Nom affiché (facultatif pour une réinitialisation seule)
              <input className={styles.input} value={fullName} onChange={(event) => setFullName(event.target.value)} required minLength={2} maxLength={100} />
            </label>
            <label className={styles.field}>
              Nouveau mot de passe
              <input className={styles.input} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={72} placeholder="Laisser vide pour ne pas changer" />
            </label>
            <label className={styles.field}>
              Confirmer le nouveau mot de passe
              <input className={styles.input} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={12} maxLength={72} placeholder="Répéter le nouveau mot de passe" />
            </label>
          </div>
          <p className={styles.hint} style={{ marginTop: 10 }}>
            L’adresse e-mail est l’identifiant de connexion et reste inchangée ici. Le mot de passe actuel n’est jamais affiché : tu peux uniquement le remplacer. Minimum 12 caractères.
          </p>
          <div className={styles.actions} style={{ marginTop: 12 }}>
            <button className={styles.button} type="submit" disabled={busy || Boolean(fullName.trim() && fullName.trim().length < 2) || Boolean(password && password !== confirmPassword) || (!password && (fullName.trim().length < 2 || fullName.trim() === account.full_name.trim()))}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </button>
            <button className={styles.buttonSecondary} type="button" disabled={busy} onClick={() => {
              setEditing(false);
              setPassword("");
              setConfirmPassword("");
              setError("");
            }}>Annuler</button>
          </div>
        </form>
      ) : null}
    </article>
  );
}

export default function PlatformAccountsManager() {
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const result = await readJson<{ accounts: PlatformAccount[] }>(
        await fetch("/api/platform/accounts", {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setAccounts(result.accounts);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "comptes_indisponibles";
      setError(ERROR_LABEL[code] ?? "Impossible de charger les comptes.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("fr");
    if (!term) return accounts;
    return accounts.filter((account) =>
      [account.email, account.full_name, account.school_name, account.school_slug, ROLE_LABEL[account.role] ?? account.role]
        .some((value) => value.toLocaleLowerCase("fr").includes(term))
    );
  }, [accounts, query]);

  const activeCount = accounts.filter((account) => account.membership_status === "active").length;
  const suspendedCount = accounts.length - activeCount;

  return (
    <section className={styles.manager}>
      <div className={styles.formGrid}>
        <article className={styles.panel}>
          <p className={styles.muted} style={{ margin: 0 }}>Comptes d’établissement</p>
          <strong style={{ display: "block", marginTop: 6, color: "#17365d", fontSize: 28 }}>{accounts.length}</strong>
        </article>
        <article className={styles.panel}>
          <p className={styles.muted} style={{ margin: 0 }}>Accès actifs</p>
          <strong style={{ display: "block", marginTop: 6, color: "#176344", fontSize: 28 }}>{activeCount}</strong>
        </article>
        <article className={styles.panel}>
          <p className={styles.muted} style={{ margin: 0 }}>Accès suspendus</p>
          <strong style={{ display: "block", marginTop: 6, color: "#8a5718", fontSize: 28 }}>{suspendedCount}</strong>
        </article>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.field}>
          Rechercher un compte, un e-mail ou un établissement
          <input className={styles.input} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex. admin@ucao.edu" />
        </label>
        <button type="button" className={styles.buttonSecondary} onClick={() => void load()} disabled={loading}>Actualiser</button>
      </div>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {loading ? <p className={styles.empty}>Chargement des comptes…</p> : null}
      {!loading && filtered.length === 0 ? <p className={styles.empty}>{accounts.length ? "Aucun résultat pour cette recherche." : "Aucun compte d’établissement trouvé."}</p> : null}
      <div style={{ display: "grid", gap: 12 }}>
        {filtered.map((account) => (
          <AccountCard key={account.user_id} account={account} onUpdated={load} />
        ))}
      </div>
    </section>
  );
}

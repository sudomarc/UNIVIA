"use client";

/**
 * Briques partagées du hub Paramètres et de Mon compte (2026-12-30) :
 * lignes réglage (valeur actuelle, tap = feuille), feuille mot de passe,
 * préférences de notification et libellés lisibles (jamais de codes
 * techniques en face de l'utilisateur).
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Modal } from "@/components/ui/Modal";
import workspaceStyles from "@/components/schools/SchoolWorkspace.module.css";
import styles from "./SettingsHub.module.css";
import type { SchoolRole } from "@/lib/school-permissions";

export const ROLE_LABEL: Record<SchoolRole, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
  attendance_agent: "Agent de pointage",
};

/** Libellés lisibles des langues supportées (défaut Guinée : français). */
export const LOCALE_LABEL: Record<string, string> = {
  "fr-FR": "Français",
  "fr-SN": "Français (Sénégal)",
  "fr-CI": "Français (Côte d’Ivoire)",
  "fr-ML": "Français (Mali)",
  "fr-BF": "Français (Burkina Faso)",
  "fr-NE": "Français (Niger)",
  "fr-TG": "Français (Togo)",
  "fr-BJ": "Français (Bénin)",
  "en-US": "English (États-Unis)",
};

export const TIMEZONE_LABEL: Record<string, string> = {
  "Africa/Conakry": "Conakry (Guinée)",
  "Africa/Dakar": "Dakar (Sénégal)",
  "Africa/Abidjan": "Abidjan (Côte d’Ivoire)",
  "Africa/Bamako": "Bamako (Mali)",
  "Africa/Nouakchott": "Nouakchott (Mauritanie)",
  "Africa/Ouagadougou": "Ouagadougou (Burkina Faso)",
  "Africa/Niamey": "Niamey (Niger)",
  "Africa/Lome": "Lomé (Togo)",
  "Africa/Porto-Novo": "Porto-Novo (Bénin)",
  "Europe/Paris": "Paris (France)",
  UTC: "Heure universelle (UTC)",
};

export const CURRENCY_LABEL: Record<string, string> = {
  GNF: "Franc guinéen (FG)",
  XOF: "Franc CFA BCEAO (CFA)",
  XAF: "Franc CFA BEAC (FCFA)",
  EUR: "Euro (€)",
  USD: "Dollar US ($)",
};

export function localeLabel(locale: string | null | undefined): string {
  if (!locale) return "Français";
  return LOCALE_LABEL[locale] ?? "Français";
}

export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Conakry",
  }).format(date);
}

export function formatDayTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Conakry",
  }).format(date);
}


/** Icônes sobres des réglages (trait fin, style système). */
export type SettingsIconName =
  | "building" | "calendar" | "people" | "licence" | "data" | "bell"
  | "lock" | "globe" | "server" | "mail" | "phone" | "pin" | "link"
  | "image" | "shield" | "export" | "import" | "clock" | "user" | "search";

const ICON_PATHS: Record<SettingsIconName, ReactNode> = {
  building: <><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M16 9h3a1 1 0 0 1 1 1v11"/><path d="M2 21h20"/><path d="M8 7h2m-2 4h2m-2 4h2m4-8h0m0 4h0m0 4h0"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/></>,
  people: <><circle cx="9" cy="8" r="3.5"/><path d="M3 20c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.6M18.5 15.4c1.4.7 2.3 2.1 2.6 4.1"/></>,
  licence: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
  data: <><ellipse cx="12" cy="5.5" rx="7" ry="2.8"/><path d="M5 5.5v13c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-13"/><path d="M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/></>,
  bell: <><path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></>,
  globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z"/></>,
  server: <><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>,
  pin: <><path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z"/><circle cx="12" cy="10" r="2.6"/></>,
  link: <><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-5 3 3 3-3 5 5"/></>,
  shield: <><path d="M12 3 5 5.8v5.4c0 4.6 3 7.8 7 9.8 4-2 7-5.2 7-9.8V5.8Z"/><path d="m9 11.5 2 2 4-4"/></>,
  export: <><path d="M12 15V4m0 0L8 8m4-4 4 4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></>,
  import: <><path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></>,
  user: <><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-3.8 3.9-6 7.5-6s6.7 2.2 7.5 6"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></>,
};

export function SettingsIcon({ name, className }: { name: SettingsIconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICON_PATHS[name]}
    </svg>
  );
}

/** Une ligne de réglage : libellé, valeur actuelle, chevron si modifiable. */
export function SettingRow({
  label,
  value,
  hint,
  icon,
  onClick,
  href,
  children,
}: {
  label: string;
  value?: ReactNode;
  hint?: string;
  icon?: SettingsIconName;
  onClick?: () => void;
  href?: string;
  children?: ReactNode;
}) {
  const content = (
    <>
      {icon ? (
        <span className={styles.rowIcon} aria-hidden="true">
          <SettingsIcon name={icon} />
        </span>
      ) : null}
      <span className={styles.rowText}>
        <span className={styles.rowLabel}>{label}</span>
        {hint ? <span className={styles.rowHint}>{hint}</span> : null}
      </span>
      {children ?? (value !== undefined ? <span className={styles.rowValue}>{value}</span> : null)}
      {onClick || href ? (
        <svg className={styles.rowChevron} viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 5 7 7-7 7" />
        </svg>
      ) : null}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`${styles.row} ${styles.rowButton}`} onClick={onClick}>
        {content}
      </button>
    );
  }
  if (href) {
    return (
      <a className={`${styles.row} ${styles.rowButton}`} href={href}>
        {content}
      </a>
    );
  }
  return <div className={styles.row}>{content}</div>;
}

/** Section du hub : titre court + carte de lignes. Ancre pour ?section=. */
export function SettingsSection({
  id,
  title,
  hint,
  highlighted,
  children,
}: {
  id: string;
  title: string;
  hint?: string;
  highlighted?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`${styles.section} ${highlighted ? styles.sectionHighlighted : ""}`}
    >
      <div className={styles.sectionHeader}>
        <h2 id={`${id}-title`} className={styles.sectionTitle}>
          {title}
        </h2>
        {hint ? <p className={styles.sectionHint}>{hint}</p> : null}
      </div>
      <div className={styles.card}>{children}</div>
    </section>
  );
}

/** Feuille de changement de mot de passe (tous rôles staff). */
export function PasswordSheet({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = Boolean(currentPassword || newPassword || confirmPassword);

  function close() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError("");
    setNotice("");
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72) {
      setError("Le nouveau mot de passe doit contenir au moins 12 caractères.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("La confirmation ne correspond pas au nouveau mot de passe.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        const labels: Record<string, string> = {
          champs_invalides: "Vérifiez la longueur du nouveau mot de passe et sa confirmation.",
          mot_de_passe_actuel_incorrect: "Le mot de passe actuel est incorrect.",
          mot_de_passe_compromis:
            "Ce mot de passe a déjà été découvert dans une fuite de données publique. Choisissez-en un autre.",
          session_requise: "Votre session a expiré. Reconnectez-vous.",
          session_invalide: "La session n’a pas pu être renouvelée. Reconnectez-vous.",
          modification_mot_de_passe_impossible: "Le changement de mot de passe a échoué.",
          trop_de_requetes: "Trop de tentatives. Réessayez dans une minute.",
        };
        throw new Error(labels[body.error ?? ""] ?? "Le changement de mot de passe a échoué.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Mot de passe modifié.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le changement de mot de passe a échoué.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={close} title="Mot de passe" size="md">
      <form onSubmit={submit} className={styles.sheetForm}>
        <label className={workspaceStyles.field}>
          Mot de passe actuel
          <input
            className={workspaceStyles.input}
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </label>
        <label className={workspaceStyles.field}>
          Nouveau mot de passe
          <input
            className={workspaceStyles.input}
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </label>
        <label className={workspaceStyles.field}>
          Confirmer le nouveau mot de passe
          <input
            className={workspaceStyles.input}
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
          />
        </label>
        <p className={styles.sheetHint}>12 caractères minimum.</p>
        {dirty && !notice ? <p className={styles.dirtyNote}>Modifications non enregistrées.</p> : null}
        {error ? (
          <p role="alert" className={workspaceStyles.error}>
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className={workspaceStyles.success}>
            {notice}
          </p>
        ) : null}
        <div className={styles.sheetActions}>
          <button type="button" className={workspaceStyles.buttonSecondary} onClick={close}>
            {notice ? "Fermer" : "Annuler"}
          </button>
          <button
            type="submit"
            className={workspaceStyles.button}
            disabled={busy || !currentPassword || !newPassword || !confirmPassword}
          >
            {busy ? "Modification…" : "Modifier"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

type NotificationPreferences = {
  in_app_enabled: boolean;
  email_enabled: boolean;
  sms_enabled: boolean;
  whatsapp_enabled: boolean;
};

const PREF_ROWS: { key: keyof NotificationPreferences; label: string; hint: string; icon: SettingsIconName }[] = [
  { key: "in_app_enabled", label: "Dans l’application", icon: "bell", hint: "Centre de notifications UNIVIA" },
  { key: "email_enabled", label: "E-mail", icon: "mail", hint: "Envoi simulé pour le moment" },
  { key: "whatsapp_enabled", label: "WhatsApp", icon: "phone", hint: "Canal principal — envoi simulé pour le moment" },
  { key: "sms_enabled", label: "SMS", icon: "phone", hint: "Secours si WhatsApp échoue — envoi simulé pour le moment" },
];

/**
 * Préférences personnelles de notification. Honnêteté canaux : seul
 * l’interne applicatif envoie réellement ; e-mail/SMS/WhatsApp sont
 * simulés tant qu’aucun fournisseur n’est branché.
 */
export function NotificationPrefs() {
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [error, setError] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/notifications/preferences", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as {
        preferences?: Partial<NotificationPreferences>;
        error?: string;
      };
      if (!response.ok || !body.preferences) throw new Error(body.error ?? "preferences_indisponibles");
      setPrefs({
        in_app_enabled: body.preferences.in_app_enabled !== false,
        email_enabled: body.preferences.email_enabled !== false,
        sms_enabled: body.preferences.sms_enabled !== false,
        whatsapp_enabled: body.preferences.whatsapp_enabled !== false,
      });
    } catch {
      setError("Préférences indisponibles.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function toggle(key: keyof NotificationPreferences) {
    if (!prefs || savingKey) return;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setSavingKey(key);
    setSaved(false);
    setError("");
    try {
      const response = await fetch("/api/notifications/preferences", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: next[key] }),
      });
      if (!response.ok) throw new Error("enregistrement_impossible");
      setSaved(true);
    } catch {
      setPrefs(prefs);
      setError("Enregistrement impossible. Réessayez.");
    } finally {
      setSavingKey(null);
    }
  }

  if (!prefs && !error) {
    return (<div className={styles.skeletonRows} aria-label="Chargement des préférences"><span /><span /><span /></div>);
  }
  return (
    <>
      {PREF_ROWS.map((row) => (
        <div key={row.key} className={styles.row}>
          <span className={styles.rowIcon} aria-hidden="true">
            <SettingsIcon name={row.icon} />
          </span>
          <span className={styles.rowText}>
            <span className={styles.rowLabel}>{row.label}</span>
            <span className={styles.rowHint}>{row.hint}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={prefs ? prefs[row.key] : false}
            aria-label={row.label}
            disabled={!prefs || savingKey !== null}
            className={`${styles.toggle} ${prefs?.[row.key] ? styles.toggleOn : ""}`}
            onClick={() => void toggle(row.key)}
          >
            <span className={styles.toggleKnob} aria-hidden="true" />
          </button>
        </div>
      ))}
      <p className={styles.cardNote}>
        Seules les notifications dans l’application sont envoyées pour le moment. E-mail, SMS et
        WhatsApp sont simulés : aucun message réel ne part.
      </p>
      {saved && !error ? (
        <p role="status" className={styles.savedNote}>
          Préférences enregistrées.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={styles.errorNote}>
          {error}{" "}
          <button type="button" className={styles.inlineButton} onClick={() => void load()}>
            Réessayer
          </button>
        </p>
      ) : null}
    </>
  );
}

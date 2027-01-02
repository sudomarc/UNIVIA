"use client";

/**
 * Hub Paramètres (design validé par Patrick le 2026-12-30) : sections
 * courtes, chaque ligne montre la valeur actuelle, un tap ouvre une
 * feuille de modification. Fusionne les anciens écrans Comptes et
 * Abonnement. Licence et formule en lecture seule.
 *
 * Rôles : director/admin tout ; accountant licence + données (lecture) ;
 * registrar année scolaire (modifiable, academic_write) ; Mon compte et
 * Notifications pour tous les rôles staff.
 */
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Modal, useConfirmDialog } from "@/components/ui/Modal";
import workspaceStyles from "@/components/schools/SchoolWorkspace.module.css";
import styles from "./SettingsHub.module.css";
import TeamManager from "./TeamManager";
import SubscriptionWorkspace from "./SubscriptionWorkspace";
import {
  CURRENCY_LABEL,
  LOCALE_LABEL,
  NotificationPrefs,
  PasswordSheet,
  ROLE_LABEL,
  SettingRow,
  SettingsIcon,
  SettingsSection,
  type SettingsIconName,
  TIMEZONE_LABEL,
  formatDay,
  formatDayTime,
  localeLabel,
} from "./SettingsShared";
import {
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  SUPPORTED_TIMEZONES,
  formatCurrency,
  formatDate,
  type SchoolLocalizationSettings,
} from "@/lib/localization";
import type {
  SettingsHubAuditEntry,
  SettingsHubData,
} from "@/lib/settings-hub";
import type { SchoolRole } from "@/lib/school-permissions";
import { ThemeSelector } from "@/components/ui/ThemeSelector";
import { normalizeSearchText } from "@/lib/display-labels";

type Props = {
  slug: string;
  role: SchoolRole;
  email: string | null;
  initialData?: SettingsHubData | null;
  demoMode?: boolean;
  initialSection?: string | null;
};

type Sheet = "profile" | "year" | "localization" | "password" | null;

const SECTION_IDS = [
  "compte",
  "etablissement",
  "annee",
  "acces",
  "licence",
  "donnees",
  "notifications",
  "securite",
  "localisation",
  "serveur-local",
] as const;

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "erreur");
  return body;
}

function errorLabel(code: string): string {
  const labels: Record<string, string> = {
    permission_refusee: "Votre rôle ne permet pas cette modification.",
    permission_parametres_requise: "Votre rôle ne permet pas cette modification.",
    profil_migration_requise: "Enregistrement indisponible pour le moment. Réessayez plus tard.",
    profil_invalide: "Vérifiez les champs saisis.",
    permission_academique_requise: "Votre rôle ne permet pas cette modification.",
    champs_invalides: "Vérifiez les champs saisis.",
    annee_deja_existante: "Cette année existe déjà.",
    parametres_non_enregistres: "Enregistrement impossible. Réessayez.",
    profil_non_enregistre: "Enregistrement impossible. Réessayez.",
  };
  return labels[code] ?? "Enregistrement impossible. Réessayez.";
}

type Tone = "ok" | "warn" | "danger" | "neutral";

function licenceBanner(data: SettingsHubData): { tone: Tone; value: string; hint: string } {
  const licence = data.status.licence;
  const plan = licence.planName ? `Formule ${licence.planName}` : "Formule UNIVIA";
  switch (licence.state) {
    case "active": {
      const days = licence.daysRemaining;
      return {
        tone: days !== null && days <= 30 ? "warn" : "ok",
        value:
          days === null
            ? "Licence active"
            : days <= 1
              ? "Licence : dernier jour"
              : `Licence : ${days} jours restants`,
        hint: licence.expiresAt ? `${plan} · jusqu’au ${formatDay(licence.expiresAt)}` : plan,
      };
    }
    case "grace": {
      const left =
        licence.daysRemaining === null
          ? licence.graceDays
          : Math.max(0, licence.graceDays + licence.daysRemaining);
      return {
        tone: "warn",
        value: `Période de grâce : ${left} jour${left > 1 ? "s" : ""}`,
        hint: "Renouvelez la licence pour éviter la lecture seule.",
      };
    }
    case "expired":
      return { tone: "danger", value: "Licence expirée", hint: "Lecture seule. Contactez Carbone." };
    case "none":
      return { tone: "warn", value: "Aucune licence active", hint: "Contactez Carbone pour l’activer." };
    default:
      return { tone: "neutral", value: "Licence inconnue", hint: "État non vérifié." };
  }
}

function freshnessBanner(
  state: string,
  lastAt: string | null,
  labels: { ok: string; stale: string; never: string }
): { tone: Tone; value: string; hint: string } {
  if (state === "ok") return { tone: "ok", value: labels.ok, hint: formatDayTime(lastAt) };
  if (state === "stale") return { tone: "warn", value: labels.stale, hint: `Dernière : ${formatDayTime(lastAt)}` };
  if (state === "never") return { tone: "danger", value: labels.never, hint: "Jamais effectuée" };
  return { tone: "neutral", value: "État inconnu", hint: lastAt ? formatDayTime(lastAt) : "Non vérifié" };
}

const AUDIT_ACTION_LABEL: Record<string, string> = {
  INSERT: "Création",
  UPDATE: "Modification",
  DELETE: "Suppression",
  INVITE: "Invitation envoyée",
  ROLE_CHANGE: "Changement de rôle",
  PROFILE_UPDATE: "Établissement modifié",
  SETTINGS_UPDATE: "Paramètres modifiés",
  profile_update: "Établissement modifié",
  settings_update: "Paramètres modifiés",
  password_change: "Mot de passe modifié",
  login: "Connexion",
};

function auditLabel(entry: SettingsHubAuditEntry): string {
  return AUDIT_ACTION_LABEL[entry.action] ?? entry.action.replace(/_/g, " ");
}

export default function SettingsHub({
  slug,
  role,
  email,
  initialData = null,
  demoMode = false,
  initialSection = null,
}: Props) {
  const [data, setData] = useState<SettingsHubData | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [loadError, setLoadError] = useState("");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [notice, setNotice] = useState("");
  const [highlight] = useState<string | null>(initialSection);
  const [activeSection, setActiveSection] = useState<string>(
    initialSection && (SECTION_IDS as readonly string[]).includes(initialSection)
      ? initialSection
      : "etablissement"
  );
  const [query, setQuery] = useState("");
  const [mobileDetail, setMobileDetail] = useState(Boolean(initialSection));
  const [localServer, setLocalServer] = useState<null | {
    label: string;
    detail: string;
    online: boolean | null;
  }>(null);

  const canManage = role === "director" || role === "admin";
  const canEditYear = canManage || role === "registrar";
  const showLicence = canManage || role === "accountant";
  const showData = canManage || role === "accountant";

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const body = await readJson(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/settings/hub`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      const hub = (body.hub ?? body.data ?? body) as SettingsHubData;
      if (!hub || typeof hub !== "object" || !hub.school) throw new Error("hub_indisponible");
      setData(hub);
    } catch {
      setLoadError("Paramètres indisponibles. Réessayez.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    if (!initialData) {
      const timer = window.setTimeout(() => void load(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [initialData, load]);


  // Serveur local : visible uniquement en contexte desktop/local (ou démo).
  useEffect(() => {
    if (demoMode) {
      const timer = window.setTimeout(
        () =>
          setLocalServer({
            label: "Serveur de l’établissement (démo)",
            detail: "État fictif : poste de la direction, données à l’école.",
            online: true,
          }),
        0
      );
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    async function detect() {
      const win = window as unknown as Record<string, unknown>;
      const isTauri = Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__);
      const hostname = window.location.hostname;
      const isLocalHost =
        hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".local");
      let storedBaseUrl: string | null = null;
      try {
        const raw = window.localStorage.getItem("univia.desktop.onboarding.v1");
        const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
        const server = parsed?.localServer as { baseUrl?: unknown } | undefined;
        if (parsed?.mode === "local" && typeof server?.baseUrl === "string") {
          storedBaseUrl = server.baseUrl;
        }
      } catch {
        storedBaseUrl = null;
      }
      if (!isTauri && !isLocalHost && !storedBaseUrl) {
        // Probe santé même origine : un serveur local répond, le cloud non.
        try {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 2500);
          const response = await fetch("/.well-known/univia/health", {
            signal: controller.signal,
            headers: { Accept: "application/json" },
          });
          window.clearTimeout(timeout);
          if (!response.ok || cancelled) return;
          const health = (await response.json().catch(() => null)) as { status?: string } | null;
          if (health?.status !== "ok" || cancelled) return;
          setLocalServer({
            label: "Serveur de l’établissement",
            detail: "Serveur local détecté sur ce réseau.",
            online: true,
          });
        } catch {
          /* pas de serveur local : section masquée */
        }
        return;
      }
      if (cancelled) return;
      setLocalServer({
        label: isTauri ? "Application Windows" : "Serveur de l’établissement",
        detail: storedBaseUrl
          ? `Données hébergées à l’école (${storedBaseUrl}).`
          : "Données hébergées à l’école, postes en réseau local.",
        online: null,
      });
      if (storedBaseUrl) {
        try {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 3000);
          const response = await fetch(
            `${storedBaseUrl.replace(/\/$/, "")}/.well-known/univia/health`,
            { signal: controller.signal, headers: { Accept: "application/json" } }
          );
          window.clearTimeout(timeout);
          if (!cancelled) {
            setLocalServer((current) =>
              current ? { ...current, online: response.ok } : current
            );
          }
        } catch {
          if (!cancelled) {
            setLocalServer((current) => (current ? { ...current, online: false } : current));
          }
        }
      }
    }
    void detect();
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  if (loading && !data) {
    return (
      <div className={styles.hub} aria-label="Chargement des paramètres">
        <div className={styles.summaryCard}><div className={styles.skeletonRows}><span /></div></div>
        <div className={styles.layout}>
          <div className={styles.sidebar}><div className={styles.skeletonRows}><span /><span /><span /><span /></div></div>
          <div className={styles.detail}><div className={styles.card}><div className={styles.skeletonRows}><span /><span /><span /></div></div></div>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className={styles.hub}>
        <div className={styles.card}>
          <div className={styles.stateMessage}>
            <span>{loadError || "Paramètres indisponibles."}</span>
            <button type="button" className={workspaceStyles.button} onClick={() => void load()}>
              Réessayer
            </button>
          </div>
        </div>
      </div>
    );
  }

  const licence = licenceBanner(data);
  const sync = freshnessBanner(data.status.sync.state, data.status.sync.lastSyncAt, {
    ok: "Synchronisé",
    stale: "Synchronisation ancienne",
    never: "Non synchronisé",
  });
  const backup = freshnessBanner(data.status.backup.state, data.status.backup.lastBackupAt, {
    ok: "Sauvegardé",
    stale: "Sauvegarde ancienne",
    never: "Aucune sauvegarde",
  });
  const bannerCards = [
    { label: "Licence", ...licence },
    { label: "Synchronisation", ...sync },
    { label: "Sauvegarde", ...backup },
  ];
  const dotClass = (tone: Tone) =>
    tone === "ok"
      ? styles.dotOk
      : tone === "warn"
        ? styles.dotWarn
        : tone === "danger"
          ? styles.dotDanger
          : styles.dotNeutral;

  const currentYear = data.academic.currentYear;
  const localization = data.localization;

  type SectionMeta = { id: string; title: string; icon: SettingsIconName; tone: string; keywords: string; visible: boolean };
  const sections: SectionMeta[] = [
    { id: "compte", title: "Mon compte", icon: "people", tone: "navy", keywords: "compte profil mot de passe session rôle e-mail thème apparence sombre clair éditorial", visible: true },
    { id: "etablissement", title: "Établissement", icon: "building", tone: "navy", keywords: "nom logo e-mail téléphone adresse site web école", visible: canManage },
    { id: "annee", title: "Année scolaire", icon: "calendar", tone: "blue", keywords: "année période semestre trimestre dates", visible: canEditYear },
    { id: "acces", title: "Personnes et accès", icon: "people", tone: "teal", keywords: "comptes rôles invitations équipe utilisateurs permissions", visible: canManage },
    { id: "licence", title: "Licence et formule", icon: "licence", tone: "gold", keywords: "licence formule abonnement échéance quotas factures renouvellement", visible: showLicence },
    { id: "donnees", title: "Données et synchronisation", icon: "data", tone: "slate", keywords: "synchronisation sauvegarde export import données csv", visible: showData },
    { id: "notifications", title: "Notifications", icon: "bell", tone: "red", keywords: "notifications e-mail sms whatsapp alertes", visible: true },
    { id: "securite", title: "Sécurité", icon: "lock", tone: "gray", keywords: "mot de passe session journal audit sécurité", visible: canManage },
    { id: "serveur-local", title: "Serveur local", icon: "server", tone: "indigo", keywords: "serveur local windows postes réseau synchronisation sauvegarde", visible: Boolean(localServer && canManage) },
    { id: "localisation", title: "Localisation", icon: "globe", tone: "green", keywords: "langue devise fuseau horaire format date heure semaine", visible: canManage },
  ];
  const visibleSections = sections.filter((section) => section.visible);
  const effectiveSection = visibleSections.some((section) => section.id === activeSection)
    ? activeSection
    : (visibleSections[0]?.id ?? "etablissement");
  const normalizedQuery = normalizeSearchText(query);
  const searchIndex: { label: string; section: string }[] = [
    { label: "Nom de l’établissement", section: "etablissement" },
    { label: "Logo", section: "etablissement" },
    { label: "Année en cours", section: "annee" },
    { label: "Comptes et rôles", section: "acces" },
    { label: "Échéance de la licence", section: "licence" },
    { label: "Synchronisation", section: "donnees" },
    { label: "Sauvegarde", section: "donnees" },
    { label: "Exporter", section: "donnees" },
    { label: "WhatsApp", section: "notifications" },
    { label: "Mot de passe", section: "compte" },
    { label: "Thème et apparence", section: "compte" },
    { label: "Journal d’audit", section: "securite" },
    { label: "Langue", section: "localisation" },
    { label: "Devise", section: "localisation" },
    { label: "Fuseau horaire", section: "localisation" },
  ].filter((entry) => visibleSections.some((section) => section.id === entry.section));
  const matchingSections = normalizedQuery
    ? visibleSections.filter((section) =>
        normalizeSearchText(`${section.title} ${section.keywords}`).includes(normalizedQuery)
      )
    : visibleSections;
  const matchingSettings = normalizedQuery
    ? searchIndex.filter((entry) => normalizeSearchText(entry.label).includes(normalizedQuery))
    : [];
  const openSection = (id: string) => {
    setActiveSection(id);
    setMobileDetail(true);
  };

  const activeMeta = visibleSections.find((section) => section.id === effectiveSection);

  return (
    <div className={styles.hub}>
      {showLicence || canManage ? (
      <div className={styles.summaryCard} aria-label="État de l’établissement">
        {bannerCards.map((card, index) => (
          <article key={card.label} className={`${styles.summaryCell} u-cascade-row`} style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}>
            <span className={styles.bannerLabel}>
              <span className={`${styles.bannerDot} ${dotClass(card.tone)}`} aria-hidden="true" />
              {card.label}
            </span>
            <span className={styles.bannerValue}>{card.value}</span>
            <span className={styles.bannerHint}>{card.hint}</span>
          </article>
        ))}
      </div>
      ) : null}

      {notice ? (
        <p role="status" className={styles.toast}>
          <span className={styles.toastCheck} aria-hidden="true">✓</span> {notice}
        </p>
      ) : null}

      <div className={`${styles.layout} ${mobileDetail ? styles.layoutDetailOpen : ""}`}>
        <aside className={styles.sidebar} aria-label="Sections des paramètres">
          <div className={styles.identityCard}>
            {data.school.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- logo fourni par l’école
              <img className={styles.identityLogo} src={data.school.logo_url} alt="" />
            ) : (
              <span className={styles.identityMark} aria-hidden="true">
                {data.school.name.trim().charAt(0).toUpperCase() || "U"}
              </span>
            )}
            <span className={styles.identityText}>
              <span className={styles.identityName}>{data.school.name}</span>
              <span className={styles.identityMeta}>{ROLE_LABEL[role]}{email ? ` · ${email}` : ""}</span>
            </span>
          </div>

          <label className={styles.searchField}>
            <SettingsIcon name="search" className={styles.searchIcon} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher un réglage"
              aria-label="Rechercher un réglage"
            />
            {query ? (
              <button type="button" className={styles.searchClear} aria-label="Effacer la recherche" onClick={() => setQuery("")}>×</button>
            ) : null}
          </label>

          <nav className={`${styles.navList} u-cascade`}>
            {matchingSections.map((section, index) => (
              <button
                key={section.id}
                style={{ "--u-cascade-index": Math.min(index, 8) } as CSSProperties}
                type="button"
                aria-current={effectiveSection === section.id ? "page" : undefined}
                className={`${styles.navItem} ${effectiveSection === section.id ? styles.navItemActive : ""}`}
                onClick={() => openSection(section.id)}
              >
                <span className={`${styles.navIcon} ${styles[`tone_${section.tone}`]}`} aria-hidden="true">
                  <SettingsIcon name={section.icon} />
                </span>
                <span className={styles.navLabel}>{section.title}</span>
                <svg className={styles.navChevron} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
              </button>
            ))}
            {normalizedQuery && matchingSettings.length ? (
              <div className={styles.searchResults}>
                <p className={styles.searchResultsTitle}>Réglages</p>
                {matchingSettings.map((entry) => (
                  <button key={`${entry.section}-${entry.label}`} type="button" className={styles.searchResult}
                    onClick={() => { openSection(entry.section); setQuery(""); }}>
                    <span>{entry.label}</span>
                    <span className={styles.searchResultSection}>
                      {visibleSections.find((section) => section.id === entry.section)?.title}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
            {normalizedQuery && !matchingSections.length && !matchingSettings.length ? (
              <p className={styles.searchEmpty}>Aucun réglage pour « {query.trim()} ».</p>
            ) : null}
          </nav>
        </aside>

        <div className={`${styles.detail} u-motion-screen`} key={effectiveSection}>
          <button type="button" className={styles.backButton} onClick={() => setMobileDetail(false)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
            Paramètres
          </button>
          {activeMeta ? (
            <header className={styles.detailHeader}>
              <span className={`${styles.detailIcon} ${styles[`tone_${activeMeta.tone}`]}`} aria-hidden="true">
                <SettingsIcon name={activeMeta.icon} />
              </span>
              <h2 className={styles.detailTitle}>{activeMeta.title}</h2>
            </header>
          ) : null}

      {effectiveSection === "compte" ? (
        <>
        <SettingsSection id="compte" title="Mon compte" highlighted={highlight === "compte"}>
          <SettingRow
            label="Mot de passe"
            icon="lock"
            hint={email ?? undefined}
            value="••••••••"
            onClick={() => setSheet("password")}
          />
          <SettingRow
            label="Session actuelle"
            icon="shield"
            hint="Connecté sur cet appareil"
            value={ROLE_LABEL[role]}
          />
          <SettingRow
            label="Notifications"
            icon="bell"
            hint="Mes préférences personnelles"
            onClick={() => openSection("notifications")}
          />
        </SettingsSection>
        <SettingsSection
          id="apparence"
          title="Apparence"
          hint="Le thème change les couleurs, pas la disposition. Ton choix est gardé sur cet appareil pour ton compte ; à la déconnexion, l’écran de connexion revient au thème clair."
        >
          <ThemeSelector userKey={email} />
        </SettingsSection>
        </>
      ) : null}

      {canManage && effectiveSection === "etablissement" ? (
        <SettingsSection id="etablissement" title="Établissement" highlighted={highlight === "etablissement"}>
          <SettingRow
            label="Nom"
            icon="building"
            value={data.school.name}
            onClick={() => setSheet("profile")}
          />
          <SettingRow
            label="Logo"
            icon="image"
            onClick={() => setSheet("profile")}
          >
            {data.school.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- logo externe fourni par l'école
              <img className={styles.logoThumb} src={data.school.logo_url} alt="Logo de l’établissement" />
            ) : (
              <span className={styles.rowValue}>Aucun logo</span>
            )}
          </SettingRow>
          <SettingRow
            label="E-mail de contact"
            icon="mail"
            value={data.school.contact_email ?? "Non renseigné"}
            onClick={() => setSheet("profile")}
          />
          <SettingRow
            label="Téléphone"
            icon="phone"
            value={data.school.phone ?? "Non renseigné"}
            onClick={() => setSheet("profile")}
          />
          <SettingRow
            label="Adresse"
            icon="pin"
            value={data.school.address ?? "Non renseignée"}
            onClick={() => setSheet("profile")}
          />
          <SettingRow
            label="Site web"
            icon="link"
            value={data.school.website ?? "Non renseigné"}
            onClick={() => setSheet("profile")}
          />
        </SettingsSection>
      ) : null}

      {canEditYear && effectiveSection === "annee" ? (
        <SettingsSection id="annee" title="Année scolaire" highlighted={highlight === "annee"}>
          <SettingRow
            label="Année en cours"
            icon="calendar"
            value={
              currentYear
                ? `${currentYear.label}${currentYear.starts_on ? ` · ${formatDay(currentYear.starts_on)} → ${formatDay(currentYear.ends_on)}` : ""}`
                : "Aucune année définie"
            }
          />
          {data.academic.periods.map((period) => (
            <SettingRow
              key={period.id}
              label={period.label}
              hint={period.is_active ? "Période en cours" : undefined}
              value={
                period.starts_on
                  ? `${formatDay(period.starts_on)} → ${formatDay(period.ends_on)}`
                  : "Dates non renseignées"
              }
            />
          ))}
          {data.academic.years
            .filter((year) => year.id !== currentYear?.id)
            .map((year) => (
              <YearRow
                key={year.id}
                slug={slug}
                year={year}
                onChanged={() => {
                  setNotice(`Année en cours : ${year.label}.`);
                  void load();
                }}
              />
            ))}
          <SettingRow label="Nouvelle année scolaire" icon="calendar" onClick={() => setSheet("year")} />
        </SettingsSection>
      ) : null}

      {canManage && effectiveSection === "acces" ? (
        <SettingsSection
          id="acces"
          title="Personnes et accès"
          hint="Comptes, rôles et invitations de l’équipe."
          highlighted={highlight === "acces"}
        >
          <div className={styles.embed}>
            <TeamManager slug={slug} actorRole={role} embedded />
          </div>
        </SettingsSection>
      ) : null}

      {showLicence && effectiveSection === "licence" ? (
        <SettingsSection
          id="licence"
          title="Licence et formule"
          hint="Lecture seule : l’activation et le renouvellement se font côté Carbone."
          highlighted={highlight === "licence"}
        >
          <SettingRow label="État" icon="licence" value={licence.value} />
          <SettingRow
            label="Formule"
            icon="licence"
            value={data.status.licence.planName ?? "Non renseignée"}
          />
          <SettingRow
            label="Échéance"
            icon="clock"
            value={data.status.licence.expiresAt ? formatDay(data.status.licence.expiresAt) : "—"}
          />
          <div className={styles.embed}>
            <SubscriptionWorkspace slug={slug} embedded />
          </div>
        </SettingsSection>
      ) : null}

      {showData && effectiveSection === "donnees" ? (
        <SettingsSection id="donnees" title="Données et synchronisation" highlighted={highlight === "donnees"}>
          <SettingRow
            label="Synchronisation"
            icon="data"
            hint="Entre le serveur de l’école et Carbone"
            value={
              data.status.sync.lastSyncAt
                ? formatDayTime(data.status.sync.lastSyncAt)
                : "Jamais"
            }
          />
          <SettingRow
            label="Sauvegarde"
            icon="shield"
            hint="Copie de secours des données"
            value={
              data.status.backup.lastBackupAt
                ? formatDayTime(data.status.backup.lastBackupAt)
                : "Jamais"
            }
          />
          <SettingRow
            label="Exporter"
            icon="export"
            hint="Rapports et présences en CSV"
            href={`/${slug}/reports`}
          />
          {canManage ? (
            <SettingRow
              label="Importer des élèves"
            icon="import"
              hint="Depuis un fichier, page QR"
              href={`/${slug}/qr`}
            />
          ) : null}
        </SettingsSection>
      ) : null}

      {effectiveSection === "notifications" ? (
        <SettingsSection
          id="notifications"
          title="Notifications"
          hint="Vos préférences personnelles."
          highlighted={highlight === "notifications"}
        >
          <NotificationPrefs />
        </SettingsSection>
      ) : null}

      {canManage && effectiveSection === "securite" ? (
        <SettingsSection id="securite" title="Sécurité" highlighted={highlight === "securite"}>
          <SettingRow
            label="Mot de passe"
            icon="lock"
            hint={email ?? undefined}
            value="••••••••"
            onClick={() => setSheet("password")}
          />
          <SettingRow
            label="Session actuelle"
            icon="shield"
            hint="Connecté sur cet appareil"
            value={ROLE_LABEL[role]}
          />
          <AuditBlock key={`${data.audit.length}-${data.audit[0]?.id ?? "vide"}`} slug={slug} initialAudit={data.audit} canClear={role === "director"} />
        </SettingsSection>
      ) : null}

      {localServer && canManage && effectiveSection === "serveur-local" ? (
        <SettingsSection id="serveur-local" title="Serveur local" highlighted={highlight === "serveur-local"}>
          <SettingRow
            label={localServer.label}
            hint={localServer.detail}
            value={
              localServer.online === null
                ? "Contexte local"
                : localServer.online
                  ? "En ligne"
                  : "Injoignable"
            }
          />
          <SettingRow
            label="Dernière synchronisation"
            icon="data"
            value={
              data.status.sync.lastSyncAt ? formatDayTime(data.status.sync.lastSyncAt) : "Jamais"
            }
          />
          <SettingRow
            label="Dernière sauvegarde"
            icon="shield"
            value={
              data.status.backup.lastBackupAt
                ? formatDayTime(data.status.backup.lastBackupAt)
                : "Jamais"
            }
          />
        </SettingsSection>
      ) : null}

      {canManage && effectiveSection === "localisation" ? (
        <SettingsSection
          id="localisation"
          title="Localisation"
          hint="Langue, devise et formats de l’établissement."
          highlighted={highlight === "localisation"}
        >
          <SettingRow label="Langue" icon="globe" value={localeLabel(localization.locale)} onClick={() => setSheet("localization")} />
          <SettingRow
            label="Devise"
            icon="licence"
            value={CURRENCY_LABEL[localization.currency_code] ?? localization.currency_symbol}
            onClick={() => setSheet("localization")}
          />
          <SettingRow
            label="Fuseau horaire"
            icon="clock"
            value={TIMEZONE_LABEL[localization.timezone] ?? "Conakry (Guinée)"}
            onClick={() => setSheet("localization")}
          />
          <SettingRow
            label="Format de date"
            icon="calendar"
            value={dateFormatExample(localization.date_format)}
            onClick={() => setSheet("localization")}
          />
          <SettingRow
            label="Heure"
            icon="clock"
            value={localization.time_format === "HH:mm:ss" ? "14:30:05" : "14:30"}
            onClick={() => setSheet("localization")}
          />
          <SettingRow
            label="Premier jour de la semaine"
            icon="calendar"
            value={localization.week_start === 0 ? "Dimanche" : "Lundi"}
            onClick={() => setSheet("localization")}
          />
        </SettingsSection>
      ) : null}

        </div>
      </div>

      <ProfileSheet
        slug={slug}
        school={data.school}
        isOpen={sheet === "profile"}
        onClose={() => setSheet(null)}
        onSaved={(school) => {
          setData((current) => (current ? { ...current, school } : current));
          setSheet(null);
          setNotice("Établissement enregistré.");
        }}
      />
      <YearSheet
        slug={slug}
        isOpen={sheet === "year"}
        onClose={() => setSheet(null)}
        onSaved={() => {
          setSheet(null);
          setNotice("Année scolaire créée.");
          void load();
        }}
      />
      <LocalizationSheet
        slug={slug}
        initial={localization}
        isOpen={sheet === "localization"}
        onClose={() => setSheet(null)}
        onSaved={(settings) => {
          setData((current) =>
            current
              ? { ...current, localization: { ...current.localization, ...settings } }
              : current
          );
          setSheet(null);
          setNotice("Localisation enregistrée.");
        }}
      />
      <PasswordSheet isOpen={sheet === "password"} onClose={() => setSheet(null)} />
    </div>
  );
}

function dateFormatExample(format: string): string {
  if (format === "YYYY-MM-DD") return "2026-12-31";
  if (format === "MM/DD/YYYY") return "12/31/2026";
  return "31/12/2026";
}

function YearRow({
  slug,
  year,
  onChanged,
}: {
  slug: string;
  year: { id: string; label: string; starts_on: string | null; ends_on: string | null };
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function makeCurrent() {
    setBusy(true);
    setError("");
    try {
      await readJson(
        await fetch(
          `/api/schools/${encodeURIComponent(slug)}/academic-years/${encodeURIComponent(year.id)}`,
          {
            method: "PATCH",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ is_current: true }),
          }
        )
      );
      onChanged();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className={styles.row}>
        <span className={styles.rowIcon} aria-hidden="true"><SettingsIcon name="calendar" /></span>
        <span className={styles.rowText}>
          <span className={styles.rowLabel}>{year.label}</span>
          {year.starts_on ? (
            <span className={styles.rowHint}>
              {formatDay(year.starts_on)} → {formatDay(year.ends_on)}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          className={workspaceStyles.buttonSecondary}
          disabled={busy}
          onClick={() => void makeCurrent()}
        >
          {busy ? "…" : "Définir en cours"}
        </button>
      </div>
      {error ? (
        <p role="alert" className={styles.errorNote}>
          {error}
        </p>
      ) : null}
    </>
  );
}

function AuditBlock({
  slug,
  initialAudit,
  canClear,
}: {
  slug: string;
  initialAudit: SettingsHubAuditEntry[];
  canClear: boolean;
}) {
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const [audit, setAudit] = useState(initialAudit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const body = await readJson(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/settings/audit`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      const entries = (body.audit ?? body.entries ?? []) as SettingsHubAuditEntry[];
      if (Array.isArray(entries)) setAudit(entries);
    } catch {
      setError("Journal indisponible.");
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    requestConfirm({
      title: "Effacer le journal d'audit",
      message: "Effacer tout le journal d’audit de l’établissement ? Une ligne de trace restera.",
      confirmLabel: "Effacer",
      variant: "danger",
      onConfirm: async () => {
    setBusy(true);
    setError("");
    try {
      await readJson(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/settings/audit`, {
          method: "DELETE",
          credentials: "same-origin",
        })
      );
      await refresh();
    } catch (err) {
      setError("Effacement impossible.");
      throw err;
    } finally {
      setBusy(false);
    }
      },
    });
  }

  return (
    <>
      {confirmDialog}
      <div className={styles.row}>
        <span className={styles.rowIcon} aria-hidden="true"><SettingsIcon name="shield" /></span>
        <span className={styles.rowText}>
          <span className={styles.rowLabel}>Journal d’audit</span>
          <span className={styles.rowHint}>Dernières actions sensibles</span>
        </span>
        {canClear ? (
          <button
            type="button"
            className={workspaceStyles.buttonSecondary}
            disabled={busy || audit.length === 0}
            onClick={() => void clear()}
          >
            Effacer
          </button>
        ) : null}
        <button
          type="button"
          className={workspaceStyles.buttonSecondary}
          disabled={busy}
          onClick={() => void refresh()}
        >
          {busy ? "…" : "Actualiser"}
        </button>
      </div>
      {audit.length ? (
        <div className={styles.auditList}>
          {audit.slice(0, 10).map((entry) => (
            <div key={entry.id} className={styles.auditItem}>
              <span className={styles.auditText}>
                <span className={styles.auditAction}>{auditLabel(entry)}</span>
                {entry.actor_email || entry.actor_role ? (
                  <span className={styles.auditMeta}>
                    {entry.actor_email ??
                      ROLE_LABEL[entry.actor_role as SchoolRole] ??
                      entry.actor_role}
                  </span>
                ) : null}
              </span>
              <span className={styles.auditDate}>{formatDayTime(entry.created_at)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className={styles.cardNote}>Aucune action enregistrée pour le moment.</p>
      )}
      {error ? (
        <p role="alert" className={styles.errorNote}>
          {error}
        </p>
      ) : null}
    </>
  );
}

function ProfileSheet({
  slug,
  school,
  isOpen,
  onClose,
  onSaved,
}: {
  slug: string;
  school: SettingsHubData["school"];
  isOpen: boolean;
  onClose: () => void;
  onSaved: (school: SettingsHubData["school"]) => void;
}) {
  const [draft, setDraft] = useState(school);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => {
        setDraft(school);
        setError("");
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, school]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(school);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = await readJson(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/settings/profile`, {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: draft.name.trim(),
            contact_email: draft.contact_email?.trim() || null,
            phone: draft.phone?.trim() || null,
            address: draft.address?.trim() || null,
            website: draft.website?.trim() || null,
            logo_url: draft.logo_url?.trim() || null,
          }),
        })
      );
      const saved = (body.school ?? body.profile ?? draft) as SettingsHubData["school"];
      onSaved({ ...draft, ...saved, id: school.id, slug: school.slug });
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setBusy(false);
    }
  }

  const field = (
    label: string,
    key: "name" | "contact_email" | "phone" | "address" | "website" | "logo_url",
    props: { type?: string; required?: boolean; placeholder?: string } = {}
  ) => (
    <label className={workspaceStyles.field}>
      {label}
      <input
        className={workspaceStyles.input}
        type={props.type ?? "text"}
        required={props.required}
        placeholder={props.placeholder}
        value={draft[key] ?? ""}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      />
    </label>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Établissement" size="md">
      <form onSubmit={submit} className={styles.sheetForm}>
        {field("Nom de l’établissement", "name", { required: true })}
        {field("E-mail de contact", "contact_email", { type: "email", placeholder: "contact@ecole.gn" })}
        {field("Téléphone", "phone", { type: "tel", placeholder: "+224 …" })}
        {field("Adresse", "address", { placeholder: "Quartier, ville" })}
        {field("Site web", "website", { type: "url", placeholder: "https://…" })}
        {field("Logo (adresse de l’image)", "logo_url", { type: "url", placeholder: "https://…" })}
        {draft.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- aperçu du logo saisi
          <img className={styles.logoThumb} src={draft.logo_url} alt="Aperçu du logo" />
        ) : null}
        {dirty ? <p className={styles.dirtyNote}>Modifications non enregistrées.</p> : null}
        {error ? (
          <p role="alert" className={workspaceStyles.error}>
            {error}
          </p>
        ) : null}
        <div className={styles.sheetActions}>
          <button type="button" className={workspaceStyles.buttonSecondary} onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className={workspaceStyles.button} disabled={busy || !dirty}>
            {busy ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function YearSheet({
  slug,
  isOpen,
  onClose,
  onSaved,
}: {
  slug: string;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [label, setLabel] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [makeCurrent, setMakeCurrent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!/^\d{4}-\d{4}$/.test(label.trim())) {
      setError("Le libellé doit ressembler à 2027-2028.");
      return;
    }
    if (startDate && endDate && endDate <= startDate) {
      setError("La fin doit être après le début.");
      return;
    }
    setBusy(true);
    try {
      await readJson(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/academic-years`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            label: label.trim(),
            start_date: startDate,
            end_date: endDate,
            is_current: makeCurrent,
          }),
        })
      );
      setLabel("");
      setStartDate("");
      setEndDate("");
      onSaved();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Nouvelle année scolaire" size="md">
      <form onSubmit={submit} className={styles.sheetForm}>
        <label className={workspaceStyles.field}>
          Année
          <input
            className={workspaceStyles.input}
            required
            placeholder="2027-2028"
            pattern="\d{4}-\d{4}"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <label className={workspaceStyles.field}>
          Début
          <input
            className={workspaceStyles.input}
            type="date"
            required
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label className={workspaceStyles.field}>
          Fin
          <input
            className={workspaceStyles.input}
            type="date"
            required
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
        <label className={styles.checkboxRow}>
          <input
            type="checkbox"
            checked={makeCurrent}
            onChange={(event) => setMakeCurrent(event.target.checked)}
          />
          Définir comme année en cours
        </label>
        {error ? (
          <p role="alert" className={workspaceStyles.error}>
            {error}
          </p>
        ) : null}
        <div className={styles.sheetActions}>
          <button type="button" className={workspaceStyles.buttonSecondary} onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className={workspaceStyles.button} disabled={busy}>
            {busy ? "Création…" : "Créer"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LocalizationSheet({
  slug,
  initial,
  isOpen,
  onClose,
  onSaved,
}: {
  slug: string;
  initial: SchoolLocalizationSettings;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (settings: SchoolLocalizationSettings) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      const timer = window.setTimeout(() => {
        setDraft(initial);
        setError("");
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, initial]);

  const dirty =
    draft.locale !== initial.locale ||
    draft.timezone !== initial.timezone ||
    draft.currency_code !== initial.currency_code ||
    draft.date_format !== initial.date_format ||
    draft.time_format !== initial.time_format ||
    draft.week_start !== initial.week_start;

  const currency =
    SUPPORTED_CURRENCIES.find((item) => item.code === draft.currency_code) ??
    SUPPORTED_CURRENCIES[0];
  const previewDate = formatDate("2026-12-31", draft);
  const previewAmount = formatCurrency(1500000, {
    currency_code: currency.code,
    currency_symbol: currency.symbol,
    currency_decimals: currency.decimals,
    number_format: draft.locale,
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = await readJson(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/settings`, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            timezone: draft.timezone,
            locale: draft.locale,
            currency_code: draft.currency_code,
            date_format: draft.date_format,
            time_format: draft.time_format,
            datetime_format: `${draft.date_format} ${draft.time_format}`,
            number_format: draft.locale,
            week_start: draft.week_start,
          }),
        })
      );
      const saved = (body.settings ?? {}) as Partial<SchoolLocalizationSettings>;
      onSaved({
        ...draft,
        ...saved,
        currency_symbol: saved.currency_symbol ?? currency.symbol,
        currency_decimals: saved.currency_decimals ?? currency.decimals,
        number_format: saved.number_format ?? draft.locale,
        datetime_format: saved.datetime_format ?? `${draft.date_format} ${draft.time_format}`,
      });
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Localisation" size="md">
      <form onSubmit={submit} className={styles.sheetForm}>
        <label className={workspaceStyles.field}>
          Langue
          <select
            className={workspaceStyles.select}
            value={draft.locale}
            onChange={(event) => setDraft({ ...draft, locale: event.target.value })}
          >
            {SUPPORTED_LOCALES.map((locale) => (
              <option key={locale} value={locale}>
                {LOCALE_LABEL[locale] ?? locale}
              </option>
            ))}
          </select>
        </label>
        <label className={workspaceStyles.field}>
          Devise
          <select
            className={workspaceStyles.select}
            value={draft.currency_code}
            onChange={(event) => setDraft({ ...draft, currency_code: event.target.value })}
          >
            {SUPPORTED_CURRENCIES.map((item) => (
              <option key={item.code} value={item.code}>
                {CURRENCY_LABEL[item.code] ?? item.name}
              </option>
            ))}
          </select>
        </label>
        <label className={workspaceStyles.field}>
          Fuseau horaire
          <select
            className={workspaceStyles.select}
            value={draft.timezone}
            onChange={(event) => setDraft({ ...draft, timezone: event.target.value })}
          >
            {SUPPORTED_TIMEZONES.map((timezone) => (
              <option key={timezone} value={timezone}>
                {TIMEZONE_LABEL[timezone] ?? timezone}
              </option>
            ))}
          </select>
        </label>
        <label className={workspaceStyles.field}>
          Format de date
          <select
            className={workspaceStyles.select}
            value={draft.date_format}
            onChange={(event) => setDraft({ ...draft, date_format: event.target.value })}
          >
            <option value="DD/MM/YYYY">31/12/2026 (jour/mois/année)</option>
            <option value="YYYY-MM-DD">2026-12-31 (année-mois-jour)</option>
            <option value="MM/DD/YYYY">12/31/2026 (mois/jour/année)</option>
          </select>
        </label>
        <label className={workspaceStyles.field}>
          Heure
          <select
            className={workspaceStyles.select}
            value={draft.time_format}
            onChange={(event) => setDraft({ ...draft, time_format: event.target.value })}
          >
            <option value="HH:mm">14:30</option>
            <option value="HH:mm:ss">14:30:05</option>
          </select>
        </label>
        <label className={workspaceStyles.field}>
          Premier jour de la semaine
          <select
            className={workspaceStyles.select}
            value={draft.week_start}
            onChange={(event) => setDraft({ ...draft, week_start: Number(event.target.value) })}
          >
            <option value={1}>Lundi</option>
            <option value={0}>Dimanche</option>
          </select>
        </label>
        <div className={styles.preview} aria-label="Aperçu">
          <span className={styles.previewTitle}>Aperçu</span>
          <span>
            {previewDate} · {draft.time_format === "HH:mm:ss" ? "14:30:05" : "14:30"}
          </span>
          <span>Frais de scolarité : {previewAmount}</span>
        </div>
        <p className={styles.sheetHint}>La devise ne change que l’affichage, pas les montants.</p>
        {dirty ? <p className={styles.dirtyNote}>Modifications non enregistrées.</p> : null}
        {error ? (
          <p role="alert" className={workspaceStyles.error}>
            {error}
          </p>
        ) : null}
        <div className={styles.sheetActions}>
          <button type="button" className={workspaceStyles.buttonSecondary} onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className={workspaceStyles.button} disabled={busy || !dirty}>
            {busy ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

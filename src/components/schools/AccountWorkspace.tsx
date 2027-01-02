"use client";

/**
 * Mon compte (2026-12-30) : espace personnel de tous les rôles staff,
 * séparé des Paramètres de l'établissement. Profil, mot de passe,
 * préférences de notification, langue affichée. Étudiant/parent
 * restent en lecture seule dans leurs portails, inchangés.
 */
import { useState } from "react";
import styles from "./SettingsHub.module.css";
import {
  NotificationPrefs,
  PasswordSheet,
  ROLE_LABEL,
  SettingRow,
  SettingsSection,
  localeLabel,
} from "./SettingsShared";
import type { SchoolRole } from "@/lib/school-permissions";
import { ThemeSelector } from "@/components/ui/ThemeSelector";

type Props = {
  slug: string;
  role: SchoolRole;
  email: string | null;
  schoolName: string;
  /** Locale de l'établissement (affichée en clair, jamais en code). */
  locale?: string | null;
  demoMode?: boolean;
};

export default function AccountWorkspace({
  slug,
  role,
  email,
  schoolName,
  locale = null,
}: Props) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  // Paramètres est ouvert à tous les rôles staff ; le hub n'affiche que
  // les sections du rôle. Le texte dit exactement ce que chacun y voit.
  const settingsHint =
    role === "director" || role === "admin"
      ? "École, accès, licence, données"
      : role === "accountant"
        ? "Licence et données"
        : role === "registrar"
          ? "Année scolaire"
          : "Mon compte et notifications";

  return (
    <div className={`${styles.hub} ${styles.accountHub} u-motion-screen`}>
      <div className={styles.identityCard}>
        <span className={styles.identityMark} aria-hidden="true">
          {(email ?? schoolName).trim().charAt(0).toUpperCase() || "U"}
        </span>
        <span className={styles.identityText}>
          <span className={styles.identityName}>{email ?? "Compte connecté"}</span>
          <span className={styles.identityMeta}>{ROLE_LABEL[role]} · {schoolName}</span>
        </span>
      </div>
      <SettingsSection id="profil" title="Profil">
        <SettingRow label="Adresse e-mail" icon="mail" value={email ?? "Compte connecté"} />
        <SettingRow label="Rôle" icon="user" value={ROLE_LABEL[role]} />
        <SettingRow label="Établissement" icon="building" value={schoolName} />
        <SettingRow
          label="Langue" icon="globe"
          hint="Définie par l’établissement"
          value={localeLabel(locale)}
          href={
            role === "director" || role === "admin"
              ? `/${slug}/settings?section=localisation`
              : undefined
          }
        />
      </SettingsSection>

      <SettingsSection
        id="apparence"
        title="Apparence"
        hint="Le thème change les couleurs, pas la disposition. Ton choix est gardé sur cet appareil pour ton compte ; à la déconnexion, l’écran de connexion revient au thème clair."
      >
        <ThemeSelector userKey={email} />
      </SettingsSection>

      <SettingsSection id="securite-compte" title="Sécurité">
        <SettingRow
          label="Mot de passe" icon="lock"
          hint="12 caractères minimum"
          value="••••••••"
          onClick={() => setPasswordOpen(true)}
        />
        <SettingRow label="Session actuelle" icon="shield" hint="Connecté sur cet appareil" value="Active" />
      </SettingsSection>

      <SettingsSection
        id="notifications-compte"
        title="Notifications"
        hint="Comment vous recevez les informations importantes."
      >
        <NotificationPrefs />
      </SettingsSection>

      <SettingsSection id="parametres-etablissement" title="Établissement">
        <SettingRow
          label="Paramètres de l’établissement" icon="building"
          hint={settingsHint}
          href={`/${slug}/settings`}
        />
      </SettingsSection>

      <PasswordSheet isOpen={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}

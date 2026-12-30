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
  const canOpenSettings =
    role === "director" || role === "admin" || role === "accountant" || role === "registrar";

  return (
    <div className={styles.hub}>
      <SettingsSection id="profil" title="Profil">
        <SettingRow label="Adresse e-mail" value={email ?? "Compte connecté"} />
        <SettingRow label="Rôle" value={ROLE_LABEL[role]} />
        <SettingRow label="Établissement" value={schoolName} />
        <SettingRow
          label="Langue"
          hint="Définie par l’établissement"
          value={localeLabel(locale)}
          href={
            role === "director" || role === "admin"
              ? `/${slug}/settings?section=localisation`
              : undefined
          }
        />
      </SettingsSection>

      <SettingsSection id="securite-compte" title="Sécurité">
        <SettingRow
          label="Mot de passe"
          hint="12 caractères minimum"
          value="••••••••"
          onClick={() => setPasswordOpen(true)}
        />
        <SettingRow label="Session actuelle" hint="Connecté sur cet appareil" value="Active" />
      </SettingsSection>

      <SettingsSection
        id="notifications-compte"
        title="Notifications"
        hint="Comment vous recevez les informations importantes."
      >
        <NotificationPrefs />
      </SettingsSection>

      {canOpenSettings ? (
        <SettingsSection id="parametres-etablissement" title="Établissement">
          <SettingRow
            label="Paramètres de l’établissement"
            hint={
              role === "accountant"
                ? "Licence et données"
                : role === "registrar"
                  ? "Année scolaire"
                  : "École, accès, licence, données"
            }
            href={`/${slug}/settings`}
          />
        </SettingsSection>
      ) : null}

      <PasswordSheet isOpen={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}

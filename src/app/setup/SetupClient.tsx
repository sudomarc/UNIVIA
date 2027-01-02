"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import UniviaLogo from "@/components/brand/UniviaLogo";
import QRCode from "qrcode";
import {
  advanceOnboarding,
  authenticateLocalAdmin,
  createBrowserOnboardingStorage,
  initialOnboardingState,
  isValidLocalDnsName,
  probeAuthenticatedAdmin,
  probeCloud,
  probeLocalServer,
  validatePasswordChoice,
  createBrowserRevocationCache,
  fetchRevocationList,
  verifyLicenseToken,
  UNIVIA_LICENSE_PUBLIC_KEY_B64URL,
  type OnboardingState,
} from "@/lib/desktop-onboarding";
import styles from "./setup.module.css";

const LICENSE_PUBLIC_KEY = UNIVIA_LICENSE_PUBLIC_KEY_B64URL;
const EMPTY_ONBOARDING_STATE = initialOnboardingState();

type NativeProvisionResponse = {
  baseUrl: string;
  installationId: string;
  setupToken: string;
  caCertificateUrl: string;
  firewallConfigured: boolean;
};

type TauriWindow = Window & {
  __TAURI__?: {
    core?: {
      invoke?: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
};

function getNativeInvoke() {
  if (typeof window === "undefined") return null;
  return (window as TauriWindow).__TAURI__?.core?.invoke ?? null;
}

function subscribeToOnboardingStorage(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

const STEP_LABELS = [
  ["license_pending", "Activation"],
  ["password", "Mot de passe"],
  ["mode_selected", "Mode"],
  ["environment", "Connexion"],
  ["admin", "Administrateur"],
  ["readiness_checked", "Vérification"],
  ["scanner_setup", "Scanner"],
  ["tour", "Prise en main"],
] as const;

const LICENSE_ERRORS: Record<string, string> = {
  public_key_unavailable: "La validation des licences n’est pas encore configurée pour cette installation.",
  invalid_format: "Cette clé n’a pas le format attendu. Vérifiez le document reçu.",
  invalid_encoding: "Cette clé est illisible. Copiez-la à nouveau sans la modifier.",
  invalid_signature: "Cette clé n’est pas authentique ou a été modifiée.",
  invalid_claims: "Cette clé ne contient pas les informations attendues.",
  school_mismatch: "Cette licence ne correspond pas à l’établissement configuré.",
  verification_unavailable: "La vérification sécurisée est momentanément indisponible.",
};

function isEnvironmentStep(state: OnboardingState) {
  return state.step === "mode_selected" || state.step === "local_server_verified" || state.step === "cloud_verified";
}

/**
 * Récupère la liste signée de révocation depuis la source officielle
 * (#646), avec copie vérifiée en cache pour le hors ligne. Sans liste
 * fraîche vérifiable, l'activation est refusée : jamais de liste vide
 * silencieuse qui laisserait passer une licence révoquée.
 */
async function loadRevocationList(): Promise<
  { ok: true; token: string; revokedLicenseIds: string[] } | { ok: false }
> {
  const cache = createBrowserRevocationCache();
  const cached = await cache.load();
  const result = await fetchRevocationList({ cached });
  if (!result.ok) return { ok: false };
  cache.save(result.list);
  return { ok: true, token: result.list.token, revokedLicenseIds: result.list.revokedLicenseIds };
}

export default function SetupClient() {
  const storedState = useSyncExternalStore(
    subscribeToOnboardingStorage,
    () => createBrowserOnboardingStorage().load(),
    () => null
  );
  const [stateOverride, setStateOverride] = useState<OnboardingState | null>(null);
  const localSession = useRef<{ token: string; expiresAt: string; userId: string } | null>(null);
  const verifiedLicenseToken = useRef<string | null>(null);
  const [hasLocalSession, setHasLocalSession] = useState(false);
  const [hasVerifiedLicenseToken, setHasVerifiedLicenseToken] = useState(false);
  const persistedState = stateOverride ?? storedState ?? EMPTY_ONBOARDING_STATE;
  const state = useMemo(() => {
    const needsLocalReauthentication =
      persistedState.mode === "local" &&
      !hasLocalSession &&
      ["admin_activated", "readiness_checked", "scanner_setup", "tour_completed", "ready"].includes(persistedState.step);
    if (!needsLocalReauthentication) return persistedState;
    const recovered = advanceOnboarding(persistedState, { type: "local_session_lost" });
    return recovered.ok ? recovered.state : persistedState;
  }, [hasLocalSession, persistedState]);
  const [licenseToken, setLicenseToken] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [chosenPassword, setChosenPassword] = useState("");
  const [chosenPasswordConfirm, setChosenPasswordConfirm] = useState("");
  const [passwordAlreadyActive, setPasswordAlreadyActive] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [localUsername, setLocalUsername] = useState("");
  const [localPassword, setLocalPassword] = useState("");
  const [initialAdminUsername, setInitialAdminUsername] = useState("direction");
  const [localHostName, setLocalHostName] = useState("");
  const [initialAdminPassword, setInitialAdminPassword] = useState("");
  const [provisioningLicenseToken, setProvisioningLicenseToken] = useState("");
  const [cloudSyncToken, setCloudSyncToken] = useState("");
  const [pendingMigration, setPendingMigration] = useState<
    { mode: "cloud" | "local"; profile: "this_computer" | "dedicated_server" | null } | null
  >(null);
  const [migrationManifest, setMigrationManifest] = useState("");
  const [migrationBackupVerified, setMigrationBackupVerified] = useState(false);
  const [caCertificateUrl, setCaCertificateUrl] = useState<string | null>(null);
  const [localFirewallConfigured, setLocalFirewallConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [scannerPairingError, setScannerPairingError] = useState<string | null>(null);
  const scannerBaseUrl = state.mode === "local"
    ? state.localServer?.baseUrl ?? ""
    : "https://univiaschool.vercel.app";
  const scannerUrl = `${scannerBaseUrl.replace(/\/+$/, "")}/scanner/`;
  const [scannerInstallQr, setScannerInstallQr] = useState<string | null>(null);

  useEffect(() => {
    createBrowserOnboardingStorage().save(state);
  }, [state]);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(scannerUrl, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 220,
      color: { dark: "#102b49", light: "#ffffff" },
    }).then((dataUrl) => {
      if (active) setScannerInstallQr(dataUrl);
    }).catch(() => {
      if (active) setScannerInstallQr(null);
    });
    return () => {
      active = false;
    };
  }, [scannerUrl]);

  const activeSection = useMemo(() => {
    if (state.step === "welcome" || state.step === "license_pending") return "license_pending";
    if (state.step === "license_activated" || state.step === "password_chosen") return "password";
    if (state.step === "mode_selected") return "mode_selected";
    if (isEnvironmentStep(state)) return "environment";
    if (state.step === "admin_activated") return "admin";
    if (state.step === "readiness_checked") return "readiness_checked";
    if (state.step === "scanner_setup") return "scanner_setup";
    return "tour";
  }, [state]);

  function apply(event: Parameters<typeof advanceOnboarding>[1]) {
    const result = advanceOnboarding(state, event);
    if (!result.ok) {
      setError("Cette étape ne peut pas encore être validée. Revenez à l’étape indiquée et réessayez.");
      return false;
    }
    setError(null);
    setNotice(null);
    setStateOverride(result.state);
    return true;
  }

  async function activateLicense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const revocation = await loadRevocationList();
      if (!revocation.ok) {
        setError("La liste de révocation des licences ne peut pas être vérifiée pour le moment. Vérifiez la connexion puis réessayez ; aucune activation n’a été effectuée.");
        return;
      }
      const revokedLicenseIds = revocation.revokedLicenseIds;
      const result = await verifyLicenseToken(licenseToken.trim(), LICENSE_PUBLIC_KEY, {
        revokedLicenseIds,
      });
      if (!result.ok) {
        setError(LICENSE_ERRORS[result.error] ?? "Cette licence ne peut pas être activée.");
        return;
      }
      if (result.license.status === "revoked") {
        setError("Cette licence a été révoquée. Contactez le support UNIVIA.");
        return;
      }
      // Double vérification en ligne auprès du registre Carbone : une
      // licence révoquée puis effacée, ou inconnue du registre, est
      // refusée même si elle est absente de la liste signée.
      const online = await fetch("/api/license/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ license_token: licenseToken.trim() }),
      }).then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) as { error?: string } }))
        .catch(() => ({ ok: false, data: { error: "unreachable" } }));
      if (!online.ok) {
        setError(online.data.error === "revoked"
          ? "Cette licence a été révoquée. Contactez le support UNIVIA."
          : online.data.error === "unknown"
            ? "Cette licence est inconnue du registre UNIVIA. Vérifiez la clé ou contactez le support."
            : "La licence ne peut pas être vérifiée en ligne pour le moment. Vérifiez la connexion puis réessayez ; aucune activation n’a été effectuée.");
        return;
      }
      if (apply({ type: "license_activated", license: result.license })) {
        verifiedLicenseToken.current = licenseToken.trim();
        setHasVerifiedLicenseToken(true);
        setLicenseToken("");
        if (result.license.status === "read_only") {
          setNotice("La licence est expirée depuis plus de 30 jours. Les données resteront accessibles en lecture seule.");
        } else if (result.license.status === "grace") {
          setNotice("La licence est dans sa période de grâce. Renouvelez-la pour conserver les écritures.");
        }
      }
    } finally {
      setPending(false);
    }
  }


  async function choosePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = adminEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Indiquez l’adresse email du compte directeur de l’école.");
      return;
    }
    const passwordError = validatePasswordChoice(chosenPassword, chosenPasswordConfirm);
    if (passwordError) {
      setError({
        too_short: "Choisissez un mot de passe d’au moins 10 caractères.",
        too_long: "Ce mot de passe est trop long.",
        needs_letter: "Le mot de passe doit contenir au moins une lettre.",
        needs_digit: "Le mot de passe doit contenir au moins un chiffre.",
        mismatch: "Les deux mots de passe ne sont pas identiques. Réessayez.",
      }[passwordError]);
      return;
    }
    const token = verifiedLicenseToken.current;
    if (!token) {
      setError("La licence doit être ressaisie après un rechargement avant de choisir le mot de passe. Recommencez la configuration.");
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/setup/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          license_token: token,
          email,
          password: chosenPassword,
          confirm_password: chosenPasswordConfirm,
        }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        if (data.error === "compte_deja_active") {
          setPasswordAlreadyActive(true);
          setError("Ce compte est déjà activé : son mot de passe existe déjà. Continuez et connectez-vous avec votre mot de passe actuel.");
        } else if (data.error === "compte_autre_etablissement") {
          setError("Cet email appartient déjà à une autre école. Utilisez un autre email pour le directeur de cette école. Aucun mot de passe n’a été créé.");
        } else if (data.error === "compte_suspendu" || data.error === "compte_non_directeur") {
          setError("Ce compte ne peut pas devenir le compte directeur de cette école. Utilisez un autre email ou contactez le support. Aucun mot de passe n’a été créé.");
        } else if (data.error === "licence_invalide") {
          setError("La licence ne peut plus être vérifiée. Recommencez la configuration avec une licence valide.");
        } else if (data.error === "revocation_list_unavailable") {
          setError("La liste de révocation des licences ne peut pas être vérifiée pour le moment. Vérifiez la connexion puis réessayez.");
        } else if (data.error === "trop_de_requetes") {
          setError("Trop d’essais. Attendez une minute puis réessayez.");
        } else if (data.error === "etablissement_conflit" || data.error === "slug_etablissement_reserve" || data.error === "slug_etablissement_invalide") {
          setError("L’identifiant de cette école entre en conflit avec une école existante ou réservée. Contactez le support UNIVIA. Aucun mot de passe n’a été créé.");
        } else if (data.error === "etablissement_suspendu") {
          setError("Cette école est suspendue dans UNIVIA. Contacte le support avant de continuer. Aucun mot de passe n’a été créé.");
        } else if (data.error === "licence_revoquee") {
          setError("Cette licence a été révoquée. Contactez le support UNIVIA. Aucun mot de passe n’a été créé.");
        } else if (data.error === "licence_inconnue") {
          setError("Cette licence est inconnue du registre UNIVIA. Vérifiez la clé ou contactez le support. Aucun mot de passe n’a été créé.");
        } else {
          setError("Le mot de passe n’a pas pu être enregistré (" + (data.error || "erreur inconnue") + "). Aucun mot de passe n’a été créé, tu restes à cette étape : réessaie.");
        }
        return;
      }
      // Même mot de passe réutilisé pour le compte Direction local si
      // l'école choisit ensuite ce PC comme serveur : mémoire seulement,
      // jamais persisté.
      setInitialAdminPassword(chosenPassword);
      setChosenPassword("");
      setChosenPasswordConfirm("");
      if (apply({ type: "password_chosen", email })) {
        setNotice("Mot de passe enregistré. C’est celui que vous utiliserez pour vous connecter.");
      }
    } catch {
      setError("Connexion impossible pour le moment. Vérifiez votre connexion puis réessayez.");
    } finally {
      setPending(false);
    }
  }

  function continueWithExistingPassword() {
    const email = adminEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Indiquez l’adresse email du compte directeur de l’école.");
      return;
    }
    setChosenPassword("");
    setChosenPasswordConfirm("");
    apply({ type: "password_chosen", email });
  }

  async function selectDeploymentMode(mode: "cloud" | "local") {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const invoke = getNativeInvoke();
      if (invoke && mode === "cloud") {
        await invoke("set_deployment_mode", { mode, localProfile: null });
      }
      apply({ type: "select_mode", mode });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (message.includes("local_data_migration_required")) {
        setPendingMigration({ mode, profile: null });
      }
      setError(message.includes("local_data_migration_required")
        ? "Une installation locale existe déjà sur cet ordinateur. La bascule est bloquée tant que la migration explicite ci-dessous n’est pas enregistrée."
        : "Le choix du mode n’a pas pu être enregistré par l’application. Réessayez.");
    } finally {
      setPending(false);
    }
  }

  async function selectLocalProfile(profile: "this_computer" | "dedicated_server") {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const invoke = getNativeInvoke();
      if (profile === "this_computer" && !invoke) {
        setError("Pour héberger UNIVIA sur cet ordinateur, ouvrez cet assistant depuis l’application Windows UNIVIA. Depuis un navigateur, choisissez « Serveur dédié existant » pour rejoindre un serveur déjà installé.");
        return;
      }
      if (invoke) {
        await invoke("set_deployment_mode", { mode: "local", localProfile: profile });
      }
      apply({ type: "select_local_profile", profile });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (message.includes("local_data_migration_required")) {
        setPendingMigration({ mode: "local", profile });
      }
      setError(message.includes("local_data_migration_required")
        ? "Cet ordinateur contient déjà une base locale. Un changement de profil exige la migration explicite ci-dessous ; aucune donnée n’a été déplacée."
        : "Le profil local n’a pas pu être enregistré. Réessayez.");
    } finally {
      setPending(false);
    }
  }

  async function recordSourceMigration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invoke = getNativeInvoke();
    if (!invoke || !pendingMigration || !state.schoolId) return;
    if (!/^[a-fA-F0-9]{64}$/.test(migrationManifest.trim()) || !migrationBackupVerified) {
      setError("Indiquez l’empreinte SHA-256 du manifeste de migration et confirmez la sauvegarde vérifiée.");
      return;
    }
    setPending(true);
    try {
      await invoke("record_source_migration", {
        schoolId: state.schoolId,
        fromMode: pendingMigration.mode === "cloud" ? "local" : "cloud",
        toMode: pendingMigration.mode,
        manifestSha256: migrationManifest.trim().toLowerCase(),
        backupVerified: true,
      });
      const target = pendingMigration;
      setPendingMigration(null);
      setMigrationManifest("");
      setMigrationBackupVerified(false);
      setNotice("Migration explicite enregistrée. Vous pouvez maintenant confirmer le nouveau mode ; aucune donnée n’a été déplacée automatiquement.");
      if (target.profile) {
        await selectLocalProfile(target.profile);
      } else {
        await selectDeploymentMode(target.mode);
      }
    } catch {
      setError("La migration n’a pas pu être enregistrée. Vérifiez le manifeste et l’établissement, puis réessayez.");
    } finally {
      setPending(false);
    }
  }

  async function registerAutonomousStartup() {
    const invoke = getNativeInvoke();
    if (!invoke) return;
    setPending(true);
    try {
      await invoke("register_autonomous_startup");
      setNotice("Démarrage autonome activé : le serveur local démarrera avec Windows, sans session utilisateur.");
    } catch {
      setError("Le démarrage autonome n’a pas pu être installé. Un administrateur Windows doit autoriser l’opération ; le serveur reste utilisable via l’application.");
    } finally {
      setPending(false);
    }
  }

  async function provisionThisComputer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state.schoolId || !state.schoolName || state.localProfile !== "this_computer") return;
    const invoke = getNativeInvoke();
    if (!invoke) {
      setError("Le provisioning de cet ordinateur est disponible uniquement depuis l’application Windows UNIVIA.");
      return;
    }
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const token = verifiedLicenseToken.current ?? provisioningLicenseToken.trim();
      if (!token) {
        setError("La licence doit être ressaisie après un rechargement avant de créer le serveur local.");
        return;
      }
      const revocation = await loadRevocationList();
      if (!revocation.ok) {
        setError("La liste de révocation des licences ne peut pas être vérifiée pour le moment. Vérifiez la connexion puis réessayez ; aucun serveur n’a été créé.");
        return;
      }
      const licenseCheck = await verifyLicenseToken(token, LICENSE_PUBLIC_KEY, {
        expectedSchoolId: state.schoolId,
        revokedLicenseIds: revocation.revokedLicenseIds,
      });
      if (!licenseCheck.ok || licenseCheck.license.status === "revoked") {
        setError("La licence ne peut pas être vérifiée pour cet établissement. Réactivez une licence valide.");
        return;
      }
      if (!/^[a-z0-9._-]{3,64}$/.test(initialAdminUsername.trim())) {
        setError("L’identifiant Direction doit contenir 3 à 64 caractères : lettres minuscules, chiffres, point, tiret ou souligné.");
        return;
      }
      if (!isValidLocalDnsName(localHostName)) {
        setError("Indiquez un nom DNS local valide (ex. univia.etablissement.local), résolu par les postes du réseau.");
        return;
      }
      if (initialAdminPassword.length < 10 || initialAdminPassword.length > 200) {
        setError("Le mot de passe Direction doit contenir au moins 10 caractères.");
        return;
      }

      const bootstrapPassword = initialAdminPassword;
      const bootstrapUsername = initialAdminUsername.trim();
      const provision = await invoke<NativeProvisionResponse>("provision_local_server", {
        schoolId: state.schoolId,
        schoolName: state.schoolName,
        licenseToken: token,
        adminUsername: bootstrapUsername,
        adminPassword: bootstrapPassword,
        hostName: localHostName.trim().toLowerCase(),
        revocationListToken: revocation.token,
        cloudSyncToken: cloudSyncToken.trim() ? cloudSyncToken.trim() : null,
      });
      setInitialAdminPassword("");
      setProvisioningLicenseToken("");
      setCloudSyncToken("");
      verifiedLicenseToken.current = null;
      setHasVerifiedLicenseToken(false);
      setSetupToken(provision.setupToken);
      setServerUrl(provision.baseUrl);
      setCaCertificateUrl(provision.caCertificateUrl);
      setLocalFirewallConfigured(provision.firewallConfigured);

      const targetBaseUrl = provision.baseUrl;
      setServerUrl(targetBaseUrl);
      setCaCertificateUrl(`${targetBaseUrl.replace(/\/+$/, "")}/.well-known/univia/ca.cer`);
      const server = await probeLocalServer(targetBaseUrl, state.schoolId, fetch, {
        setupToken: provision.setupToken,
      });
      if (!server.ok) {
        setError("Le serveur a été créé mais son adresse n’a pas encore été vérifiée. Vérifiez le nom réseau du PC et le certificat, puis relancez la vérification.");
        return;
      }
      const verifiedState = advanceOnboarding(state, {
        type: "local_server_verified",
        server: server.server,
      });
      if (!verifiedState.ok) {
        setError("Le serveur répond, mais l’étape de configuration n’a pas pu être validée.");
        return;
      }

      const auth = await authenticateLocalAdmin(
        targetBaseUrl,
        state.schoolId,
        bootstrapUsername,
        bootstrapPassword,
        fetch
      );
      if (auth.ok) {
        localSession.current = {
          token: auth.token,
          expiresAt: auth.expiresAt,
          userId: auth.userId,
        };
        const adminState = advanceOnboarding(verifiedState.state, {
          type: "admin_activated",
          admin: { userId: auth.userId, role: auth.role, schoolId: auth.schoolId },
        });
        if (adminState.ok) {
          setStateOverride(adminState.state);
          setNotice("Serveur local créé. Le certificat racine est approuvé sur cet ordinateur ; installez-le aussi sur les autres postes de l’établissement.");
          return;
        }
      }

      setStateOverride(verifiedState.state);
      setError("Le serveur local est prêt. Connectez-vous avec le compte Direction que vous venez de créer pour terminer.");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      const labels: Record<string, string> = {
        local_server_package_missing: "Le paquet du serveur local manque dans cet installateur. Réinstallez une version complète de UNIVIA.",
        local_tls_provisioner_missing: "Le composant de création TLS manque dans cet installateur. Réinstallez UNIVIA.",
        local_server_start_timeout: "Le serveur local n’a pas démarré. Consultez le journal de diagnostic local avant de réessayer.",
        local_port_already_in_use: "Le port local 47821 est déjà utilisé. Libérez-le ou configurez le service existant avant de continuer.",
        license_invalid: "Le serveur a refusé la licence. Aucune installation locale n’a été validée.",
        another_school_already_installed: "Une autre école est déjà configurée sur cet ordinateur. Ne remplacez pas ses données ; utilisez un poste ou serveur dédié séparé.",
      };
      setError(labels[message] ?? "Le serveur local n’a pas pu être initialisé. Les données existantes n’ont pas été remplacées.");
    } finally {
      setPending(false);
    }
  }

  async function checkLocalServer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state.schoolId) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const pairingCode = setupToken.trim().toLowerCase();
      if (!/^[a-f0-9]{32}$/.test(pairingCode)) {
        setError("Le code d’appairage doit contenir exactement 32 caractères hexadécimaux.");
        return;
      }

      // Chrome/Edge may gate public-to-LAN fetches behind the Local Network
      // Access permission. Querying does not trigger a prompt; the request
      // below is deliberately initiated by this explicit form submission.
      let localNetworkPermission: PermissionState | "unsupported" = "unsupported";
      if (typeof navigator !== "undefined" && navigator.permissions?.query) {
        try {
          const permission = await navigator.permissions.query(
            { name: "local-network" } as unknown as PermissionDescriptor
          );
          localNetworkPermission = permission.state;
        } catch {
          // Older browsers do not recognize the granular permission name.
        }
      }
      if (localNetworkPermission === "denied") {
        setError("L’accès au réseau local est bloqué pour UNIVIA. Dans les paramètres du site de votre navigateur, autorisez « Réseau local », puis revenez vérifier le serveur.");
        return;
      }

      const result = await probeLocalServer(serverUrl.trim(), state.schoolId, fetch, {
        setupToken: pairingCode,
      });
      if (!result.ok) {
        const messages = {
          invalid_url: "Indiquez l’adresse du serveur de votre établissement.",
          tls_required: "La connexion au serveur doit être protégée.",
          unreachable: "Le serveur ne répond pas. Vérifiez qu’il est allumé, que le certificat est approuvé et que l’accès au réseau local est autorisé pour le site UNIVIA dans votre navigateur, puis réessayez.",
          invalid_response: "Le serveur ne fournit pas une installation UNIVIA compatible.",
          school_mismatch: "Ce serveur est associé à un autre établissement.",
          incompatible: "Le serveur doit être mis à jour avant de continuer.",
        };
        setError(messages[result.error]);
        return;
      }
      apply({ type: "local_server_verified", server: result.server });
    } finally {
      setPending(false);
    }
  }

  async function checkCloud() {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await probeCloud();
      if (!result.ok) {
        setError(result.error === "unreachable"
          ? "UNIVIA Cloud est momentanément inaccessible. Vérifiez votre connexion puis réessayez."
          : "UNIVIA Cloud a renvoyé une réponse inattendue.");
        return;
      }
      apply({ type: "cloud_verified" });
    } finally {
      setPending(false);
    }
  }

  async function checkLocalAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state.schoolId || !state.localServer) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await authenticateLocalAdmin(
        state.localServer.baseUrl,
        state.schoolId,
        localUsername.trim(),
        localPassword,
        fetch
      );
      setLocalPassword("");
      if (!result.ok) {
        const messages = {
          invalid_url: "L’adresse du serveur local est invalide.",
          tls_required: "La connexion au serveur doit être protégée par HTTPS.",
          unreachable: "Le serveur local ne répond pas. Vérifiez le réseau puis réessayez.",
          invalid_credentials: "Identifiant ou mot de passe local incorrect.",
          account_locked: "Ce compte est temporairement verrouillé après plusieurs tentatives.",
          not_authorized: "Seul le compte Direction peut terminer cette configuration.",
          invalid_response: "Le serveur local a renvoyé une réponse d’authentification invalide.",
          school_mismatch: "Ce compte appartient à un autre établissement.",
        };
        setError(messages[result.error]);
        return;
      }
      localSession.current = {
        token: result.token,
        expiresAt: result.expiresAt,
        userId: result.userId,
      };
      setHasLocalSession(true);
      apply({
        type: "admin_activated",
        admin: { userId: result.userId, role: result.role, schoolId: result.schoolId },
      });
    } finally {
      setPending(false);
    }
  }

  async function checkAdmin() {
    if (state.mode === "local") return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const endpoint = "/api/auth/context";
      const result = await probeAuthenticatedAdmin(
        endpoint,
        (input, init) => fetch(input, { ...init, credentials: "include" }),
        { expectedSchoolId: state.schoolId }
      );
      if (!result.ok) {
        setError(result.error === "unauthenticated"
          ? "Connectez-vous avec le compte directeur ou administrateur pour continuer."
          : result.error === "school_mismatch"
            ? "Ce compte appartient à un autre établissement que la licence activée."
            : "Le compte administrateur n’a pas pu être vérifié. Réessayez.");
        return;
      }
      apply({
        type: "admin_activated",
        admin: { userId: result.userId, role: result.role, email: result.email, schoolId: result.schoolId },
      });
    } finally {
      setPending(false);
    }
  }

  async function checkReadiness() {
    if (!state.admin) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      let authenticatedFetch: typeof fetch;
      if (state.mode === "local") {
        const session = localSession.current;
        if (!session || Date.parse(session.expiresAt) <= Date.now()) {
          localSession.current = null;
          setHasLocalSession(false);
          const recovered = advanceOnboarding(state, { type: "local_session_lost" });
          if (recovered.ok) setStateOverride(recovered.state);
          setError("La session du serveur local a expiré. Reconnectez-vous pour continuer.");
          return;
        }
        authenticatedFetch = (input, init) => {
          const headers = new Headers(init?.headers);
          headers.set("Authorization", `Bearer ${session.token}`);
          return fetch(input, {
            ...init,
            headers,
            credentials: "omit",
            cache: "no-store",
            redirect: "error",
          });
        };
      } else {
        const cloud = await probeCloud();
        if (!cloud.ok) {
          setError("UNIVIA Cloud ne répond plus. Vérifiez la connexion puis réessayez.");
          return;
        }
        authenticatedFetch = (input, init) =>
          fetch(input, { ...init, credentials: "include" });
      }
      const result = await probeAuthenticatedAdmin(
        state.mode === "local" && state.localServer
          ? `${state.localServer.baseUrl}/api/auth/context`
          : "/api/auth/context",
        authenticatedFetch,
        { expectedSchoolId: state.schoolId }
      );
      if (!result.ok) {
        if (state.mode === "local" && (result.error === "unauthenticated" || result.error === "school_mismatch")) {
          localSession.current = null;
          setHasLocalSession(false);
          const recovered = advanceOnboarding(state, { type: "local_session_lost" });
          if (recovered.ok) setStateOverride(recovered.state);
          setError("La session du serveur local n’est plus valide. Reconnectez-vous pour continuer.");
          return;
        }
        setError("La session administrateur n’est plus valide. Reconnectez-vous puis réessayez.");
        return;
      }
      if (result.userId !== state.admin.userId) {
        setError("La session administrateur n’est plus valide. Reconnectez-vous puis réessayez.");
        return;
      }
      apply({ type: "readiness_checked" });
    } finally {
      setPending(false);
    }
  }

  async function pairScanner() {
    if (!scannerBaseUrl || !state.schoolId) return;
    setPending(true);
    setScannerPairingError(null);
    setError(null);
    setNotice(null);
    try {
      const local = state.mode === "local";
      const loginResponse = await fetch(local
        ? `${scannerBaseUrl.replace(/\/+$/, "")}/api/setup/scanner/pair`
        : "/api/setup/scanner/pair", {
        method: "POST",
        credentials: local ? "omit" : "include",
        cache: "no-store",
        redirect: "error",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(local ? { Authorization: `Bearer ${localSession.current?.token ?? ""}` } : {}),
        },
        body: JSON.stringify({
          expectedSchoolId: state.schoolId,
          expectedUserId: state.admin?.userId,
        }),
      });
      if (loginResponse.status === 401) {
        setScannerPairingError("Connectez-vous d’abord à UNIVIA Cloud avec le compte de l’établissement.");
        return;
      }
      if (!loginResponse.ok) {
        setScannerPairingError("Le compte connecté n’est pas autorisé pour le pointage de cet établissement.");
        return;
      }
      const login = await loginResponse.json() as { userId?: unknown; role?: unknown; schoolId?: unknown };
      if (
        typeof login.userId !== "string" ||
        login.userId !== state.admin?.userId ||
        login.schoolId !== state.schoolId ||
        (login.role !== "admin" && login.role !== "director")
      ) {
        setScannerPairingError("Ce compte n’est pas autorisé pour le pointage de cet établissement.");
        return;
      }

      // Vérification sans écriture métier : la route de contexte confirme rôle et tenant.
      // Un scan réel reste nécessaire pour prouver caméra, carte et flux de présence.
      const pairedBaseUrl = scannerBaseUrl;
      const result = advanceOnboarding(state, {
        type: "scanner_setup",
        scanner: {
          status: "paired",
          verifiedAt: new Date().toISOString(),
          baseUrl: pairedBaseUrl,
          userId: login.userId,
        },
      });
      if (!result.ok) {
        setScannerPairingError("L’appairage n’a pas pu être enregistré dans cette configuration.");
        return;
      }
      setStateOverride(result.state);
      setNotice("Compte de pointage authentifié et établissement confirmé. Aucun scan de présence n’a été créé ; testez le scan réel dans l’application scanner.");
    } catch {
      setScannerPairingError(
        state.mode === "local"
          ? "Le serveur local est inaccessible. En mode local, le scanner doit être connecté au Wi‑Fi du même établissement."
          : "UNIVIA Cloud est momentanément inaccessible. Vérifiez la connexion puis réessayez."
      );
    } finally {
      setPending(false);
    }
  }

  function skipScannerSetup() {
    const result = advanceOnboarding(state, {
      type: "scanner_setup",
      scanner: {
        status: "skipped",
        verifiedAt: new Date().toISOString(),
        baseUrl: scannerBaseUrl || "https://univiaschool.vercel.app",
      },
    });
    if (!result.ok) {
      setError("Cette étape ne peut pas être passée dans l’état actuel de la configuration.");
      return;
    }
    setStateOverride(result.state);
    setScannerPairingError(null);
    setNotice("Vous pourrez appairer le scanner plus tard. Un rappel restera visible dans l’accueil jusqu’à la confirmation du compte de pointage.");
  }

  if (state.step === "welcome") {
    return (
      <main className={styles.welcome}>
        <div className={styles.welcomePanel}>
          <UniviaLogo variant="light" size={56} />
          <p className={styles.eyebrow}>PREMIÈRE CONFIGURATION</p>
          <h1>Votre établissement, prêt à travailler.</h1>
          <p className={styles.intro}>
            Configurez UNIVIA en quelques étapes. Vous choisirez ensuite si votre équipe travaille
            avec un serveur dans l’établissement ou directement avec UNIVIA Cloud.
          </p>
          <button className={styles.primaryButton} type="button" onClick={() => apply({ type: "begin_license" })}>
            Commencer la configuration <span aria-hidden="true">→</span>
          </button>
          <p className={styles.support}>Besoin d’aide ? <Link href="/login">Accéder à la connexion</Link></p>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.shell}>
      <aside className={styles.sidebar} aria-label="Progression de la configuration">
        <UniviaLogo variant="light" size={38} />
        <div className={styles.sideCopy}>
          <p className={styles.eyebrow}>CONFIGURATION</p>
          <p>Un espace fiable pour chaque équipe.</p>
        </div>
        <ol className={`${styles.progress} u-cascade`}>
          {STEP_LABELS.map(([key, label], index) => {
            const active = activeSection === key;
            const completed = STEP_LABELS.findIndex(([item]) => item === activeSection) > index;
            return (
              <li key={key} className={`${active ? styles.progressActive : ""} ${completed ? styles.progressCompleted : ""}`}>
                <span aria-hidden="true">{completed ? "✓" : index + 1}</span>{label}
              </li>
            );
          })}
        </ol>
        <p className={styles.sidebarNote}>Vos données restent dans la source de vérité que vous choisissez.</p>
        <button className={styles.secondaryButton} type="button" onClick={() => {
          localSession.current = null;
          setHasLocalSession(false);
          verifiedLicenseToken.current = null;
          setHasVerifiedLicenseToken(false);
          setLocalPassword("");
          setInitialAdminPassword("");
          setProvisioningLicenseToken("");
          setSetupToken("");
          setServerUrl("");
          setCaCertificateUrl(null);
          setLocalFirewallConfigured(null);
          createBrowserOnboardingStorage().clear();
          setStateOverride(initialOnboardingState());
          setError(null);
          setNotice(null);
        }}>
          Recommencer la configuration
        </button>
      </aside>

      <section key={state.step} className={`${styles.content} u-motion-screen`} aria-live="polite">
        {error ? <div className={styles.alertError} role="alert">{error}</div> : null}
        {notice ? <div className={styles.alertNotice} role="status">{notice}</div> : null}
        {pendingMigration ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>MIGRATION EXPLICITE</p>
            <h1>Changer de source de vérité</h1>
            <p className={styles.lead}>Aucune bascule automatique n’a lieu, y compris en panne réseau. Exportez d’abord le paquet de migration depuis le serveur local (Direction), vérifiez-le, puis enregistrez son empreinte ici. La base actuelle n’est ni déplacée ni supprimée par cette étape.</p>
            <form onSubmit={recordSourceMigration} className={styles.form}>
              <label htmlFor="migration-manifest">Empreinte SHA-256 du manifeste de migration</label>
              <input id="migration-manifest" required minLength={64} maxLength={64} pattern="[A-Fa-f0-9]{64}" value={migrationManifest} onChange={(event) => setMigrationManifest(event.target.value.trim())} autoComplete="off" />
              <label>
                <input type="checkbox" checked={migrationBackupVerified} onChange={(event) => setMigrationBackupVerified(event.target.checked)} />{" "}
                Sauvegarde vérifiée et plan de retour prêts
              </label>
              <button className={styles.primaryButton} type="submit" disabled={pending}>
                Enregistrer la migration explicite →
              </button>
            </form>
          </section>
        ) : null}

        {state.step === "license_pending" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 1 · LICENCE</p>
            <h1>Activez la licence de votre établissement</h1>
            <p className={styles.lead}>La licence est liée à une seule école et à sa durée de service. Elle ne contient pas votre mot de passe.</p>
            <form onSubmit={activateLicense} className={styles.form}>
              <label htmlFor="license">Clé d’activation</label>
              <textarea
                id="license"
                required
                rows={4}
                value={licenseToken}
                onChange={(event) => setLicenseToken(event.target.value.replace(/\s+/g, ""))}
                placeholder="Collez ici la clé reçue par votre établissement"
                autoComplete="off"
                spellCheck={false}
              />
              <p className={styles.hint}>La clé est vérifiée localement. Elle n’est pas enregistrée ni ajoutée aux journaux.</p>
              <button className={styles.primaryButton} type="submit" disabled={pending}>
                {pending ? "Vérification…" : "Vérifier la licence"} <span aria-hidden="true">→</span>
              </button>
            </form>
          </section>
        ) : null}

        {state.step === "license_activated" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 2 · MOT DE PASSE</p>
            <h1>Choisis ton mot de passe</h1>
            <p className={styles.lead}>Licence activée pour {state.schoolName}. Choisis maintenant le mot de passe du compte directeur. C’est simple : au moins 10 caractères, avec des lettres et un chiffre.</p>
            <form onSubmit={choosePassword} className={styles.form}>
              <label htmlFor="admin-email">Email du compte directeur</label>
              <input id="admin-email" type="email" required autoComplete="username" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} placeholder="directeur@ecole.example" />
              <label htmlFor="chosen-password">Mot de passe</label>
              <input id="chosen-password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" value={chosenPassword} onChange={(event) => setChosenPassword(event.target.value)} />
              <label htmlFor="chosen-password-confirm">Répète le mot de passe</label>
              <input id="chosen-password-confirm" type="password" required minLength={10} maxLength={200} autoComplete="new-password" value={chosenPasswordConfirm} onChange={(event) => setChosenPasswordConfirm(event.target.value)} />
              <p className={styles.hint}>Note-le dans un endroit sûr. Il n’est jamais affiché ni enregistré en clair.</p>
              <button className={styles.primaryButton} type="submit" disabled={pending}>
                {pending ? "Enregistrement…" : "Continuer"} <span aria-hidden="true">→</span>
              </button>
              {passwordAlreadyActive ? (
                <button className={styles.secondaryButton} type="button" disabled={pending} onClick={continueWithExistingPassword}>
                  Continuer avec mon mot de passe actuel
                </button>
              ) : null}
            </form>
          </section>
        ) : null}

        {state.step === "password_chosen" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 3 · CHOIX DU MODE</p>
            <h1>Comment votre établissement va-t-il travailler ?</h1>
            <p className={styles.lead}>Ce choix définit la source de vérité. Il ne changera pas automatiquement si le réseau devient indisponible.</p>
            <div className={styles.modeGrid}>
              <button className={styles.modeCard} type="button" onClick={() => void selectDeploymentMode("local")}>
                <span className={styles.modeIcon} aria-hidden="true">⌂</span>
                <strong>Nous avons un serveur dans l’établissement</strong>
                <span>Les équipes travaillent sur le réseau local. Les données se synchronisent vers le cloud lorsque vous le décidez.</span>
              </button>
              <button className={styles.modeCard} type="button" onClick={() => void selectDeploymentMode("cloud")}>
                <span className={styles.modeIcon} aria-hidden="true">◌</span>
                <strong>Nous utilisons UNIVIA Cloud</strong>
                <span>Aucun serveur à installer. L’espace de travail utilise directement le service cloud.</span>
              </button>
            </div>
          </section>
        ) : null}

        {state.step === "mode_selected" && state.mode === "local" && !state.localProfile ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 4 · HÉBERGEMENT LOCAL</p>
            <h1>Où se trouvera le serveur de votre établissement ?</h1>
            <p className={styles.lead}>La base de données restera sur le serveur local. Choisissez l’emplacement réel ; une panne du réseau ne déclenchera jamais de bascule vers le Cloud.</p>
            <div className={styles.modeGrid}>
              <button className={styles.modeCard} type="button" disabled={pending} onClick={() => void selectLocalProfile("this_computer")}>
                <span className={styles.modeIcon} aria-hidden="true">⌂</span>
                <strong>Cet ordinateur</strong>
                <span>Ce PC Windows héberge la base de l’école et reste allumé pour les autres postes.</span>
              </button>
              <button className={styles.modeCard} type="button" disabled={pending} onClick={() => void selectLocalProfile("dedicated_server")}>
                <span className={styles.modeIcon} aria-hidden="true">▣</span>
                <strong>Serveur dédié existant</strong>
                <span>Un serveur physique déjà géré par l’établissement héberge UNIVIA dans un espace isolé.</span>
              </button>
            </div>
          </section>
        ) : null}

        {state.step === "mode_selected" && state.mode === "local" && state.localProfile === "this_computer" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 4 · INSTALLATION LOCALE</p>
            <h1>Configurer cet ordinateur comme serveur UNIVIA</h1>
            <p className={styles.lead}>UNIVIA crée une base séparée, une identité HTTPS et le premier compte Direction. Il ne remplace pas les autres applications de ce PC.</p>
            <form onSubmit={provisionThisComputer} className={styles.form}>
              <label htmlFor="initial-admin-username">Identifiant du compte Direction</label>
              <input id="initial-admin-username" required minLength={3} maxLength={64} autoComplete="username" value={initialAdminUsername} onChange={(event) => setInitialAdminUsername(event.target.value)} />
              <label htmlFor="initial-admin-password">Mot de passe du compte Direction</label>
              <input id="initial-admin-password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" value={initialAdminPassword} onChange={(event) => setInitialAdminPassword(event.target.value)} />
              {!hasVerifiedLicenseToken ? (
                <>
                  <label htmlFor="provision-license">Clé de licence (requise après un rechargement)</label>
                  <textarea id="provision-license" required rows={3} value={provisioningLicenseToken} onChange={(event) => setProvisioningLicenseToken(event.target.value.replace(/\s+/g, ""))} autoComplete="off" spellCheck={false} />
                </>
              ) : null}
              <label htmlFor="cloud-sync-token">Jeton de synchronisation Cloud (facultatif)</label>
              <input id="cloud-sync-token" type="password" autoComplete="off" value={cloudSyncToken} onChange={(event) => setCloudSyncToken(event.target.value.trim())} placeholder="Fourni par UNIVIA après activation de la licence" />
              <p className={styles.hint}>Sans ce jeton, le serveur local fonctionne normalement ; la synchronisation quotidienne vers la projection Cloud démarrera dès qu’il sera configuré par la Direction. Il n’est jamais affiché ni journalisé.</p>
              <label htmlFor="local-host-name">Nom DNS local du serveur</label>
              <input id="local-host-name" type="text" required value={localHostName} onChange={(event) => setLocalHostName(event.target.value.toLowerCase())} placeholder="univia.etablissement.local" autoComplete="off" />
              <p className={styles.hint}>Ce nom doit être résolu par les postes de l’établissement (DNS interne ou entrée DNS locale). Le certificat HTTPS sera émis pour ce nom précis.</p>
              <p className={styles.hint}>Le mot de passe est transmis une seule fois au serveur, puis stocké sous forme de vérificateur scrypt. La licence est vérifiée à nouveau par le serveur avant l’ouverture du port. L’application configure le pare-feu privé si Windows autorise cette opération.</p>
              <button className={styles.primaryButton} type="submit" disabled={pending}>
                {pending ? "Création du serveur sécurisé…" : "Créer le serveur sur cet ordinateur →"}
              </button>
            </form>
          </section>
        ) : null}

        {state.step === "mode_selected" && state.mode === "local" && state.localProfile === "dedicated_server" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 4 · SERVEUR DÉDIÉ</p>
            <h1>Reliez le serveur de votre établissement</h1>
            <p className={styles.lead}>L’administrateur informatique doit avoir installé UNIVIA dans un espace isolé et communiqué son adresse HTTPS et son code d’appairage. La découverte réseau ne donne aucun droit d’administration.</p>
            <form onSubmit={checkLocalServer} className={styles.form}>
              <label htmlFor="server-url">Adresse HTTPS du serveur</label>
              <input id="server-url" type="url" required value={serverUrl || state.localServer?.baseUrl || ""} onChange={(event) => setServerUrl(event.target.value)} placeholder="https://serveur-de-lecole.local:47821" autoComplete="url" />
              <label htmlFor="setup-token">Code d’appairage (affiché par l’installateur serveur)</label>
              <input id="setup-token" type="text" required minLength={32} maxLength={32} pattern="[A-Fa-f0-9]{32}" value={setupToken} onChange={(event) => setSetupToken(event.target.value.trim())} placeholder="Code hexadécimal de 32 caractères" autoComplete="off" />
              <p className={styles.hint}>La vérification confirme le certificat HTTPS, l’identité de l’installation, l’établissement et le protocole avant d’accepter le serveur. Le navigateur peut demander l’autorisation « Réseau local » pour que le site UNIVIA contacte le serveur de votre établissement ; autorisez-la pour continuer.</p>
              <button className={styles.primaryButton} type="submit" disabled={pending}>
                {pending ? "Vérification…" : "Vérifier le serveur dédié"} <span aria-hidden="true">→</span>
              </button>
            </form>
          </section>
        ) : null}

        {state.step === "mode_selected" && state.mode === "cloud" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 4 · UNIVIA CLOUD</p>
            <h1>Vérifions la connexion à UNIVIA Cloud</h1>
            <p className={styles.lead}>Aucune écriture n’est considérée comme enregistrée tant que le service n’a pas confirmé sa disponibilité.</p>
            <div className={styles.checkRow}><span className={styles.checkIcon} aria-hidden="true">✓</span><div><strong>Licence : {state.schoolName}</strong><p>Établissement identifié par la licence activée.</p></div></div>
            <button className={styles.primaryButton} type="button" onClick={() => void checkCloud()} disabled={pending}>
              {pending ? "Connexion…" : "Vérifier la connexion"} <span aria-hidden="true">→</span>
            </button>
          </section>
        ) : null}

        {isEnvironmentStep(state) && state.step !== "mode_selected" && state.step !== "admin_activated" && state.step !== "readiness_checked" && state.step !== "ready" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 5 · COMPTE ADMINISTRATEUR</p>
            <h1>Activez votre accès administrateur</h1>
            <p className={styles.lead}>Connectez-vous avec l’email du directeur et le mot de passe choisi à l’étape 2.</p>
            <div className={styles.checkRow}><span className={styles.checkIcon} aria-hidden="true">✓</span><div><strong>{state.mode === "local" ? "Serveur local vérifié" : "UNIVIA Cloud vérifié"}</strong><p>{state.schoolName}</p></div></div>
            {state.mode === "local" ? (
              <form className={styles.form} onSubmit={checkLocalAdmin}>
                <label htmlFor="local-username">Identifiant Direction</label>
                <input
                  id="local-username"
                  name="username"
                  required
                  autoComplete="username"
                  value={localUsername}
                  onChange={(event) => setLocalUsername(event.target.value)}
                  placeholder="Identifiant fourni lors de l’installation"
                />
                <label htmlFor="local-password">Mot de passe du serveur</label>
                <input
                  id="local-password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={localPassword}
                  onChange={(event) => setLocalPassword(event.target.value)}
                  placeholder="Mot de passe du compte Direction"
                />
                <p className={styles.hint}>La connexion est vérifiée directement par le serveur local. Le mot de passe et le jeton de session ne sont jamais enregistrés dans l’assistant.</p>
                {state.localServer ? (
                  <div className={styles.checkRow}>
                    <div>
                      <strong>Certificat pour les autres postes</strong>
                      <p><a href={caCertificateUrl || `${state.localServer.baseUrl}/.well-known/univia/ca.cer`} rel="noreferrer">Télécharger le certificat racine UNIVIA (.cer)</a>. L’administrateur doit récupérer la copie publique sur le PC serveur et la distribuer hors bande aux autres postes. Ne l’installez pas avant d’avoir vérifié son empreinte.</p>
                      {localFirewallConfigured === false ? <p>Le pare-feu n’a pas pu être configuré automatiquement. Autorisez TCP 47821 uniquement sur le profil réseau privé de Windows.</p> : null}
                    </div>
                  </div>
                ) : null}
                <button className={styles.primaryButton} type="submit" disabled={pending}>
                  {pending ? "Connexion sécurisée…" : "Vérifier le compte Direction →"}
                </button>
              </form>
            ) : (
              <div className={styles.actions}>
                <Link className={styles.secondaryButton} href="/login?next=%2Fsetup">Ouvrir la connexion</Link>
                <button className={styles.primaryButton} type="button" onClick={() => void checkAdmin()} disabled={pending}>{pending ? "Vérification…" : "J’ai terminé la connexion →"}</button>
              </div>
            )}
          </section>
        ) : null}

        {state.step === "admin_activated" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 6 · VÉRIFICATION</p>
            <h1>Vérifions que tout est prêt</h1>
            <div className={styles.checkList}>
              <div><span className={styles.checkIcon} aria-hidden="true">✓</span><span>Licence associée à {state.schoolName}</span></div>
              <div><span className={styles.checkIcon} aria-hidden="true">✓</span><span>Mode {state.mode === "local" ? "serveur local" : "UNIVIA Cloud"} sélectionné</span></div>
              <div><span className={styles.checkIcon} aria-hidden="true">✓</span><span>Compte {state.admin?.role === "director" ? "directeur" : "administrateur"} authentifié</span></div>
            </div>
            <button className={styles.primaryButton} type="button" onClick={() => void checkReadiness()} disabled={pending}>{pending ? "Vérification…" : "Continuer vers le scanner →"}</button>
          </section>
        ) : null}

        {state.step === "readiness_checked" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 7 · SCANNER MOBILE</p>
            <h1>Installez le scanner de présence</h1>
            <p className={styles.lead}>
              Ouvrez le scanner sur le téléphone de l’agent. En mode {state.mode === "local" ? "local, le téléphone doit rejoindre le réseau Wi‑Fi de l’établissement" : "Cloud, le téléphone doit avoir accès à Internet"}. L’installation est une PWA : aucun compte App Store ou Play Store n’est requis.
            </p>
            <div className={styles.scannerInstall}>
              {scannerInstallQr ? (
                <a href={scannerUrl} target="_blank" rel="noreferrer" aria-label={`Ouvrir l’installation du scanner pour ${state.schoolName ?? "cet établissement"}`}>
                  {/* The QR is an in-memory data URL with no tenant or credential. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={scannerInstallQr} width={220} height={220} alt={`QR code pour ouvrir le scanner de ${state.schoolName ?? "cet établissement"}`} />
                </a>
              ) : <p role="status">Préparation du QR code…</p>}
              <div>
                <strong>Scanner UNIVIA · application web installable</strong>
                <p>{state.schoolName}</p>
                <p>Scannez ce code ou ouvrez le lien direct sur le téléphone :</p>
                <a href={scannerUrl} target="_blank" rel="noreferrer">{scannerUrl}</a>
                {state.mode === "local" ? <p className={styles.hint}>Cette adresse locale est réservée au réseau de l’établissement. Si le QR ne s’ouvre pas hors du Wi‑Fi de l’école, ouvrez le lien une fois connecté au réseau interne.</p> : null}
                <p className={styles.hint}>Utilisez l’adresse HTTPS. Sur Android, ouvrez le menu du navigateur puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».</p>
                <p className={styles.hint}>Le QR ne contient aucune donnée d’établissement ni aucun identifiant.</p>
              </div>
            </div>
            <p className={styles.hint}>{state.mode === "local" ? "L’appairage est facultatif et s’effectue directement sur le serveur de l’établissement. La confirmation du compte ne remplace pas un test de scan réel." : "La confirmation du compte ne remplace pas un test de scan réel avec la caméra et une carte QR."}</p>
            {state.mode === "local" && state.localServer ? (
              <a className={styles.secondaryButton} href={scannerUrl} target="_blank" rel="noreferrer">Ouvrir le scanner local →</a>
            ) : null}
            {scannerPairingError ? <div className={styles.alertError} role="alert">{scannerPairingError}</div> : null}
            {state.mode === "cloud" || (state.mode === "local" && state.admin?.role === "admin") ? <div className={`${styles.form} ${styles.scannerActions}`}>
              {state.admin?.role === "admin" || state.admin?.role === "director" ? (
                <>
                  <p className={styles.hint}>{state.mode === "local" ? "La vérification du compte local s’effectue sur le serveur de l’établissement. Connectez-vous dans le scanner depuis le téléphone." : "Votre session d’établissement est déjà vérifiée. Le serveur confirmera à nouveau le compte, son rôle et son appartenance à l’établissement avant l’appairage."}</p>
                  <button className={styles.primaryButton} type="button" disabled={pending} onClick={() => void pairScanner()}>
                    {pending ? "Vérification du compte…" : "Vérifier le compte connecté →"}
                  </button>
                </>
              ) : (
                <>
                  <p className={styles.hint}>{state.admin ? "L’appairage requiert une session directeur ou administrateur de cet établissement. Le compte d’agent reste utilisé dans l’application scanner." : "Connectez-vous avec un compte directeur ou administrateur de cet établissement pour vérifier l’appairage."}</p>
                  <Link className={styles.secondaryButton} href="/login?next=%2Fsetup">{state.admin ? "Changer de compte" : "Ouvrir la connexion"}</Link>
                </>
              )}
            </div> : null}
            <div className={styles.actions}>
              <button className={styles.secondaryButton} type="button" disabled={pending} onClick={skipScannerSetup}>Passer cette étape</button>
              <button className={styles.primaryButton} type="button" disabled={pending} onClick={() => apply({ type: "complete_tour" })}>Continuer vers la visite →</button>
            </div>
          </section>
        ) : null}

        {state.step === "scanner_setup" ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>ÉTAPE 8 · PRISE EN MAIN</p>
            <h1>Découvrez les premières actions utiles</h1>
            <p className={styles.lead}>Cette visite est facultative. Vous pourrez la reprendre depuis l’aide de votre espace.</p>
            <div className={styles.tourGrid}>
              <div><span>01</span><strong>Votre file de travail</strong><p>Retrouvez les tâches qui nécessitent votre attention.</p></div>
              <div><span>02</span><strong>Vos équipes</strong><p>Invitez chaque collaborateur avec son propre accès.</p></div>
              <div><span>03</span><strong>État de connexion</strong><p>Consultez toujours la source de vérité et la synchronisation.</p></div>
            </div>
            <div className={styles.actions}>
              <button className={styles.secondaryButton} type="button" onClick={() => apply({ type: "skip_tour" })}>Passer la visite</button>
              <button className={styles.primaryButton} type="button" onClick={() => apply({ type: "complete_tour" })}>Commencer la visite →</button>
            </div>
          </section>
        ) : null}

        {(state.step === "tour_completed" || state.step === "ready") ? (
          <section className={styles.card}>
            <p className={styles.eyebrow}>CONFIGURATION TERMINÉE</p>
            <h1>Votre établissement est prêt.</h1>
            <p className={styles.lead}>Vous pouvez maintenant ouvrir votre espace de travail. Le mode choisi reste explicite : aucune bascule silencieuse vers une autre source de données.</p>
            <div className={styles.readySummary}>
              <div><span>Établissement</span><strong>{state.schoolName}</strong></div>
              <div><span>Mode</span><strong>{state.mode === "local" ? "Serveur local" : "UNIVIA Cloud"}</strong></div>
              <div><span>Accès</span><strong>{state.admin?.email ?? state.admin?.role}</strong></div>
            </div>
            {state.scanner?.status === "paired" ? (
              <div className={styles.checkRow} role="status">
                <span className={styles.checkIcon} aria-hidden="true">✓</span>
                <div>
                  <strong>Compte scanner confirmé</strong>
                  <p>Le serveur a confirmé le compte de pointage pour cet établissement. Effectuez un vrai scan de carte depuis l’application mobile pour vérifier la caméra et l’enregistrement d’une présence.</p>
                  <a href={`${state.scanner.baseUrl.replace(/\/+$/, "")}/scanner/`} target="_blank" rel="noreferrer">Ouvrir le scanner de cet établissement</a>
                </div>
              </div>
            ) : (
              <div className={styles.scannerReminder} role="status">
                <strong>Scanner non appairé</strong>
                <p>Le suivi des présences par QR n’est pas encore prêt sur un téléphone. L’installation peut être reprise depuis le lien « Installer le scanner » sur l’accueil.</p>
                <Link href="/setup">Reprendre l’appairage</Link>
              </div>
            )}
            {state.mode === "local" && state.localProfile === "this_computer" ? (
              <button className={styles.secondaryButton} type="button" disabled={pending} onClick={() => void registerAutonomousStartup()}>
                Démarrer automatiquement avec Windows
              </button>
            ) : null}
            {state.mode === "local" && state.localServer ? (
              <a className={styles.primaryButton} href={state.localServer.baseUrl} rel="noreferrer">Ouvrir le serveur de l’établissement <span aria-hidden="true">→</span></a>
            ) : (
              <Link className={styles.primaryButton} href={state.admin ? "/dashboard" : "/login"}>Ouvrir UNIVIA <span aria-hidden="true">→</span></Link>
            )}
          </section>
        ) : null}
      </section>
    </main>
  );
}

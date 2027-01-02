"use client";

/**
 * Shell disposition 2 (choix Patrick 2027-01-02) : commande centrale,
 * espaces de travail. Rail d'espaces dérivé de la navigation du rôle
 * (aucune entrée perdue), panneau de l'espace actif, barre de commande
 * permanente « Que veux-tu faire ? » (⌘K/Ctrl-K, tap mobile) avec
 * intentions vers les routes existantes. Le thème de l'utilisateur
 * est appliqué ici ; son sélecteur vit dans Mon compte / Paramètres.
 */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { clearThemeDeviceState } from "@/lib/theme";
import {
  getSchoolNavigation,
  getSchoolUtilityNavigation,
  getSchoolWorkspaces,
  isSchoolNavigationItemActive,
  schoolBreadcrumbLabel,
  workspaceForPathname,
  type SchoolNavigationItem,
  type SchoolWorkspace,
  type SchoolWorkspaceId,
} from "@/lib/school-navigation";
import {
  buildCommandItems,
  canSearchStudents,
  moveCommandSelection,
  parseStudentCommand,
  searchCommandItems,
  studentCommandItems,
  type CommandItem,
} from "@/lib/command-palette";
import {
  dedupeByHref,
  parseResume,
  pinnedActions,
  resumeItemForPathname,
  resumeStorageKey,
  serializeResume,
  type ResumeEntry,
} from "@/lib/resume";
import type { SchoolRole } from "@/lib/school-permissions";
import { Button } from "@/components/ui/Button";
import { Cascade, Pressable, ScreenTransition } from "@/components/ui/motion";
import { useThemePreference } from "@/components/ui/ThemeSelector";
import styles from "./SchoolShell.module.css";
import UniviaLogo from "@/components/brand/UniviaLogo";

type Props = {
  children: ReactNode;
  schoolName: string;
  slug: string;
  role: SchoolRole;
  email: string | null;
  /**
   * Mode démo (parité démo = app) : navigation interne interceptée par
   * l'hôte démo au lieu du routeur, aucun appel réseau réel. Sans ces
   * props, le comportement de l'application est inchangé.
   */
  currentPath?: string;
  onNavigate?: (href: string) => void;
  pilotMode?: boolean;
  demoMode?: boolean;
};

type NotificationPreviewRow = {
  id: string;
  title: string;
  body: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: string;
  action_url: string | null;
  created_at: string;
};

type NavigationIconName =
  | "dashboard"
  | "qr"
  | "admissions"
  | "academic-structure"
  | "classes"
  | "attendance"
  | "school-life"
  | "accounting"
  | "subscription"
  | "support"
  | "team"
  | "reports"
  | "settings"
  | "grades"
  | "sessions"
  | "scolarite"
  | "notifications"
  | "menu";

const ROLE_LABEL: Record<SchoolRole, string> = {
  director: "Directeur",
  admin: "Administrateur",
  accountant: "Comptable",
  registrar: "Responsable scolarité",
  teacher: "Enseignant",
  admissions: "Admissions",
  attendance_agent: "Agent de pointage",
};

function NavigationIcon({ name }: { name: NavigationIconName }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "dashboard":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="11" width="7" height="10" rx="1.5" />
          <rect x="3" y="14" width="8" height="7" rx="1.5" />
        </svg>
      );
    case "qr":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="8" height="16" rx="1" />
          <rect x="13" y="4" width="8" height="16" rx="1" />
          <path d="M7 8h4v4H7zM17 8h2m-2 4h2M7 16h10" />
        </svg>
      );
    case "admissions":
      return (
        <svg {...common}>
          <path d="m3 9 9-5 9 5-9 5-9-5Z" />
          <path d="M7 12v5c3.2 2.4 6.8 2.4 10 0v-5m5-3v7" />
          <path d="m9 10 2 2 4-4" />
        </svg>
      );
    case "academic-structure":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="7" height="6" rx="1" />
          <rect x="14" y="4" width="7" height="6" rx="1" />
          <rect x="8.5" y="15" width="7" height="6" rx="1" />
          <path d="M6.5 10v2.5h11V10M12 12.5V15" />
        </svg>
      );
    case "classes":
      return (
        <svg {...common}>
          <path d="M4 21V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v15M2 21h20M9 8h1m4 0h1M9 12h1m4 0h1M10 21v-5h4v5" />
        </svg>
      );
    case "attendance":
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4m8-4v4M3 10h18m-11 5 2 2 4-4" />
        </svg>
      );
    case "school-life":
      return (
        <svg {...common}>
          <path d="m3 9 9-5 9 5-9 5-9-5Z" />
          <path d="M7 12v5c3 2.5 7 2.5 10 0v-5m5-3v7" />
        </svg>
      );
    case "accounting":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 10h18m-13 5h4" />
        </svg>
      );
    case "subscription":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 10h18m-13 5h5" />
        </svg>
      );
    case "support":
      return (
        <svg {...common}>
          <path d="M4 13v-2a8 8 0 0 1 16 0v2" />
          <rect x="3" y="12" width="4" height="7" rx="2" />
          <rect x="17" y="12" width="4" height="7" rx="2" />
          <path d="M17 20h-5" />
        </svg>
      );
    case "team":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m1-12a3 3 0 0 1 0 6m2 1a4 4 0 0 1 3 4v1" />
        </svg>
      );
    case "reports":
      return (
        <svg {...common}>
          <path d="M4 20V4m0 16h17M8 16l4-5 3 2 5-7" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.8Z" />
        </svg>
      );
    case "grades":
      return (
        <svg {...common}>
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      );
    case "sessions":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "scolarite":
      return (
        <svg {...common}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5Z" />
          <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
        </svg>
      );
    case "notifications":
      return (
        <svg {...common}>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
      );
    case "menu":
      return <svg {...common}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
  }
}

const WORKSPACE_ICON: Record<SchoolWorkspaceId, NavigationIconName> = {
  pilotage: "dashboard",
  academique: "classes",
  presence: "attendance",
  finances: "accounting",
  administration: "team",
  rapports: "reports",
  assistance: "support",
};

function itemIcon(rawHref: string): NavigationIconName {
  const href = rawHref.split("?")[0];
  if (href.endsWith("/dashboard")) return "dashboard";
  if (href.endsWith("/teachers/payroll")) return "accounting";
  if (href.endsWith("/timetable")) return "sessions";
  if (href.endsWith("/qr")) return "qr";
  if (href.endsWith("/admissions")) return "admissions";
  if (href.endsWith("/academic-structure")) return "academic-structure";
  if (href.endsWith("/classes")) return "classes";
  if (href.endsWith("/attendance")) return "attendance";
  if (href.endsWith("/school-life")) return "school-life";
  if (href.endsWith("/accounting")) return "accounting";
  if (href.endsWith("/subscription")) return "subscription";
  if (href.endsWith("/team")) return "team";
  if (href.endsWith("/reports")) return "reports";
  if (href.endsWith("/settings")) return "settings";
  if (href.endsWith("/account")) return "team";
  if (href.endsWith("/grades")) return "grades";
  if (href.endsWith("/sessions")) return "sessions";
  if (href.endsWith("/scolarite")) return "scolarite";
  if (href.endsWith("/notifications")) return "notifications";
  if (href.endsWith("/support")) return "support";
  return "support";
}

export default function SchoolShell({
  children,
  schoolName,
  slug,
  role,
  email,
  currentPath,
  onNavigate,
  pilotMode,
  demoMode = false,
}: Props) {
  const routerPathname = usePathname();
  const pathname = currentPath ?? routerPathname;
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [commandIndex, setCommandIndex] = useState(0);
  // Élèves trouvés par nom via l'API tenant /search (gardes serveur :
  // établissement, rôle academic_write, module, rate-limit).
  // Résultats tagués par requête : périmés dès que la saisie change,
  // sans setState synchrone dans l'effet de recherche.
  const [studentResult, setStudentResult] = useState<{
    key: string;
    items: CommandItem[];
  }>({ key: "", items: [] });
  const [studentSearchingKey, setStudentSearchingKey] = useState("");
  const studentSearchSeq = useRef(0);
  const [workspaceSheetOpen, setWorkspaceSheetOpen] = useState(false);
  // Espace choisi dans le rail ; invalidé dès que la page change pour
  // que le panneau suive toujours l'espace de la page courante.
  const [workspaceOverride, setWorkspaceOverride] = useState<{
    id: SchoolWorkspaceId;
    from: string;
  } | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationRows, setNotificationRows] = useState<NotificationPreviewRow[] | null>(null);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const [notificationBusyId, setNotificationBusyId] = useState<string | null>(null);
  const commandButtonRef = useRef<HTMLButtonElement>(null);
  const mobileCommandButtonRef = useRef<HTMLButtonElement>(null);
  const workspaceCloseRef = useRef<HTMLButtonElement>(null);

  // Thème persisté de ce compte (clé par utilisateur) appliqué au shell.
  useThemePreference(email);

  const openCommand = () => {
    setSearchQuery("");
    setCommandIndex(0);
    setAccountMenuOpen(false);
    setNotificationsOpen(false);
    setWorkspaceSheetOpen(false);
    setSearchOpen(true);
  };
  const closeCommand = (restoreFocus = true) => {
    setSearchOpen(false);
    if (!restoreFocus) return;
    // Rendre le focus à la barre visible (desktop ou mobile).
    const target = [commandButtonRef.current, mobileCommandButtonRef.current].find(
      (element) => element && element.offsetParent !== null
    );
    target?.focus();
  };

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => {
          if (!open) {
            setSearchQuery("");
            setCommandIndex(0);
          }
          return !open;
        });
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setAccountMenuOpen(false);
        setNotificationsOpen(false);
        setWorkspaceSheetOpen(false);
      }
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  // Feuille mobile : focus sur la fermeture à l'ouverture.
  useEffect(() => {
    if (workspaceSheetOpen) workspaceCloseRef.current?.focus();
  }, [workspaceSheetOpen]);

  // Commande : le résultat actif reste visible au clavier.
  useEffect(() => {
    if (!searchOpen || commandIndex < 0) return;
    document
      .getElementById(`univia-command-option-${commandIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [searchOpen, commandIndex, searchQuery]);

  const [pending, setPending] = useState<{ href: string; from: string } | null>(null);
  const pendingHref = pending && pending.from === pathname ? pending.href : null;
  const setPendingHref = (href: string) => setPending({ href, from: pathname });
  const navigation = useMemo(
    () => getSchoolNavigation(slug, role, pilotMode),
    [slug, role, pilotMode]
  );
  // Rail d'espaces : dérivé de la navigation du rôle, rien de perdu.
  const workspaces = useMemo(
    () => getSchoolWorkspaces(slug, role, pilotMode),
    [slug, role, pilotMode]
  );
  const currentWorkspace = workspaceForPathname(workspaces, pathname);
  const activeWorkspace =
    (workspaceOverride && workspaceOverride.from === pathname
      ? workspaces.find((workspace) => workspace.id === workspaceOverride.id)
      : undefined) ??
    currentWorkspace ??
    workspaces[0];
  // En démo, l'hôte intercepte les liens du shell pour rester dans la
  // démo (état écran local) ; dans l'app, les liens Next restent natifs.
  const navClick = (href: string, close?: () => void) => (event: { preventDefault: () => void }) => {
    close?.();
    if (onNavigate) {
      event.preventDefault();
      onNavigate(href);
    }
  };
  const current = navigation.find((item) => isSchoolNavigationItemActive(pathname, item.href)) ?? navigation[0];
  // Hub Paramètres / Mon compte / anciennes routes fusionnées : libellé
  // d'en-tête correct même hors navigation quotidienne.
  const currentLabel = schoolBreadcrumbLabel(pathname) ?? current.label;
  // Commande : pages du rôle + utilitaires (Mon compte, Paramètres,
  // Notifications — route du shell pour tous les rôles staff) +
  // intentions. Une intention n'existe que si sa cible est dans cette
  // liste : jamais de page hors rôle, jamais de module gelé.
  const utilityNavigation = getSchoolUtilityNavigation(slug, role);
  // Reprise « où tu étais » (tranche 5) : dernier écran du rôle,
  // local, par compte + établissement. Lu hors React comme le
  // thème (snapshot serveur null, jamais de mismatch).
  const allowedResumeItems = useMemo(
    () => [
      ...navigation,
      ...utilityNavigation,
      { href: `/${slug}/notifications`, label: "Notifications" },
    ],
    // utilityNavigation est reconstruit à chaque rendu, sans état.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigation, slug]
  );
  const resumeKey = resumeStorageKey(email, slug);
  const subscribeResume = useCallback((onChange: () => void) => {
    window.addEventListener("univia-resume-change", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("univia-resume-change", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);
  const readResumeRaw = useCallback(() => {
    if (!resumeKey) return null;
    try {
      return window.localStorage.getItem(resumeKey);
    } catch {
      return null;
    }
  }, [resumeKey]);
  const resumeRaw = useSyncExternalStore(
    subscribeResume,
    readResumeRaw,
    () => null
  );
  const resumeEntry = parseResume(resumeRaw, allowedResumeItems);
  // Enregistrer chaque écran visité (chemin seul, aucun
  // identifiant). Aujourd'hui ne s'enregistre pas : la reprise
  // pointe le dernier vrai écran.
  useEffect(() => {
    if (!resumeKey) return;
    const item = resumeItemForPathname(pathname, allowedResumeItems);
    if (!item) return;
    const entry: ResumeEntry = {
      href: item.href,
      label: item.label,
      workspace: currentWorkspace?.label ?? "",
      at: Date.now(),
    };
    try {
      window.localStorage.setItem(resumeKey, serializeResume(entry));
      window.dispatchEvent(new Event("univia-resume-change"));
    } catch {
      // Écriture impossible : pas de reprise, rien d'autre.
    }
    // currentWorkspace dérive de pathname, déjà en dépendance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, resumeKey, allowedResumeItems]);
  const commandItems = useMemo(() => {
    const seen = new Set(navigation.map((item) => item.href));
    const extras = [
      ...utilityNavigation,
      { href: `/${slug}/notifications`, label: "Notifications" },
    ].filter((item) => !seen.has(item.href));
    return buildCommandItems([...navigation, ...extras], role);
    // utilityNavigation est reconstruit à chaque rendu, sans état.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, slug, role]);
  const localResults = searchCommandItems(commandItems, searchQuery);
  // Intention explicite (« notes Aïcha ») : l'élève d'abord.
  // Nom simple : les pages/intentions d'abord, l'élève ensuite.
  const studentQuery = parseStudentCommand(searchQuery);
  const studentKey =
    searchOpen && studentQuery && canSearchStudents(role)
      ? `${studentQuery.segment}:${studentQuery.term}`
      : "";
  const studentItems = studentResult.key === studentKey ? studentResult.items : [];
  const studentSearching = studentKey !== "" && studentSearchingKey === studentKey;
  // Actions épinglées du rôle + reprise : en tête de la commande
  // vide et dans le panneau Pilotage. Toujours filtrées par la
  // navigation réelle du rôle.
  const pinned = pinnedActions(role, navigation);
  const resumeVisible =
    resumeEntry && resumeEntry.href !== pathname ? resumeEntry : null;
  const emptyQueryHeads: CommandItem[] = searchQuery.trim()
    ? []
    : dedupeByHref([
        ...(resumeVisible
          ? [{
              id: "resume",
              label: `Reprendre : ${resumeVisible.label}`,
              hint: resumeVisible.workspace
                ? `Où tu étais · ${resumeVisible.workspace}`
                : "Où tu étais",
              href: resumeVisible.href,
              kind: "page" as const,
              keywords: "",
            }]
          : []),
        ...pinned.map((item) => ({
          id: `pinned-${item.href}`,
          label: item.label,
          hint: "Action épinglée",
          href: item.href,
          kind: "page" as const,
          keywords: "",
        })),
      ]);
  const headHrefs = new Set(emptyQueryHeads.map((item) => item.href));
  const searchResults = (
    studentQuery?.explicitSegment
      ? [...studentItems, ...localResults]
      : [
          ...emptyQueryHeads,
          ...localResults.filter((item) => !headHrefs.has(item.href)),
          ...studentItems,
        ]
  ).slice(0, 12);

  // Recherche d'élèves débouncée, uniquement pour les rôles autorisés ;
  // le serveur revérifie tenant + rôle à chaque requête.
  useEffect(() => {
    const parsed = parseStudentCommand(searchQuery);
    if (!searchOpen || !parsed || !canSearchStudents(role)) return;
    const key = `${parsed.segment}:${parsed.term}`;
    const seq = ++studentSearchSeq.current;
    const timer = window.setTimeout(() => {
      setStudentSearchingKey(key);
      void (async () => {
        try {
          const response = await fetch(
            `/api/schools/${encodeURIComponent(slug)}/search?q=${encodeURIComponent(parsed.term)}`,
            { credentials: "same-origin", cache: "no-store" }
          );
          if (studentSearchSeq.current !== seq) return;
          if (!response.ok) {
            setStudentResult({ key, items: [] });
            return;
          }
          const body = (await response.json().catch(() => ({}))) as {
            results?: { id: string; kind: string; label: string; detail: string }[];
          };
          if (studentSearchSeq.current !== seq) return;
          const hits = (body.results ?? []).filter((item) => item.kind === "Étudiant");
          setStudentResult({
            key,
            items: studentCommandItems(
              slug,
              hits,
              parsed.segment,
              pilotMode ?? process.env.NEXT_PUBLIC_UNIVIA_PILOT_MODE !== "off"
            ),
          });
        } catch {
          if (studentSearchSeq.current === seq) setStudentResult({ key, items: [] });
        } finally {
          if (studentSearchSeq.current === seq) setStudentSearchingKey("");
        }
      })();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchOpen, searchQuery, slug, role, pilotMode]);
  const activeCommandIndex =
    searchResults.length === 0
      ? -1
      : Math.min(Math.max(commandIndex, 0), searchResults.length - 1);
  // Paramètres pour tous les rôles staff ; le contenu dépend du rôle.
  const canOpenSettings = true;
  const unreadPreviewCount = notificationRows?.filter((item) => item.status !== "read" && item.status !== "archived").length ?? 0;

  async function loadNotificationPreview() {
    setNotificationLoading(true);
    setNotificationError("");
    try {
      const response = await fetch("/api/notifications?limit=6&offset=0", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({})) as { notifications?: NotificationPreviewRow[]; error?: string };
      if (!response.ok || !Array.isArray(payload.notifications)) {
        throw new Error(payload.error ?? "notifications_indisponibles");
      }
      setNotificationRows(payload.notifications);
    } catch {
      setNotificationError("Notifications indisponibles.");
    } finally {
      setNotificationLoading(false);
    }
  }

  function toggleNotifications() {
    const willOpen = !notificationsOpen;
    setNotificationsOpen(willOpen);
    setAccountMenuOpen(false);
    if (willOpen && notificationRows === null && !notificationLoading) {
      void loadNotificationPreview();
    }
  }

  async function markPreviewNotificationRead(id: string) {
    if (notificationBusyId) return;
    setNotificationBusyId(id);
    setNotificationError("");
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read", ids: [id] }),
      });
      if (!response.ok) throw new Error("action_impossible");
      setNotificationRows((items) => items?.map((item) => item.id === id ? { ...item, status: "read" } : item) ?? null);
    } catch {
      setNotificationError("Action impossible.");
    } finally {
      setNotificationBusyId(null);
    }
  }

  function notificationDestination(value: string | null) {
    if (!value) return `/${slug}/notifications`;
    if (value.startsWith("/") && !value.startsWith("//")) return value;
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? url.toString() : `/${slug}/notifications`;
    } catch {
      return `/${slug}/notifications`;
    }
  }

  async function handleLogout() {
    if (demoMode) {
      onNavigate?.("/demo");
      return;
    }
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("logout_failed");
      clearThemeDeviceState();
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Déconnexion impossible. Réessayez.");
      setLoggingOut(false);
    }
  }

  /** Aller à une route du shell (démo interceptée, app via routeur). */
  const goTo = (href: string) => {
    setPendingHref(href);
    setWorkspaceSheetOpen(false);
    if (onNavigate) onNavigate(href);
    else router.push(href);
  };

  const chooseCommand = (item: CommandItem) => {
    closeCommand(false);
    goTo(item.href);
  };

  const onCommandKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setCommandIndex(
        moveCommandSelection(
          activeCommandIndex,
          event.key === "ArrowDown" ? 1 : -1,
          searchResults.length
        )
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      setCommandIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setCommandIndex(Math.max(0, searchResults.length - 1));
    } else if (event.key === "Enter") {
      const item = searchResults[activeCommandIndex];
      if (item) {
        event.preventDefault();
        chooseCommand(item);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeCommand();
    } else if (event.key === "Tab") {
      // Modale : le focus reste dans la commande (flèches + Entrée).
      event.preventDefault();
    }
  };

  /**
   * Rail : un espace à une seule entrée navigue directement (scan en
   * 1 tap) ; sinon le panneau de l'espace s'ouvre (colonne desktop,
   * feuille mobile) sans quitter la page courante.
   */
  const chooseWorkspace = (workspace: SchoolWorkspace) => {
    const only = workspace.items.length === 1 ? workspace.items[0] : null;
    if (only && !only.disabled) {
      goTo(only.href);
      return;
    }
    setWorkspaceOverride({ id: workspace.id, from: pathname });
    // Feuille seulement sur mobile ; desktop = colonne déjà visible.
    if (window.matchMedia("(max-width: 760px)").matches) {
      setWorkspaceSheetOpen(true);
    }
  };

  const renderNavItem = (item: SchoolNavigationItem) => {
    const active = !item.disabled && (pendingHref ? pendingHref === item.href : isSchoolNavigationItemActive(pathname, item.href));
    const className = item.disabled
      ? `${styles.navItem} ${styles.navItemDisabled}`
      : active
      ? `${styles.navItem} ${styles.navItemActive}`
      : styles.navItem;
    return item.disabled ? (
      <div key={item.href} className={className} aria-disabled="true" title="Bientôt disponible">
        <span className={styles.navIcon}><NavigationIcon name={itemIcon(item.href)} /></span>
        <span>{item.label}</span>
        <span className={styles.navComingSoon}>Bientôt</span>
      </div>
    ) : (
      <Link
        key={item.href}
        href={item.href}
        prefetch={!demoMode}
        className={className}
        aria-current={active ? "page" : undefined}
        onClick={navClick(item.href, () => { setPendingHref(item.href); setWorkspaceSheetOpen(false); })}
      >
        <span className={styles.navIcon}><NavigationIcon name={itemIcon(item.href)} /></span>
        <span>{item.label}</span>
        {active && <span className={styles.activeMarker} aria-hidden="true" />}
      </Link>
    );
  };
  return (
    <div className={styles.shell}>
      <a href="#univia-main" className={styles.skipLink}>
        Aller au contenu
      </a>
      {workspaceSheetOpen && (
        <button
          type="button"
          className={styles.mobileBackdrop}
          aria-label="Fermer le panneau de l’espace"
          onClick={() => setWorkspaceSheetOpen(false)}
        />
      )}

      {/* Rail d'espaces de travail (icônes + libellés desktop,
          rail compact mobile selon la maquette disposition 2). */}
      <aside className={styles.rail}>
        <Link
          href={navigation[0].href}
          className={styles.brand}
          aria-label="Accueil UNIVIA"
          onClick={navClick(navigation[0].href, () => setWorkspaceSheetOpen(false))}
        >
          <UniviaLogo variant="icon" size={36} />
          <span className={styles.brandCopy}>
            <strong>UNIVIA</strong>
          </span>
        </Link>

        <div className={styles.schoolBlock}>
          <strong>{schoolName}</strong>
        </div>

        <nav className={styles.railNav} aria-label="Espaces de travail">
          {workspaces.map((workspace) => {
            const isActive = activeWorkspace?.id === workspace.id;
            const isCurrent = currentWorkspace?.id === workspace.id;
            return (
              <Pressable
                key={workspace.id}
                className={`${styles.railItem} ${isActive ? styles.railItemActive : ""}`}
                aria-label={`Espace ${workspace.label}`}
                aria-current={isCurrent ? "true" : undefined}
                aria-expanded={workspace.items.length > 1 ? isActive && workspaceSheetOpen : undefined}
                title={workspace.label}
                onClick={() => chooseWorkspace(workspace)}
              >
                <span className={styles.railIcon}>
                  <NavigationIcon name={WORKSPACE_ICON[workspace.id]} />
                </span>
                <span className={styles.railLabel}>{workspace.label}</span>
                {workspace.items.length > 1 ? (
                  <span className={styles.railCount} aria-hidden="true">
                    {workspace.items.length}
                  </span>
                ) : null}
              </Pressable>
            );
          })}
        </nav>

        <div className={styles.sidebarFooter}>
          <strong>{ROLE_LABEL[role]}</strong>
          <span>{email ?? "Compte connecté"}</span>
        </div>
      </aside>

      {/* Panneau de l'espace actif : colonne desktop, feuille mobile. */}
      {activeWorkspace ? (
        <section
          className={`${styles.workspacePanel} ${workspaceSheetOpen ? styles.workspacePanelOpen : ""}`}
          aria-label={`Espace ${activeWorkspace.label}`}
        >
          <div className={styles.workspacePanelGrab} aria-hidden="true" />
          <header className={styles.workspacePanelHeader}>
            <span className={styles.workspaceEyebrow}>Espace</span>
            <strong>{activeWorkspace.label}</strong>
            <button
              ref={workspaceCloseRef}
              type="button"
              className={styles.workspacePanelClose}
              aria-label="Fermer le panneau de l’espace"
              onClick={() => setWorkspaceSheetOpen(false)}
            >
              ×
            </button>
          </header>
          <nav
            className={styles.navigation}
            aria-label="Navigation de l'établissement"
          >
            <Cascade className={styles.navSection} key={activeWorkspace.id}>
              {activeWorkspace.items.map(renderNavItem)}
            </Cascade>
          </nav>
          {activeWorkspace.id === "pilotage" ||
          (!workspaces.some((workspace) => workspace.id === "pilotage") &&
            activeWorkspace.id === workspaces[0]?.id) ? (
            <div className={styles.pilotageExtras}>
              {resumeVisible ? (
                <section aria-label="Reprendre où tu étais">
                  <h2 className={styles.pilotageHeading}>Reprendre</h2>
                  <Link
                    href={resumeVisible.href}
                    prefetch={!demoMode}
                    className={styles.resumeCard}
                    onClick={navClick(resumeVisible.href, () => {
                      setPendingHref(resumeVisible.href);
                      setWorkspaceSheetOpen(false);
                    })}
                  >
                    <span className={styles.resumeText}>
                      <strong>{resumeVisible.label}</strong>
                      <small>
                        Où tu étais
                        {resumeVisible.workspace
                          ? ` · ${resumeVisible.workspace}`
                          : ""}
                      </small>
                    </span>
                    <span aria-hidden="true">→</span>
                  </Link>
                </section>
              ) : null}
              {pinned.filter(
                (item) =>
                  !activeWorkspace.items.some(
                    (workspaceItem) => workspaceItem.href === item.href
                  )
              ).length ? (
                <section aria-label="Actions épinglées">
                  <h2 className={styles.pilotageHeading}>
                    Actions épinglées
                  </h2>
                  <div className={styles.navSection}>
                    {pinned
                      .filter(
                        (item) =>
                          !activeWorkspace.items.some(
                            (workspaceItem) => workspaceItem.href === item.href
                          )
                      )
                      .map(renderNavItem)}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className={styles.main}>
        <header className={`${styles.topbar} ${accountMenuOpen || notificationsOpen ? styles.topbarOverlayOpen : ""}`}>
          <div className={styles.topbarLeft}>
            <div className={styles.breadcrumb}>
              {currentWorkspace ? (
                <span className={styles.breadcrumbWorkspace}>
                  {currentWorkspace.label}
                  <span aria-hidden="true"> · </span>
                </span>
              ) : null}
              <strong aria-current="page">{currentLabel}</strong>
            </div>
          </div>

          {/* Barre de commande permanente (desktop ; mobile en bas). */}
          <Pressable
            ref={commandButtonRef}
            className={styles.commandBar}
            onClick={openCommand}
            aria-label="Que veux-tu faire ? Ouvrir la commande (Ctrl+K)"
            aria-haspopup="dialog"
            aria-expanded={searchOpen}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>
            </svg>
            <span className={styles.commandBarText}>
              <strong>Que veux-tu faire ?</strong>
              <span className={styles.commandBarHint}>Élève, note, impayé, scan…</span>
            </span>
            <kbd>⌘K</kbd>
          </Pressable>

          <div className={styles.topbarRight}>

            <div className={styles.popoverAnchor}>
              <Button
                variant="ghost"
                size="sm"
                icon={
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
                    </svg>
                    {unreadPreviewCount > 0 && <span className={styles.notificationDot} aria-hidden="true" />}
                  </>
                }
                aria-label={unreadPreviewCount ? `Notifications, ${unreadPreviewCount} non lues parmi les plus récentes` : "Ouvrir les notifications"}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
                onClick={toggleNotifications}
              >
                <span className={styles.srOnly}>Notifications</span>
              </Button>
              {notificationsOpen && (
                <section className={`${styles.notificationPopover} u-motion-menu`} role="dialog" aria-label="Notifications récentes">
                  <header className={styles.popoverHeader}>
                    <div>
                      <strong>Notifications</strong>
                      <span>{unreadPreviewCount} non lue{unreadPreviewCount > 1 ? "s" : ""}</span>
                    </div>
                    <button type="button" className={styles.popoverClose} onClick={() => setNotificationsOpen(false)} aria-label="Fermer les notifications">×</button>
                  </header>
                  {notificationLoading ? (
                    <div className={styles.popoverSkeleton} role="status" aria-label="Chargement des notifications">
                      <span /><span /><span />
                    </div>
                  ) : null}
                  {notificationError ? (
                    <p className={styles.popoverError} role="alert">
                      {notificationError}{" "}
                      <button
                        type="button"
                        className={styles.popoverRetry}
                        onClick={() => void loadNotificationPreview()}
                      >
                        Réessayer
                      </button>
                    </p>
                  ) : null}
                  {!notificationLoading && !notificationError && notificationRows?.length === 0 ? (
                    <p className={styles.popoverMessage}>Rien pour le moment.</p>
                  ) : null}
                  <div className={styles.notificationPreviewList}>
                    {notificationRows?.slice(0, 5).map((notification) => (
                      <article className={notification.status === "read" || notification.status === "archived" ? styles.notificationPreviewItem : `${styles.notificationPreviewItem} ${styles.notificationPreviewUnread}`} key={notification.id}>
                        <Link
                          className={styles.notificationPreviewLink}
                          href={notificationDestination(notification.action_url)}
                          onClick={navClick(notificationDestination(notification.action_url), () => setNotificationsOpen(false))}
                        >
                          <strong>{notification.title}</strong>
                          <span>{notification.body}</span>
                          <time dateTime={notification.created_at}>{new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Conakry" }).format(new Date(notification.created_at))}</time>
                        </Link>
                        {notification.status !== "read" && notification.status !== "archived" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void markPreviewNotificationRead(notification.id)}
                            disabled={notificationBusyId !== null}
                          >
                            {notificationBusyId === notification.id ? "…" : "Marquer lue"}
                          </Button>
                        ) : null}
                      </article>
                    ))}
                  </div>
                  <footer className={styles.popoverFooter}>
                    <Link href={`/${slug}/notifications`} prefetch={!demoMode} onClick={navClick(`/${slug}/notifications`, () => setNotificationsOpen(false))}>Tout voir</Link>
                  </footer>
                </section>
              )}
            </div>

            <div className={styles.popoverAnchor}>
              <Button
                variant="ghost"
                size="sm"
                className={styles.accountButton}
                icon={
                  <>
                    <span className={styles.avatar} aria-hidden="true">{ROLE_LABEL[role].slice(0, 1)}</span>
                    <span className={styles.accountIdentity}>
                      <strong>{ROLE_LABEL[role]}</strong>
                      <small>{email ?? "Compte connecté"}</small>
                    </span>
                    <svg className={styles.accountChevron} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m7 10 5 5 5-5" />
                    </svg>
                  </>
                }
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                onClick={() => { setAccountMenuOpen((open) => !open); setNotificationsOpen(false); }}
              >
                <span className={styles.srOnly}>Mon compte</span>
              </Button>
              {accountMenuOpen && (
                <section className={`${styles.accountPopover} u-motion-menu`} role="menu" aria-label="Menu du compte">
                  <div className={styles.accountPopoverHeader}>
                    <span className={styles.avatar} aria-hidden="true">{ROLE_LABEL[role].slice(0, 1)}</span>
                    <span><strong>{ROLE_LABEL[role]}</strong><small>{email ?? "Compte connecté"}</small></span>
                  </div>
                  <div className={styles.accountPopoverLinks}>
                    <Link role="menuitem" href={`/${slug}/account`} prefetch={!demoMode} onClick={navClick(`/${slug}/account`, () => setAccountMenuOpen(false))}>Mon compte</Link>
                    {canOpenSettings && <Link role="menuitem" href={`/${slug}/settings`} prefetch={!demoMode} onClick={navClick(`/${slug}/settings`, () => setAccountMenuOpen(false))}>Paramètres</Link>}
                  </div>
                  <div className={styles.accountPopoverFooter}>
                    <Button variant="danger" size="sm" onClick={() => void handleLogout()} disabled={loggingOut} fullWidth>
                      {demoMode ? "Quitter la démo" : loggingOut ? "Déconnexion…" : "Se déconnecter"}
                    </Button>
                  </div>
                </section>
              )}
            </div>
          </div>
        </header>
        {(accountMenuOpen || notificationsOpen) && (
          <button
            type="button"
            className={styles.popoverBackdrop}
            aria-label="Fermer le menu ouvert"
            onClick={() => { setAccountMenuOpen(false); setNotificationsOpen(false); }}
          />
        )}
        {searchOpen && (
          <>
            <button
              type="button"
              className={styles.searchBackdrop}
              aria-label="Fermer la commande"
              onClick={() => closeCommand()}
            />
            <section
              className={styles.searchDialog}
              role="dialog"
              aria-modal="true"
              aria-label="Commande : que veux-tu faire ?"
            >
              <div className={styles.searchDialogInput}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>
                </svg>
                <input
                  autoFocus
                  type="search"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="univia-command-results"
                  aria-activedescendant={
                    activeCommandIndex >= 0
                      ? `univia-command-option-${activeCommandIndex}`
                      : undefined
                  }
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                    setCommandIndex(0);
                  }}
                  onKeyDown={onCommandKeyDown}
                  placeholder="Que veux-tu faire ? notes, présence, impayés…"
                  aria-label="Que veux-tu faire ?"
                />
                <kbd>ESC</kbd>
              </div>
              <div
                className={styles.searchResults}
                role="listbox"
                id="univia-command-results"
                aria-label="Résultats de la commande"
              >
                <Cascade>
                  {searchResults.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      id={`univia-command-option-${index}`}
                      aria-selected={index === activeCommandIndex}
                      className={`${styles.searchResult} ${index === activeCommandIndex ? styles.searchResultActive : ""}`}
                      onMouseEnter={() => setCommandIndex(index)}
                      onClick={() => chooseCommand(item)}
                    >
                      <span className={styles.searchResultIcon} aria-hidden="true">
                        <NavigationIcon name={itemIcon(item.href)} />
                      </span>
                      <span className={styles.searchResultText}>
                        <strong>{item.label}</strong>
                        <small>{item.hint}</small>
                      </span>
                      <span className={styles.searchResultKind}>
                        {item.kind === "intention" ? "Action" : item.kind === "eleve" ? "Élève" : "Page"}
                      </span>
                    </button>
                  ))}
                </Cascade>
                {studentSearching && canSearchStudents(role) ? (
                  <p className={styles.searchEmpty} role="status">
                    Recherche d&apos;élèves…
                  </p>
                ) : null}
                {!searchResults.length && !studentSearching ? (
                  <p className={styles.searchEmpty}>
                    Rien pour « {searchQuery.trim()} ». Essaie « notes »,
                    « présence », « impayés » ou le nom d&apos;un élève.
                  </p>
                ) : null}
              </div>
              <footer className={styles.searchFooter}>
                <span><kbd>↑</kbd><kbd>↓</kbd> choisir</span>
                <span><kbd>Entrée</kbd> ouvrir</span>
                <span><kbd>Échap</kbd> fermer</span>
              </footer>
            </section>
          </>
        )}
        {logoutError && <p className={styles.logoutError} role="alert">{logoutError}</p>}
        <main className={styles.content} id="univia-main" tabIndex={-1}>
          <ScreenTransition key={pathname}>{children}</ScreenTransition>
        </main>
      </div>

      {/* Barre de commande mobile permanente (maquette disposition 2). */}
      <Pressable
        ref={mobileCommandButtonRef}
        className={styles.mobileCommandBar}
        onClick={openCommand}
        aria-label="Que veux-tu faire ? Ouvrir la commande"
        aria-haspopup="dialog"
        aria-expanded={searchOpen}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>
        </svg>
        <span>
          <strong>Que veux-tu faire ?</strong>
          <small>Élève, note, impayé, scan…</small>
        </span>
      </Pressable>
    </div>
  );
}
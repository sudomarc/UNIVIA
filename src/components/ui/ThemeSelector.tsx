"use client";

/**
 * Sélecteur de thème (Clair / Sombre / Éditorial / Système) et hook
 * d'application. Le choix est persisté par utilisateur (localStorage,
 * clé hachée) + cookie anti-flash ; le shell applique le thème du
 * compte connecté à l'ouverture, le sélecteur vit dans Mon compte et
 * dans Paramètres → Mon compte.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_CHANGE_EVENT,
  THEME_HINT,
  THEME_LABEL,
  THEME_PREFERENCES,
  isThemePreference,
  parseThemeCookie,
  resolveTheme,
  serializeThemeCookie,
  themeStorageKey,
  type ThemePreference,
} from "@/lib/theme";
import { Toast } from "./motion";
import styles from "./ThemeSelector.module.css";

function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readStoredPreference(userKey: string | null | undefined): ThemePreference {
  try {
    const stored = window.localStorage.getItem(themeStorageKey(userKey));
    if (isThemePreference(stored)) return stored;
  } catch {
    // localStorage indisponible (navigation privée stricte) : cookie.
  }
  // Compte connu sans choix propre : défaut, jamais le thème du
  // compte précédent sur un appareil partagé. Sans compte (avant
  // connexion), le cookie anti-flash fait foi.
  if (userKey) return DEFAULT_THEME_PREFERENCE;
  return parseThemeCookie(document.cookie) ?? DEFAULT_THEME_PREFERENCE;
}

function applyPreference(preference: ThemePreference) {
  const resolved = resolveTheme(preference, systemPrefersDark());
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-preference", preference);
  root.style.colorScheme = resolved === "sombre" ? "dark" : "light";
}

function persistPreference(
  preference: ThemePreference,
  userKey: string | null | undefined
) {
  try {
    window.localStorage.setItem(themeStorageKey(userKey), preference);
    // Pas de copie globale pour un compte connu : sur un appareil
    // partagé, elle ferait fuiter ce thème vers l'écran de connexion
    // et le compte suivant. Le cookie anti-flash est effacé à la
    // déconnexion (clearThemeDeviceState).
    if (!userKey) window.localStorage.setItem(themeStorageKey(null), preference);
  } catch {
    // Le cookie ci-dessous porte quand même le choix anti-flash.
  }
  document.cookie = serializeThemeCookie(
    preference,
    window.location.protocol === "https:"
  );
}

/**
 * Applique et suit le thème de l'utilisateur : au montage, quand le
 * système bascule clair/sombre (préférence Système), quand un autre
 * sélecteur ou un autre onglet change le choix.
 */
export function useThemePreference(userKey: string | null | undefined) {
  // La préférence vit hors React (localStorage/cookie) : lecture via
  // useSyncExternalStore, snapshot serveur null (segment non coché
  // le temps de l'hydratation, jamais de mismatch).
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const onSystemChange = () => {
        if (readStoredPreference(userKey) === "systeme") {
          applyPreference("systeme");
        }
      };
      const onStorage = (event: StorageEvent) => {
        if (
          event.key === themeStorageKey(userKey) ||
          event.key === themeStorageKey(null)
        ) {
          onStoreChange();
        }
      };
      media.addEventListener("change", onSystemChange);
      window.addEventListener(THEME_CHANGE_EVENT, onStoreChange);
      window.addEventListener("storage", onStorage);
      return () => {
        media.removeEventListener("change", onSystemChange);
        window.removeEventListener(THEME_CHANGE_EVENT, onStoreChange);
        window.removeEventListener("storage", onStorage);
      };
    },
    [userKey]
  );
  const preference = useSyncExternalStore<ThemePreference | null>(
    subscribe,
    () => readStoredPreference(userKey),
    () => null
  );

  useEffect(() => {
    if (preference) applyPreference(preference);
  }, [preference]);

  const choose = useCallback(
    (next: ThemePreference) => {
      applyPreference(next);
      persistPreference(next, userKey);
      window.dispatchEvent(
        new CustomEvent(THEME_CHANGE_EVENT, { detail: next })
      );
    },
    [userKey]
  );

  return { preference, choose };
}

export function ThemeSelector({
  userKey,
}: {
  userKey: string | null | undefined;
}) {
  const { preference, choose } = useThemePreference(userKey);
  const [notice, setNotice] = useState("");

  return (
    <div className={styles.root}>
      <div
        className={styles.segmented}
        role="radiogroup"
        aria-label="Thème de l’interface"
      >
        {THEME_PREFERENCES.map((option, index) => {
          const selected = preference === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`${styles.segment} u-pressable ${selected ? styles.segmentOn : ""}`}
              onKeyDown={(event) => {
                if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(event.key)) return;
                event.preventDefault();
                const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
                const nextIndex =
                  (index + delta + THEME_PREFERENCES.length) % THEME_PREFERENCES.length;
                const next = THEME_PREFERENCES[nextIndex];
                choose(next);
                setNotice(
                  `Thème ${THEME_LABEL[next]} appliqué. La disposition ne change pas.`
                );
                const group = event.currentTarget.parentElement;
                group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus();
              }}
              onClick={() => {
                choose(option);
                setNotice(
                  `Thème ${THEME_LABEL[option]} appliqué. La disposition ne change pas.`
                );
              }}
            >
              <span
                className={`${styles.swatch} ${styles[`swatch_${option}`]}`}
                aria-hidden="true"
              />
              {THEME_LABEL[option]}
            </button>
          );
        })}
      </div>
      <p className={styles.hint}>
        {preference ? THEME_HINT[preference] : "Chargement du thème…"}
      </p>
      {notice ? <Toast className={styles.notice}>{notice}</Toast> : null}
    </div>
  );
}

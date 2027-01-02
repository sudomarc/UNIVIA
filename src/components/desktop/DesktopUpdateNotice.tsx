'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { check, type DownloadEvent, type Update } from '@tauri-apps/plugin-updater';
import {
  advanceUpdaterProgress,
  shortReleaseNotes,
  updaterProgressPercent,
  type DesktopUpdaterProgress,
} from '@/lib/desktop-updater';
import styles from './desktop-update-notice.module.css';

type TauriWindow = Window & {
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
};
type UpdateState =
  | { kind: 'checking' }
  | { kind: 'current' }
  | { kind: 'available'; update: Update; error?: string }
  | { kind: 'downloading'; update: Update; progress: DesktopUpdaterProgress }
  | { kind: 'ready'; update: Update; deferred: boolean; error?: string }
  | { kind: 'installing' }
  | { kind: 'check-error' };

function isTauriShell() {
  return (
    typeof window !== 'undefined' &&
    window.location.origin === 'https://univiaschool.vercel.app' &&
    Boolean((window as TauriWindow).__TAURI_INTERNALS__ || (window as TauriWindow).__TAURI__)
  );
}

function subscribeToTauriStatus() {
  return () => {};
}

export default function DesktopUpdateNotice() {
  const enabled = useSyncExternalStore(subscribeToTauriStatus, isTauriShell, () => false);
  const [state, setState] = useState<UpdateState>({ kind: 'checking' });
  const updateRef = useRef<Update | null>(null);

  useEffect(() => {
    if (!isTauriShell()) return;
    let active = true;
    void check()
      .then(update => {
        if (!active) {
          if (update) void update.close().catch(() => undefined);
          return;
        }
        updateRef.current = update;
        setState(update ? { kind: 'available', update } : { kind: 'current' });
      })
      .catch(() => {
        if (active) setState({ kind: 'check-error' });
      });

    return () => {
      active = false;
      const update = updateRef.current;
      updateRef.current = null;
      if (update) void update.close().catch(() => undefined);
    };
  }, []);

  async function checkAgain() {
    setState({ kind: 'checking' });
    try {
      const update = await check();
      updateRef.current = update;
      setState(update ? { kind: 'available', update } : { kind: 'current' });
    } catch {
      setState({ kind: 'check-error' });
    }
  }

  async function download(update: Update) {
    setState({
      kind: 'downloading',
      update,
      progress: { downloadedBytes: 0, contentLength: null },
    });
    try {
      await update.download((event: DownloadEvent) => {
        setState(current =>
          current.kind === 'downloading' && current.update === update
            ? {
                ...current,
                progress: advanceUpdaterProgress(current.progress, event),
              }
            : current
        );
      });
      setState({ kind: 'ready', update, deferred: false });
    } catch {
      setState({
        kind: 'available',
        update,
        error:
          'Le téléchargement a échoué. L’application n’a pas été modifiée. Réessayez quand la connexion sera stable.',
      });
    }
  }

  async function install(update: Update) {
    setState({ kind: 'installing' });
    try {
      // On Windows, Tauri launches the signed installer and exits the current
      // process after the user explicitly confirms this action.
      await update.install({ restartAfterInstall: true });
    } catch {
      setState({
        kind: 'ready',
        update,
        deferred: true,
        error:
          'L’installation n’a pas abouti. L’application actuelle reste utilisable ; vous pourrez réessayer.',
      });
    }
  }

  if (!enabled) return null;

  if (state.kind === 'current') return null;

  if (state.kind === 'checking' || state.kind === 'installing') {
    return (
      <aside className={styles.notice} aria-live="polite">
        {state.kind === 'checking' ? 'Vérification des mises à jour…' : null}
        {state.kind === 'installing' ? 'Installation de la mise à jour…' : null}
      </aside>
    );
  }

  if (state.kind === 'check-error') {
    return (
      <aside className={styles.notice} aria-live="polite">
        <p>
          La vérification des mises à jour est momentanément indisponible. UNIVIA reste utilisable.
        </p>
        <button type="button" className={styles.secondaryButton} onClick={() => void checkAgain()}>
          Réessayer
        </button>
      </aside>
    );
  }

  if (state.kind === 'downloading') {
    const percent = updaterProgressPercent(state.progress);
    return (
      <aside className={styles.notice} aria-live="polite">
        <strong>Téléchargement de la version {state.update.version}</strong>
        <progress
          className={styles.progress}
          max={100}
          value={percent ?? undefined}
          aria-label="Progression du téléchargement de la mise à jour"
        />
        <span>
          {percent === null
            ? `${Math.floor(state.progress.downloadedBytes / 1024)} Ko téléchargés`
            : `${percent} %`}
        </span>
      </aside>
    );
  }

  const update = state.update;
  const notes = shortReleaseNotes(update.body);
  return (
    <>
      <aside className={styles.notice} aria-live="polite">
        <strong>
          {state.kind === 'available'
            ? `Version ${update.version} disponible`
            : `Mise à jour téléchargée — version ${update.version}`}
        </strong>
        <p>{notes}</p>
        {state.kind === 'available' ? (
          <>
            {state.error ? (
              <p className={styles.error} role="alert">
                {state.error}
              </p>
            ) : null}
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void download(update)}
            >
              Télécharger la mise à jour
            </button>
          </>
        ) : (
          <>
            {state.error ? (
              <p className={styles.error} role="alert">
                {state.error}
              </p>
            ) : null}
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void install(update)}
            >
              Installer maintenant
            </button>
            {state.deferred ? null : (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setState({ kind: 'ready', update, deferred: true })}
              >
                Plus tard
              </button>
            )}
          </>
        )}
      </aside>
      {state.kind === 'ready' && !state.deferred ? (
        <div className={styles.backdrop}>
          <section
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="desktop-update-title"
          >
            <p className={styles.eyebrow}>MISE À JOUR TÉLÉCHARGÉE</p>
            <h2 id="desktop-update-title">Une nouvelle version a été téléchargée</h2>
            <p>Version {update.version} est prête. Voulez-vous l’installer maintenant ?</p>
            {state.error ? (
              <p className={styles.error} role="alert">
                {state.error}
              </p>
            ) : null}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primaryButton}
                autoFocus
                onClick={() => void install(update)}
              >
                Installer
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setState({ kind: 'ready', update, deferred: true })}
              >
                Plus tard
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

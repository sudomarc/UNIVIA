"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import styles from "./Modal.module.css";

type ModalProps = {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  description?: string;
  showCloseButton?: boolean;
  closeOnOverlayClick?: boolean;
  closeOnEscape?: boolean;
  footer?: ReactNode;
};

/**
 * Pile des modales ouvertes : Échap et le piège de focus ne concernent
 * que la modale du dessus (une confirmation par-dessus un formulaire ne
 * ferme pas les deux d'un coup).
 */
const openModalStack: string[] = [];

/**
 * Vrai si une modale est ouverte : les panneaux sous-jacents (fiche
 * élève) laissent Échap et le piège de focus à la modale du dessus,
 * au lieu de se fermer en même temps qu'elle.
 */
export function hasOpenModal(): boolean {
  return openModalStack.length > 0;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  isOpen,
  onClose,
  title,
  children,
  size = "md",
  description,
  showCloseButton = true,
  closeOnOverlayClick = true,
  closeOnEscape = true,
  footer,
}: ModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const titleId = `modal-title-${reactId}`;
  const descriptionId = `modal-description-${reactId}`;

  // onClose / closeOnEscape passent souvent en inline : les lire via des
  // refs évite de relancer l'effet (et donc de voler le focus) à chaque
  // frappe dans un champ de la modale.
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscapeRef.current = closeOnEscape;
  });

  useEffect(() => {
    if (!isOpen) return;

    openModalStack.push(reactId);
    previousActiveElement.current = document.activeElement as HTMLElement;
    document.body.style.overflow = "hidden";

    const isTop = () => openModalStack[openModalStack.length - 1] === reactId;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === "Escape" && closeOnEscapeRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab" && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((element) => element.offsetParent !== null || element === document.activeElement);
        if (focusable.length === 0) {
          event.preventDefault();
          modalRef.current.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || active === modalRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    modalRef.current?.focus();

    return () => {
      const index = openModalStack.lastIndexOf(reactId);
      if (index >= 0) openModalStack.splice(index, 1);
      if (openModalStack.length === 0) document.body.style.overflow = "";
      document.removeEventListener("keydown", handleKeyDown);
      previousActiveElement.current?.focus();
    };
  }, [isOpen, reactId]);

  if (!isOpen) return null;

  const sizeClasses = {
    sm: styles.sizeSm,
    md: styles.sizeMd,
    lg: styles.sizeLg,
    xl: styles.sizeXl,
    full: styles.sizeFull,
  };

  return (
    <>
      <div className={styles.backdrop} onClick={closeOnOverlayClick ? onClose : undefined} aria-hidden="true" />
      <div
        ref={modalRef}
        className={`${styles.modal} ${sizeClasses[size]}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.header}>
          <div className={styles.titleWrapper}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className={styles.description}>
                {description}
              </p>
            )}
          </div>
          {showCloseButton && (
            <button
              type="button"
              className={styles.closeButton}
              onClick={onClose}
              aria-label="Fermer"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </header>
        <div className={styles.content}>{children}</div>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </>
  );
}

type ConfirmModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  confirmLoading?: boolean;
  /** Échec de la dernière confirmation : la modale reste ouverte. */
  error?: string;
};

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  variant = "primary",
  confirmLoading = false,
  error = "",
}: ConfirmModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      showCloseButton={false}
      closeOnOverlayClick={false}
      closeOnEscape={!confirmLoading}
    >
      <p className={styles.confirmMessage}>{message}</p>
      {error ? (
        <p className={styles.confirmError} role="alert">{error}</p>
      ) : null}
      <footer className={styles.confirmFooter}>
        <button type="button" className={styles.buttonSecondary} onClick={onClose} disabled={confirmLoading}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`${styles.button} ${variant === "danger" ? styles.buttonDanger : ""}`}
          onClick={onConfirm}
          disabled={confirmLoading}
        >
          {confirmLoading ? "Traitement…" : confirmLabel}
        </button>
      </footer>
    </Modal>
  );
}

export type ConfirmRequest = {
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: "danger" | "primary";
  onConfirm: () => void | Promise<void>;
};

/**
 * Remplace window.confirm : `requestConfirm({...})` ouvre la modale de
 * confirmation de l'app, `confirmDialog` est à rendre une fois dans le
 * composant. L'action peut être asynchrone ; la modale reste en état
 * « Traitement… » puis se ferme. Si `onConfirm` échoue (rejette), la
 * modale NE se ferme pas : l'erreur est affichée dedans et
 * l'utilisateur peut réessayer ou annuler. Les appelants doivent donc
 * propager l'échec (throw après leur propre setError), pas l'avaler.
 */
export function useConfirmDialog() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const requestConfirm = useCallback((next: ConfirmRequest) => {
    setError("");
    setRequest(next);
  }, []);

  const confirmDialog = request ? (
    <ConfirmModal
      isOpen
      onClose={() => {
        if (!busy) {
          setError("");
          setRequest(null);
        }
      }}
      onConfirm={() => {
        void (async () => {
          setBusy(true);
          setError("");
          try {
            await request.onConfirm();
            setRequest(null);
          } catch {
            // Échec propagé par l'appelant : on reste ouvert, le
            // détail est déjà posé par son setError derrière.
            setError("L'action a échoué. Réessayez ou annulez.");
          } finally {
            setBusy(false);
          }
        })();
      }}
      error={error}
      title={request.title}
      message={request.message}
      confirmLabel={request.confirmLabel}
      variant={request.variant}
      confirmLoading={busy}
    />
  ) : null;

  return { requestConfirm, confirmDialog };
}

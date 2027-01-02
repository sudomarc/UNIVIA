"use client";

/**
 * Comptabilité en sous-vues (disposition 2, tranche 5) : un sujet
 * à la fois — Synthèse, Opérations, À traiter, Rapport, Frais et
 * aides — au lieu de toutes les sections empilées. Aucune fonction
 * perdue : les panneaux inactifs restent montés (`hidden`), donc
 * saisies et états survivent au changement de segment. Sur la vraie
 * page, le segment vit dans l'URL (`?vue=`) sans rechargement, pour
 * que le rapport filtré et les liens profonds retombent au bon
 * endroit.
 */
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ACCOUNTING_VIEWS,
  type AccountingViewId,
} from "@/lib/accounting-views";
import styles from "./AccountingSegments.module.css";


export default function AccountingSegments({
  initialView = "synthese",
  pendingCount = 0,
  syncUrl = false,
  children,
}: {
  initialView?: AccountingViewId;
  /** Paiements en attente de validation : pastille sur « À traiter ». */
  pendingCount?: number;
  syncUrl?: boolean;
  children: Record<AccountingViewId, ReactNode>;
}) {
  const [view, setView] = useState<AccountingViewId>(initialView);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const choose = (next: AccountingViewId, focus = false) => {
    setView(next);
    if (focus) {
      const index = ACCOUNTING_VIEWS.findIndex((item) => item.id === next);
      tabRefs.current[index]?.focus();
    }
    if (syncUrl) {
      const url = new URL(window.location.href);
      if (next === "synthese") url.searchParams.delete("vue");
      else url.searchParams.set("vue", next);
      window.history.replaceState(null, "", url);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const index = ACCOUNTING_VIEWS.findIndex((item) => item.id === view);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % ACCOUNTING_VIEWS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + ACCOUNTING_VIEWS.length) % ACCOUNTING_VIEWS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = ACCOUNTING_VIEWS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    choose(ACCOUNTING_VIEWS[nextIndex].id, true);
  };

  return (
    <div className={styles.segments}>
      <div
        className={styles.tabList}
        role="tablist"
        aria-label="Vues de la comptabilité"
        onKeyDown={onKeyDown}
      >
        {ACCOUNTING_VIEWS.map((item, index) => (
          <button
            key={item.id}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`comptabilite-tab-${item.id}`}
            aria-selected={view === item.id}
            aria-controls={`comptabilite-panel-${item.id}`}
            tabIndex={view === item.id ? 0 : -1}
            className={`${styles.tab} ${view === item.id ? styles.tabActive : ""}`}
            onClick={() => choose(item.id)}
          >
            {item.label}
            {item.id === "a-traiter" && pendingCount > 0 ? (
              <span className={styles.badge} aria-label={`${pendingCount} en attente`}>
                {pendingCount}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {ACCOUNTING_VIEWS.map((item) => (
        <section
          key={item.id}
          role="tabpanel"
          id={`comptabilite-panel-${item.id}`}
          aria-labelledby={`comptabilite-tab-${item.id}`}
          className={styles.panel}
          hidden={view !== item.id}
        >
          {children[item.id]}
        </section>
      ))}
    </div>
  );
}

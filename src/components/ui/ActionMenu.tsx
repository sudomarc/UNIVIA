"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import styles from "./ActionMenu.module.css";

export type ActionMenuItem = {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
};

/** Menu contextuel « … » : les actions secondaires vivent ici, pas en boutons permanents. */
export function ActionMenu({ label = "Plus d'actions", items }: { label?: string; items: ActionMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open ? (
        <div className={`${styles.menu} u-motion-menu`} role="menu">
          {items.map((item, index) => (
            <Fragment key={item.label}>
              {item.danger && index > 0 && !items[index - 1]?.danger ? (
                <div className={styles.separator} aria-hidden="true" />
              ) : null}
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={item.danger ? styles.dangerItem : styles.item}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon ? <span className={styles.itemIcon} aria-hidden="true">{item.icon}</span> : null}
              {item.label}
            </button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}

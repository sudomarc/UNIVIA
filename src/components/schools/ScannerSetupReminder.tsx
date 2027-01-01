"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "./SchoolWorkspace.module.css";

type Props = { schoolId: string };

export default function ScannerSetupReminder({ schoolId }: Props) {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/setup/scanner-status", {
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return await response.json() as { schoolId?: unknown };
      })
      .then((result) => {
        if (active && result?.schoolId === schoolId) setPending(true);
      })
      .catch(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, [schoolId]);

  if (!pending) return null;

  return (
    <aside className={styles.scannerSetupReminder} role="status" aria-labelledby="scanner-setup-reminder-title">
      <div>
        <p className={styles.eyebrow}>CONFIGURATION À TERMINER</p>
        <h2 id="scanner-setup-reminder-title">Le scanner mobile n’est pas encore appairé</h2>
        <p>
          Les présences par carte QR nécessitent un téléphone configuré avec un compte de pointage.
          Cette étape a été passée ou n’a pas encore été confirmée.
        </p>
      </div>
      <Link href="/setup">Reprendre la configuration du scanner <span aria-hidden="true">→</span></Link>
    </aside>
  );
}

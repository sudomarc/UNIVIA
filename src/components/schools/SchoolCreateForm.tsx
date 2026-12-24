
"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "@/components/schools/SchoolWorkspace.module.css";

function makeSlug(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export default function SchoolCreateForm({ onCreated }: { onCreated?: () => void | Promise<void> } = {}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/platform/schools", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug }),
      });
      const result = await response.json().catch(() => ({})) as {
        error?: string;
        school?: { name: string; slug: string };
        audit_warning?: boolean;
      };
      if (!response.ok || !result.school) {
        const messages: Record<string, string> = {
          champs_invalides: "Vérifiez le nom et le slug. Le slug doit contenir uniquement des minuscules, chiffres et tirets.",
          slug_deja_utilise: "Ce slug est déjà utilisé par un autre établissement.",
          creation_etablissement_impossible: "L'établissement n'a pas pu être créé.",
          trop_de_requetes: "Trop de créations. Réessaie dans une minute.",
        };
        throw new Error(messages[result.error ?? ""] ?? "Création impossible.");
      }
      setNotice(result.audit_warning
        ? "Établissement « " + result.school.name + " » créé (journal d’audit indisponible)."
        : "Établissement « " + result.school.name + " » créé.");
      setName("");
      setSlug("");
      setSlugEdited(false);
      await onCreated?.();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.manager}>
      <form onSubmit={submit} className={styles.manager}>
        <div className={styles.formGrid}>
          <label className={styles.field}>
            Nom de l’établissement
            <input className={styles.input} required minLength={2} maxLength={160} value={name} onChange={(event) => {
              const next = event.target.value;
              setName(next);
              if (!slugEdited) setSlug(makeSlug(next));
            }} placeholder="École Les Palmiers" />
          </label>
          <label className={styles.field}>
            Identifiant URL
            <input className={styles.input} required minLength={2} maxLength={63} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(event) => {
              setSlugEdited(true);
              setSlug(event.target.value.toLowerCase());
            }} placeholder="ecole-les-palmiers" />
          </label>
        </div>
        <div className={styles.actions}>
          <button type="submit" disabled={busy || !name.trim() || !slug} className={styles.button}>
            {busy ? "Création…" : "Créer"}
          </button>
        </div>
      </form>
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
      {notice ? <p role="status" className={styles.success}>{notice}</p> : null}
    </section>
  );
}


"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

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
          champs_invalides: "Vérifie le nom et le slug. Le slug doit contenir uniquement des minuscules, chiffres et tirets.",
          slug_deja_utilise: "Ce slug est déjà utilisé par un autre établissement.",
          creation_etablissement_impossible: "L'établissement n'a pas pu être créé.",
          trop_de_requetes: "Trop de créations. Réessaie dans une minute.",
        };
        throw new Error(messages[result.error ?? ""] ?? "Création impossible.");
      }
      setNotice(result.audit_warning
        ? "Établissement « " + result.school.name + " » créé, mais son événement n’a pas pu être ajouté au journal d’audit."
        : "Établissement « " + result.school.name + " » créé. Les comptes de son équipe peuvent maintenant être rattachés.");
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
    <section style={{ display: "grid", gap: 14 }}>
      <form onSubmit={submit} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 12, alignItems: "end" }}>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 12, fontWeight: 650 }}>
          Nom de l’établissement
          <input required minLength={2} maxLength={160} value={name} onChange={(event) => {
            const next = event.target.value;
            setName(next);
            if (!slugEdited) setSlug(makeSlug(next));
          }} style={{ minHeight: 40, padding: "8px 10px", border: "1px solid #d5dee8", borderRadius: 7, color: "#172b45", font: "inherit" }} placeholder="École Les Palmiers" />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 12, fontWeight: 650 }}>
          Identifiant URL (slug)
          <input required minLength={2} maxLength={63} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(event) => {
            setSlugEdited(true);
            setSlug(event.target.value.toLowerCase());
          }} style={{ minHeight: 40, padding: "8px 10px", border: "1px solid #d5dee8", borderRadius: 7, color: "#172b45", font: "inherit" }} placeholder="ecole-les-palmiers" />
        </label>
        <button type="submit" disabled={busy || !name.trim() || !slug} style={{ minHeight: 40, padding: "0 14px", border: 0, borderRadius: 7, background: "#173f70", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
          {busy ? "Création…" : "Créer l’établissement"}
        </button>
      </form>
      {error ? <p role="alert" style={{ margin: 0, color: "#9c3f32", fontSize: 12 }}>{error}</p> : null}
      {notice ? <p role="status" style={{ margin: 0, color: "#24634b", fontSize: 12 }}>{notice}</p> : null}
    </section>
  );
}

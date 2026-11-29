"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type ClassItem = { id: string; nom: string };
type Student = {
  id: string;
  nom: string;
  prenom: string | null;
  code_qr: string;
  classe_id: string;
  email: string | null;
  telephone: string | null;
  created_at: string;
};

async function requestJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "erreur");
  return body as T;
}

function errorLabel(code: string): string {
  const labels: Record<string, string> = {
    classe_invalide: "La classe sélectionnée n'appartient pas à cet établissement.",
    champs_invalides: "Vérifie les champs saisis.",
    matricule_duplique: "Ce matricule existe déjà.",
    creation_impossible: "La fiche élève n'a pas pu être créée.",
    trop_de_requetes: "Trop de demandes. Réessaie dans une minute.",
  };
  return labels[code] ?? "Une erreur est survenue. Vérifie les informations et réessaie.";
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  minHeight: 42,
  padding: "9px 11px",
  border: "1px solid #d5dee8",
  borderRadius: 8,
  background: "#fff",
  color: "#172b45",
  font: "inherit",
};

export default function StudentManager({ slug, classes }: { slug: string; classes: ClassItem[] }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [nom, setNom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [classeId, setClasseId] = useState("");
  const [email, setEmail] = useState("");
  const [telephone, setTelephone] = useState("");
  const [codeQr, setCodeQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const className = new Map(classes.map((item) => [item.id, item.nom]));
  const load = useCallback(async () => {
    setError("");
    try {
      const result = await requestJson<{ students: Student[] }>(
        await fetch(`/api/schools/${encodeURIComponent(slug)}/students?page=1&perPage=100`, {
          credentials: "same-origin",
          cache: "no-store",
        })
      );
      setStudents(result.students);
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "erreur_base"));
    }
  }, [slug]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await requestJson(await fetch(`/api/schools/${encodeURIComponent(slug)}/students`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom,
          prenom: prenom || null,
          classe_id: classeId,
          email: email || null,
          telephone: telephone || null,
          code_qr: codeQr || undefined,
        }),
      }));
      setNom("");
      setPrenom("");
      setEmail("");
      setTelephone("");
      setCodeQr("");
      setNotice("Fiche élève créée.");
      await load();
    } catch (cause) {
      setError(errorLabel(cause instanceof Error ? cause.message : "creation_impossible"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ marginTop: 28, padding: 22, border: "1px solid #dce4ed", background: "#fff", borderRadius: 14 }}>
      <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>Gestion des élèves</h2>
      <p style={{ margin: "0 0 18px", color: "#718197", fontSize: 13 }}>Les fiches et matricules sont limités à cet établissement.</p>
      <form onSubmit={createStudent} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, alignItems: "end" }}>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Nom *
          <input required minLength={1} maxLength={100} style={inputStyle} value={nom} onChange={(event) => setNom(event.target.value)} />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Prénom
          <input maxLength={100} style={inputStyle} value={prenom} onChange={(event) => setPrenom(event.target.value)} />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Classe *
          <select required style={inputStyle} value={classeId} onChange={(event) => setClasseId(event.target.value)}>
            <option value="">Choisir une classe</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.nom}</option>)}
          </select>
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Matricule QR (facultatif)
          <input maxLength={64} style={inputStyle} value={codeQr} onChange={(event) => setCodeQr(event.target.value)} placeholder="Généré automatiquement" />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>E-mail (facultatif)
          <input type="email" style={inputStyle} value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label style={{ display: "grid", gap: 6, color: "#526780", fontSize: 13, fontWeight: 600 }}>Téléphone (facultatif)
          <input maxLength={32} style={inputStyle} value={telephone} onChange={(event) => setTelephone(event.target.value)} />
        </label>
        <button type="submit" disabled={busy || !classeId} style={{ minHeight: 42, padding: "0 15px", border: 0, borderRadius: 8, background: "#173f70", color: "#fff", fontWeight: 650, cursor: "pointer" }}>{busy ? "Création…" : "Ajouter l'élève"}</button>
      </form>
      {error ? <p role="alert" style={{ color: "#9c3f32", fontSize: 13 }}>{error}</p> : null}
      {notice ? <p role="status" style={{ color: "#24634b", fontSize: 13 }}>{notice}</p> : null}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 24, marginBottom: 8 }}>
        <strong style={{ fontSize: 14 }}>{students.length} fiche(s) chargée(s)</strong>
        <button type="button" onClick={() => void load()} style={{ border: "1px solid #dce4ed", background: "#fff", borderRadius: 8, padding: "8px 12px", color: "#173f70", cursor: "pointer" }}>Actualiser</button>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["Élève","Classe","Matricule QR","Contact"].map((label) => <th key={label} style={{ textAlign: "left", padding: 10, borderBottom: "1px solid #dce4ed", color: "#526780" }}>{label}</th>)}</tr></thead>
          <tbody>
            {students.map((student) => <tr key={student.id}>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{student.prenom ? `${student.prenom} ${student.nom}` : student.nom}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{className.get(student.classe_id) ?? "—"}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{student.code_qr}</td>
              <td style={{ padding: 10, borderBottom: "1px solid #edf1f5" }}>{student.telephone ?? student.email ?? "—"}</td>
            </tr>)}
            {!students.length ? <tr><td colSpan={4} style={{ padding: 14, color: "#718197" }}>Aucune fiche élève pour cet établissement.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <p style={{ color: "#77869a", fontSize: 12 }}>Affichage limité aux 100 premières fiches actives. La modification et l&apos;archivage sont encore à migrer.</p>
    </section>
  );
}

/**
 * Reçu de paiement validé (#302) — génération PDF côté serveur, sans
 * dépendance externe. Le PDF est déterministe pour un contenu donné :
 * son empreinte SHA-256 (calculée par la route) est conservée dans le
 * registre `payment_receipts`, donc toute modification ultérieure du
 * document émis est détectable. Aucune donnée sensible n'est encodée :
 * référence, établissement, montant, date et statut de validation.
 */

export type PaymentReceiptContent = {
  reference: string;
  schoolName: string;
  amountGnf: number;
  receivedOn: string; // date ISO YYYY-MM-DD
  validatedAt: string; // ISO timestamp
  version: number;
  /** #313 : moyen et référence prestataire si connus. */
  paymentMethod?: string | null;
  providerReference?: string | null;
};

function escapePdfText(value: string): string {
  // Latin-1 approximatif : le PDF de base (Helvetica/WinAnsi) ne couvre pas
  // tout Unicode ; on translittère les accents courants plutôt que de
  // produire un document illisible.
  const ascii = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "?");
  return ascii.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function receiptLines(content: PaymentReceiptContent): string[] {
  return [
    "UNIVIA - Recu de paiement valide",
    `Reference : ${content.reference}`,
    `Etablissement : ${content.schoolName}`,
    `Montant : ${content.amountGnf.toLocaleString("fr-FR")} GNF`,
    `Recu le : ${content.receivedOn}`,
    `Valide par la comptabilite le : ${content.validatedAt}`,
    ...(content.paymentMethod ? [`Moyen de paiement : ${content.paymentMethod}`] : []),
    ...(content.providerReference ? [`Reference prestataire : ${content.providerReference}`] : []),
    `Version du recu : ${content.version}`,
    "Ce recu n'est emis qu'apres validation comptable explicite.",
  ];
}

/** Construit un PDF 1 page valide (offsets xref exacts). */
export function buildReceiptPdf(content: PaymentReceiptContent): Uint8Array {
  return buildTextPdf(receiptLines(content));
}

/** PDF texte 1 page déterministe (réutilisé par les documents officiels). */
export function buildTextPdf(lines: readonly string[]): Uint8Array {
  const textOps = lines
    .map((line, index) => {
      const y = 760 - index * 28;
      const size = index === 0 ? 16 : 12;
      return `BT /F1 ${size} Tf 56 ${y} Td (${escapePdfText(line)}) Tj ET`;
    })
    .join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] " +
      "/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${textOps.length} >>\nstream\n${textOps}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf +=
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefStart}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

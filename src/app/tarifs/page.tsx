import type { Metadata } from "next";
import Link from "next/link";
import TrialSignupForm from "@/components/landing/TrialSignupForm";
import UniviaLogo from "@/components/brand/UniviaLogo";
import {
  ANNUAL_LICENSE,
  annualLicensePriceLabel,
  publicPricingSummary,
} from "@/lib/public-pricing";
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  whatsAppContactConfigured,
} from "@/lib/whatsapp-contact";
import styles from "./tarifs.module.css";

export const metadata: Metadata = {
  title: "Tarifs et essai libre — UNIVIA",
  description:
    "Licence annuelle UNIVIA à 2 000 000 GNF par an, essai libre sans carte et démonstration immédiate.",
};

/**
 * Page publique tarifs/essai (#592, décision #595).
 *
 * Affiche le prix de la licence annuelle décidé par Patrick
 * (2 000 000 GNF/an/école, définitif pour le pilote depuis le
 * 2026-12-30), l'essai libre sans carte, la démo
 * accessible immédiatement et le contact WhatsApp configurable.
 */
export default function TarifsPage() {
  const summary = publicPricingSummary();
  const whatsappUrl = buildWhatsAppUrl(buildWhatsAppMessage());
  const directWhatsApp = whatsAppContactConfigured();

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/login" className={styles.brand}>
          <UniviaLogo size={32} />
        </Link>
        <nav aria-label="Liens publics" className={styles.nav}>
          <Link href="/demo/etablissement-1">Démo</Link>
          <Link href="/login">Connexion</Link>
        </nav>
      </header>

      <section className={styles.hero} aria-labelledby="tarifs-title">
        <p className={styles.eyebrow}>Tarifs publics — Guinée</p>
        <h1 id="tarifs-title" className={styles.title}>
          {annualLicensePriceLabel()}
        </h1>
        <p className={styles.lead}>
          Une licence annuelle pour votre établissement. Postes illimités sur
          le réseau local, synchronisation et sauvegarde cloud incluses.
          Essai libre sans carte bancaire, démo accessible immédiatement.
        </p>
        <div className={styles.priceCard}>
          <p className={styles.price}>
            <strong>{summary.label}</strong>
          </p>
          <p className={styles.priceNote}>
            Prix définitif pour le pilote, décidé par{" "}
            {ANNUAL_LICENSE.decided_by} le {ANNUAL_LICENSE.confirmed_on}.
          </p>
          <ul className={styles.features}>
            {summary.includes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className={styles.actions}>
            <a
              className={styles.primaryButton}
              href="#essai"
            >
              Démarrer l&apos;essai libre
            </a>
            <Link className={styles.secondaryButton} href="/demo/etablissement-1">
              Voir la démo
            </Link>
            <a
              className={styles.whatsappButton}
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-whatsapp-configured={directWhatsApp ? "true" : "false"}
            >
              Contacter sur WhatsApp
            </a>
          </div>
          <p className={styles.contactNote}>
            {directWhatsApp
              ? "Le bouton WhatsApp ouvre une conversation avec le contact UNIVIA configuré."
              : "Le bouton WhatsApp ouvre WhatsApp avec le message pré-rempli ; le numéro de contact UNIVIA se configure via NEXT_PUBLIC_WHATSAPP_CONTACT."}
          </p>
        </div>
      </section>

      <section className={styles.trialSection} id="essai" aria-labelledby="essai-title">
        <div className={styles.trialIntro}>
          <p className={styles.eyebrow}>Essai libre</p>
          <h2 id="essai-title" className={styles.sectionTitle}>
            Démarrer sans carte, sans validation manuelle
          </h2>
          <p className={styles.lead}>
            Renseignez le nom de votre établissement et l&apos;e-mail du
            directeur : l&apos;espace d&apos;essai est créé et l&apos;invitation
            d&apos;accès est envoyée à cette adresse. Aucune donnée réelle
            d&apos;élève n&apos;est demandée.
          </p>
          <p className={styles.demoHint}>
            Vous préférez explorer sans créer ?{" "}
            <Link href="/demo/etablissement-1">Ouvrir la démo en parité app</Link>.
          </p>
        </div>
        <TrialSignupForm />
      </section>

      <footer className={styles.footer}>
        <p>
          UNIVIA — {annualLicensePriceLabel()} · essai libre sans carte ·
          synchronisation et sauvegarde cloud incluses.
        </p>
      </footer>
    </main>
  );
}

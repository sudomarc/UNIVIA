"use client";

import { useState } from "react";
import styles from "./FAQ.module.css";

const faqs = [
  {
    question: "À quoi sert UNIVIA ?",
    answer:
      "UNIVIA est un outil destiné aux établissements d’enseignement pour organiser les dossiers étudiants, le pointage QR et la consultation des présences. Le MVP pilote n’est pas un ERP universitaire complet.",
  },
  {
    question: "Comment fonctionne le pointage QR ?",
    answer:
      "Un agent autorisé scanne une carte associée à un dossier étudiant. Le serveur vérifie le contexte de l’établissement, le dossier, le cours et les doublons. Un QR code identifie un dossier ; il ne constitue pas une preuve d’identité physique.",
  },
  {
    question: "Le pointage hors ligne est-il disponible ?",
    answer:
      "Le scanner dispose d’une file locale et affiche un état d’attente lorsqu’il ne peut pas obtenir de confirmation serveur. La liaison des éléments hors ligne à leur compte et établissement d’origine ainsi que les scénarios de changement de compte restent à finaliser. Un scan en attente ne doit jamais être présenté comme une présence validée.",
  },
  {
    question: "Qui peut accéder aux données d’un établissement ?",
    answer:
      "L’accès scolaire repose sur un compte authentifié, un membership actif dans l’établissement et les permissions associées. Les comptes plateforme et scolaires sont séparés. Les droits précis dépendent de la version et du périmètre validés.",
  },
  {
    question: "Quels modules sont couverts par le pilote ?",
    answer:
      "Le cadrage initial vise le socle établissement, les dossiers étudiants, les référentiels utiles, le pointage QR et les rapports essentiels. Les admissions complètes, les portails étudiants/parents, les évaluations LMD avancées, la comptabilité générale et la paie avancée sont post-MVP ou hors périmètre initial.",
  },
  {
    question: "Peut-on demander une démonstration depuis ce site ?",
    answer:
      "Oui : le formulaire « Demander une démo » en bas de cette page compose un message avec vos coordonnées, sans compte UNIVIA. L’équipe vous recontacte pour organiser une démonstration guidée de cinq minutes. Aucun accès public à un tenant de test ni aucun identifiant de démonstration n’est publié.",
  },
  {
    question: "UNIVIA est-il certifié conforme ou audité en sécurité ?",
    answer:
      "Aucune certification juridique ou attestation indépendante de sécurité n’est revendiquée ici. Les contrôles de code, les migrations, les permissions et les paramètres réellement déployés doivent être vérifiés avant un pilote sur des données réelles.",
  },
  {
    question: "L’application mobile est-elle prête pour tous les rôles ?",
    answer:
      "Le client mobile est centré sur le pointage. Il ne constitue pas un portail mobile complet pour la direction, les enseignants, les étudiants ou les parents. Les parcours mobile et la synchronisation hors ligne restent soumis à des tests et validations.",
  },
];

export default function FAQ() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const toggle = (index: number) => {
    setOpenIndex((prev) => (prev === index ? null : index));
  };

  return (
    <section id="faq" className={styles.section} aria-labelledby="faq-title">
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Questions fréquentes</p>
          <h2 id="faq-title" className={styles.title}>
            FAQ
          </h2>
          <p className={styles.subtitle}>
            Les réponses aux questions les plus courantes sur UNIVIA.
          </p>
        </header>

        <div className={styles.accordion}>
          {faqs.map((faq, index) => (
            <details
              key={index}
              className={styles.accordionItem}
              open={openIndex === index}
              onToggle={() => toggle(index)}
            >
              <summary className={styles.accordionSummary}>
                <span className={styles.accordionQuestion}>{faq.question}</span>
                <span className={styles.accordionIcon} aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </summary>
              <div className={styles.accordionContent}>
                <p className={styles.accordionAnswer}>{faq.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
"use client";

import { useState } from "react";
import styles from "@/components/dashboard/Management.module.css";

const plans = [
  { code: "starter", name: "Starter", description: "Socle minimal pour démarrer." },
  { code: "professional", name: "Professionnel", description: "Pour les établissements aux besoins étendus." },
  { code: "enterprise", name: "Entreprise", description: "Pour les grands établissements et groupes." },
] as const;

export default function SubscriptionPlanCatalog() {
  const [selected, setSelected] = useState("starter");
  return (
    <section className={styles.planCatalog} aria-label="Catalogue des trois forfaits">
      <header>
        <p className={styles.eyebrow}>LES TROIS FORFAITS</p>
        <h2 className={styles.panelTitle}>Choisir une offre</h2>
        <p className={styles.panelHint}>Starter est présélectionné comme socle minimal. Les prix restent à définir. Cette sélection est visuelle et ne modifie pas l’abonnement enregistré.</p>
      </header>
      <div className={styles.planCatalogGrid}>
        {plans.map((plan) => {
          const active = selected === plan.code;
          return <button key={plan.code} type="button" aria-pressed={active}
            className={active ? styles.planChoiceSelected : styles.planChoice}
            onClick={() => setSelected(plan.code)}>
            <span className={styles.planChoiceState}>{active ? "Sélectionné" : "Sélectionner"}</span>
            <strong>{plan.name}</strong><span>{plan.description}</span><b>Prix à définir</b>
          </button>;
        })}
      </div>
    </section>
  );
}

# Captures de la démo pilote — UNIVIA

**Issue :** #463 · **Date :** 24 décembre 2026 · **Environnement :** `http://localhost:3000/demo/etablissement-1` (démo parité app, données **fictives** uniquement).

Ces captures ont été prises sur l'application de démonstration en cours d'exécution locale, sans compte réel, sans appel vers Supabase Production, sans paiement ni envoi réel. Les noms, matricules, codes QR et montants sont synthétiques (`@demo1.univia.test`, `D1-26-***`, `DEMO-QR-D1-26-***`). Aucun élève réel, y compris mineur, n'apparaît.

| Fichier | Légende courte |
| --- | --- |
| `carte-qr-fictive.png` | Carte QR imprimable de la démo : Mamadou Diallo, Licence 1 Gestion, matricule `D1-26-001`, code QR `DEMO-QR-D1-26-001`. |
| `scan-qr-demo.png` | Pointage / lecture du code QR fictif : sélection de `Mamadou Diallo · DEMO-QR-D1-26-001` pour le cours « Comptabilité générale · 4 », statut Présent. |
| `presence-enregistree.png` | Présence enregistrée : confirmation « Présence enregistrée. » et ligne `Mamadou Diallo · 08:12 · Présent · Scan QR (démo)` dans le suivi des présences. |
| `tableau-de-bord-direction.png` | Vue Direction « Aujourd'hui » : bloc « Maintenant — Décisions qui bloquent l'école » et boîte d'actions « À traiter » (5 demandes fictives), sans KPI sur l'accueil. |

Le parcours correspondant, étape par étape avec résultats attendus et conduite à tenir en cas d'écart, est décrit dans `docs/GUIDE_TEST_MANUEL_DEMO_PILOTE.md` (#462).

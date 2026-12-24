# Plan d'exécution — issues #550, #551, #586, #587, #588, #589, #590, #600, #602

État de référence : `origin/main` = `f91c4cb` (2026-12-24).
Branche d'exécution : `feat/boucle-issues-550-602`.
Données : exclusivement synthétiques. Aucune mutation Supabase Production,
aucun envoi réel, aucun paiement réel, aucun déploiement.

## 1. État constaté et répartition

| Issue | Socle déjà livré sur `main` | Ce qui est exécuté ici | Ce qui reste bloqué / externe |
| --- | --- | --- | --- |
| **#602** Logo + loader | PR #603 (`0b8287b`) : `UniviaLogo`, `UniviaLoader`, favicon/apple-icon/OG/Twitter, scanner PWA et mobile régénérés, `loading.tsx`, tests `brand-logo.test.ts` ; déploiement app validé par Patrick | Vérification (`tests/brand-logo.test.ts`) | Déploiement `univia.page.gd` bloqué par la facturation GitHub Actions ; test Android réel icône/splash ; validation visuelle finale Patrick |
| **#600** Setup Windows | PR #604 (`f91c4cb`) : `/setup`, choix local/cloud persistant, licence Ed25519, grâce 30 j, diagnostic LAN, SQLite WAL + outbox, shell Tauri 2, `tests/desktop-onboarding.test.ts`, `tests/local-sync.test.ts`, `tests/tauri-desktop-shell.test.ts` | Vérification | Build MSI réel (runner GitHub bloqué par billing, WebKitGTK/rsvg2 absents localement), signature Authenticode, auto-update signé, installation Windows réelle, essai LAN multi-postes, modes métier locaux |
| **#590** Écran « maintenant » | PR #597 (`7f5bfc8`) : composant par rôle, cours en cours/prochain, prochaine action réelle hors horaire, `tests/now-screen.test.ts` | Vérification | Captures app connectée datées du jour + action principale chronométrée <1 min en conditions réelles |
| **#589** Actions de masse | PR #597 : lots sur demandes, paiements conformes et relances impayés (envoi simulé), journal/outbox par ligne, plafond tenant, `tests/work-queue.test.ts` | Vérification | Preuve app connectée + journal vérifié en base ; relance réelle dépend de #586 |
| **#588** Accueil = file | PR #597 : accueil « Aujourd'hui » = Maintenant + file triée, décision sur place, zéro KPI, KPI dans Rapports, `tests/dashboard-navigation.test.ts` | Vérification | Captures avant/après app connectée par rôle + validation visuelle Patrick |
| **#551** Performance | PR #552, #556/#557 : requêtes parallélisées, SWR 30 s, pagination 25/page, CSS 171→156 Ko, `tests/` associés | Vérification | TTFB / temps interactif réels après déploiement autorisé, pagination/code-splitting complémentaires |
| **#550** Refonte UX | PR #553-#558, #585 : design system ActionMenu/EmptyState, formulaires repliés, recherche d'abord, correction dépense comptable | Vérification | Parcours guidés complets des autres rôles + validation visuelle Patrick avant déploiement |
| **#586** WhatsApp/SMS réel | Outbox `#221` + worker sans fournisseur (`email` supprimé), scénario 8 prouvant le trou « file qui dort » | **Exécuté ici** : module contractuel en mémoire (non branché à l'outbox base de données ni au worker) — WhatsApp primaire + repli SMS unique, journal append-only `provider: "simulated"` / `real_send: false`, retries/backoff bornés, dédoublonnage, préférences/désabonnement, rappel de demande dormante 48 h, recalcul du corps côté serveur (isolation tenant) — `src/lib/notification-delivery.ts` + 6 tests dans `tests/notification-delivery.test.ts` | Envoi réel : **décision Patrick requise** (fournisseur + coût, #221) ; message reçu sur un vrai téléphone + capture ; aucune intégration fournisseur réel sans cette décision |
| **#587** Orange Money + rapprochement | Paiement déclaré puis validation manuelle (`payment-validation.ts`), reçu PDF (`payment-receipt.ts`) | **Exécuté ici** : moteur sandbox en mémoire (non branché base de données, route ni écran comptabilité) + rapprochement automatique — initiation, confirmation par webhook signé HMAC (#435), idempotence par `event_id`/`transaction_id`, rapprochement élève/échéancier, doublon/partiel/supérieur/référence inconnue/hors tenant isolés, reçu PDF + empreinte SHA-256, solde à jour, événement `payment.validated` — `src/lib/orange-money-sandbox.ts` + 4 tests dans `tests/orange-money-sandbox.test.ts` | Compte marchand Orange Money, frais, **autorisation explicite Patrick**, environnement sandbox réel puis bout-en-bout réel avec captures ; aucun appel réseau ni argent réel ici |

## 2. Garde-fous de l'exécution

- **Aucun envoi réel** (#586) : `resolveNotificationSendMode` retourne `simulated` par défaut ; le mode `live` est refusé sans décision explicite et sans fournisseur intégré. Chaque entrée du journal porte `provider: "simulated"` et `real_send: false`.
- **Aucun paiement réel** (#587) : le module est nommé `orange-money-sandbox`, n'a aucune dépendance réseau et refuse tout mode `live` ; seules des données synthétiques sont utilisées dans les tests.
- **Isolation tenant** : tout message ou rapprochement vérifie l'appartenance `school_id` et n'utilise que des liens d'action internes au tenant (`isSafeActionPath`) ; aucun contenu d'une autre école ne peut apparaître dans un message.
- **Idempotence** : déduplication par `dedupe_key`/`event_id`/`transaction_id` ; un rejeu ne crée ni doublon de message, ni double crédit.
- **Démo en parité** : inchangée, aucun comportement réel ajouté sans décision.

## 3. Vérifications réellement exécutées

Sur `feat/boucle-issues-550-602` : `npm test` **982/982**, `npm run typecheck`
OK, `npm run lint` OK (`--max-warnings 0`), `npm run build` OK.
La CI GitHub n'est pas présentée comme verte si elle reste bloquée par la
facturation. Aucune issue n'est fermée sur la seule base de cette PR : leurs
critères exigent preuve visuelle, build Windows ou décision Patrick ; chacune
reste ouverte avec un commentaire précis sur l'avancement et le blocage.

# UNIVIA — Décisions institutionnelles Bloc D (à remplir)

**Base vérifiée :** `main` `adc70ff` (2026-12-30).  
**Statut :** aucune décision ci-dessous n'est prise par ce document. Chaque
ligne « Décision » reste vide tant que Patrick, l'établissement ou le
référent compétent ne l'a pas validée. Aucune activation Production, aucun
envoi réel, aucun paiement réel et aucune donnée réelle ne découlent de ce
fichier.

Issues couvertes : #213, #212, #210, #204, #189, #175, #171, #648, #649.

## #213 — Provisionnement et onboarding SaaS

État prouvé dans le code : provisionnement idempotent journalisé
(`src/lib/provisioning.ts`, routes `src/app/api/platform/provisioning*`),
étapes serveur `create_subscription`, `resolve_entitlements`,
`init_academic_settings`, `verify_isolation` ; `invite_director` et
`acceptance_gate` restent manuelles (409, aucun e-mail réel). Runbook :
`docs/ONBOARDING_ECOLE.md`.

Options pour l'invitation du premier Directeur :

- A. Lien d'invitation envoyé par le fournisseur e-mail transactionnel
  choisi pour UNIVIA (à nommer), expiration et révocation tracées.
- B. Lien à usage unique généré par la plateforme et transmis hors bande
  par l'opérateur, sans mot de passe temporaire.
- C. Création assistée en présence de l'établissement, activation par le
  Directeur lui-même, preuve d'acceptation signée avant ouverture.

Décision attendue : canal d'invitation, durée de validité, qui valide
l'acceptation (Patrick + établissement), critères d'import/formation.
Décision : ____________________________________________

## #212 — Facturation SaaS

État prouvé : modèle brouillon/avoir/rapprochement manuel séparé des frais
étudiants (`src/lib/saas-billing.ts`) ; émission officielle bloquée sans
`fiscalValidated` ; paiement en ligne désactivé par défaut
(`UNIVIA_SAAS_ONLINE_PAYMENT_ENABLED`).

Options :

- A. Suivi interne uniquement (brouillons + règlements manuels) jusqu'à
  validation fiscale écrite.
- B. Émission officielle après validation du référent fiscal/comptable :
  numérotation, taxes, mentions, avoirs, archivage.
- C. Prestataire de paiement en ligne ajouté seulement après B et après
  validation contractuelle du prestataire.

Décision attendue : référent fiscal nommé, format de numéro, taxe
applicable ou exonération, mentions obligatoires, délai de paiement.
Décision : ____________________________________________

## #210 — Cycle de vie des abonnements

État prouvé : machine à états essai/actif/en retard/suspendu/résilié/expiré,
transitions plateforme manuelles tracées, motif obligatoire pour
suspendre/résilier, lecture/export conservés après suspension
(`src/lib/subscription-lifecycle.ts`). `docs/SAAS_PLANS.md` mentionne une
grâce de 7 jours issue de Notion, et l'essai libre code 7 jours
(`FREE_TRIAL_GRACE_DAYS`) ; la règle contractuelle définitive n'est pas
validée dans l'issue.

Options :

- A. Grâce unique de 7 jours après échéance, puis suspension manuelle
  tracée ; lecture/export conservés, écriture bloquée.
- B. Grâce différente par formule ou par contrat, stockée dans
  `grace_period_days` à la création de l'abonnement.
- C. Aucune suspension automatique : relances, puis décision humaine
  motivée au cas par cas.

Décision attendue : durée de grâce contractuelle, préavis, durée de
lecture/export après résiliation, sort des données (jamais de suppression
pour défaut de paiement sans règle validée).
Décision : ____________________________________________

## #204 — Portail Parent/Tuteur

État prouvé : modèle dormant désactivé par défaut
(`src/lib/guardian-portal.ts`, `UNIVIA_GUARDIAN_PORTAL_ENABLED`), liens
validés par l'établissement + consentement accordé + périmètres explicites,
aucune membership scolaire, aucun auto-rattachement. Un parcours séparé de
consultation par lien personnel en lecture seule existe aussi
(`src/lib/guardian-magic-link.ts`, double activation serveur + école,
désactivée par défaut).

Options :

- A. Rester dormant jusqu'à demande institutionnelle écrite.
- B. Activer uniquement la consultation par lien personnel, par école,
  périmètres présence/résultats publiés, expiration courte.
- C. Activer le compte parent avec liens multi-étudiants du même tenant,
  après règles consentement/majorité validées.

Décision attendue : demande institutionnelle, qui consent (parent,
étudiant majeur, établissement), retrait/révocation, périmètres visibles,
durée des liens.
Décision : ____________________________________________

## #189 — Progression académique

État prouvé : proposition dérivée uniquement d'un résultat validé/publié et
d'une règle institutionnelle active ; sans règle validée, décision manuelle
motivée obligatoire (`src/lib/progression.ts`, écran cohorte).

Options :

- A. Proposition automatique seulement pour les cas couverts par la règle
  validée ; tout écart = motif écrit du jury/Scolarité.
- B. Aucune proposition : décision manuelle motivée pour chaque étudiant
  (plus lent, zéro règle supposée).
- C. Proposition en mode « brouillon jury » : visible, jamais appliquée
  sans confirmation explicite par cohorte.

Décision attendue : cas limites approuvés par l'établissement pilote
(crédits minimum, compensation, rattrapage, plafond de redoublement,
étudiant en fin de droits), exemples chiffrés signés.
Décision : ____________________________________________

## #175 — Portail candidat

État prouvé : compte candidat distinct, brouillon repris, référence non
prédictible, pièces obligatoires contrôlées, soumission idempotente,
journal d'accès aux pièces (voir commentaires de l'issue et
`src/lib/candidate-application.ts`). Aucune durée de conservation chiffrée
n'est approuvée (`docs/PRIVACY_COMPLIANCE.md` §5).

Options de conservation des pièces/dossiers :

- A. Suppression/anonymisation après la campagne + délai validé, sauf
  candidat admis converti en étudiant.
- B. Archivage restreint pendant une durée validée pour recours/audit,
  accès journalisé, puis suppression.
- C. Conservation par l'établissement hors UNIVIA après export, UNIVIA ne
  gardant que la trace de décision.

Décision attendue : durées par statut (brouillon, rejeté, retiré, admis),
formats/tailles de pièces, qui peut consulter, procédure d'effacement.
Décision : ____________________________________________

## #171 — Inscriptions et règles académiques versionnées

État prouvé : inscriptions administratives/pédagogiques distinctes, cycle
brouillon/en attente/validé/suspendu/clôturé, rôles académiques uniquement,
motif pour suspendre/clôturer (`src/lib/enrollment-lifecycle.ts`) ; règles
académiques configurables par programme/version/année avec source et
validateur (`academic_rules`), inactives sans validation. Le LMD n'est pas
imposé à toutes les formations.

Options :

- A. Valider un jeu de règles par formation pilote, versionné, avec
  exemples de calcul signés avant activation.
- B. Garder les règles inactives et décider manuellement jusqu'au pilote.
- C. Activer formation par formation, jamais globalement.

Décision attendue : valeurs validées (compensation, seuils UE/EC,
rattrapage, redoublement, délais), autorité signataire, date d'effet,
cas limites.
Décision : ____________________________________________

## #648 — TypeScript 7

État prouvé le 2026-12-30 : racine en TypeScript 5.9.3 (PR #624 fermée),
`typescript-eslint` 8.77.0 dans le dépôt et 8.79.0 au registre avec peer
`typescript >=4.8.4 <6.1.0` ; `eslint-config-next` 16.5.3 même plafond.
Ignore Dependabot major `typescript` racine déjà ajouté (PR #652).

Options :

- A. Rester en 5.9.x jusqu'à un peer `typescript-eslint` +
  `eslint-config-next` acceptant 7.x, puis PR dédiée typecheck+lint+build.
- B. Side-by-side expérimental : API TypeScript 6 pour ESLint, compilateur
  7 sous alias — complexité et risque de divergence, à ne pas adopter sans
  bénéfice mesuré.
- C. Monter d'abord en TypeScript 6.x compatible `<6.1.0` si un besoin
  concret apparaît, sans sauter en 7.

Décision attendue : Patrick choisit A (défaut sûr), B ou C, et le critère
de réévaluation (release upstream acceptant 7.x).
Décision : ____________________________________________

## #649 — Migration Expo SDK 51 vers 58

État prouvé : `mobile/package.json` en Expo ~51, React Native 0.74.5,
React 18.2, `expo-camera` ~15, `expo-barcode-scanner` ~13 (inutilisé dans
le code du scanner, qui utilise `CameraView` d'`expo-camera`),
`jest-expo` ~51, `postinstall` de patch tar. Ignores Dependabot majors
`expo`, `expo-*`, `jest-expo`, `react-native`, `typescript` déjà en place
(PR #652). SDK 58 = React Native 0.88 / React 19.3 / Node 22.13+.

Plan sans upgrade risqué (à valider avant exécution) :

1. Branche dédiée par palier de SDK (52, 53, … 58), jamais un saut direct
   51 vers 58 ; `expo install --fix` + `expo-doctor` à chaque palier.
2. Retirer `expo-barcode-scanner` avant la montée si l'inutilisation est
   confirmée ; aligner camera/secure-store/status-bar/splash-screen/
   async-storage sur le SDK cible à chaque palier.
3. Vérifier si le `postinstall` tar reste nécessaire à chaque palier.
4. `jest-expo` aligné sur le SDK ou retiré si les tests mobiles restent
   en `node --test`.
5. Build Android réel + test scanner QR par Patrick (#420) avant tout
   merge du palier final ; aucun merge sur la seule foi des tests locaux.

Décision attendue : Patrick valide le rythme (paliers successifs ou
chantier unique), le sort de `jest-expo`, et le moment du test Android réel.
Décision : ____________________________________________

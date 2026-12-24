# Périmètre pilote UNIVIA

_Décision du 2026-12-11. Issue chapeau : #419._

UNIVIA se concentre sur un pilote livrable et vendable à un premier
établissement. Le produit a grandi bien au-delà de son cœur initial
(présences) ; l'objectif n'est pas de retirer ce qui existe, mais de figer un
périmètre clair, stabiliser ce qui est gardé, et geler le reste jusqu'à ce
qu'un établissement pilote paie et demande la suite.

## Périmètre gardé (stabilisé et vendu)

- Cartes étudiantes QR imprimables
- Scanner de présences — **l'application mobile reste**, le scanner
  fonctionne avec ; on ne sépare pas les deux
- Suivi des présences (saisie, absences, vue du jour)
- Tableau de bord direction
- Isolation multi-établissements (un compte = un établissement)
- Socle nécessaire : classes, cours, gestion des élèves, comptes et rôles

## Modules gelés (code conservé, aucune suppression)

Comptabilité, scolarité/frais, paie des enseignants, admissions, documents
officiels, bourses/exonérations, crédit étudiant, échéanciers et moyens de
paiement, alertes d'impayés, plans SaaS/entitlements, migration Laravel
(#415), ainsi que les modules dormants explicitement gelés par #594 :

- **Bibliothèque** (`library`, prêts/retours) ;
- **Inventaire** (`inventory`, immobilisations et réservations) ;
- **Stages, mémoires et alumni** (`career`) ;
- **RH et paie du personnel** (`hr-payroll`) ;
- **Multi-campus** (`campuses`) ;
- **Services de campus** (`campus-services` : résidences, transport, restauration).

Cette liste de référence vit dans `src/lib/frozen-modules.ts` et est couverte
par `tests/frozen-modules.test.ts` : chaque module est désactivé par défaut
(`enabled = false`) et aucune de ses entrées n'apparaît dans la navigation
quotidienne, quel que soit le rôle ou le mode pilote.

« Gelé » veut dire :

- pas de nouvelle fonctionnalité, pas d'extension de périmètre ;
- seules les corrections de sécurité et de stabilité sont acceptées ;
- le code, les routes, les migrations et les données restent intacts et
  réactivables ;
- les écrans gelés sont masqués de la navigation du pilote (voir ci-dessous).

### Critère de dégel

Un module dormant ne rouvre qu'après une **décision écrite** consécutive à une
preuve réelle chez un établissement : boucle **paiement rapproché →
notification réellement reçue → décision en une action → parcours téléphone
(#420)** validée. Une PR, un test unitaire ou une démo ne suffisent pas. Le
dégel doit nommer le module, le besoin validé par l'établissement et la
référence de décision ; sinon le module reste gelé et désactivé par défaut.

## Navigation du pilote

La liste des vues gelées vit dans `src/lib/dashboard-navigation.ts`
(`PILOT_FROZEN_VIEWS` : `enseignants`, `scolarite`, `comptabilite`) et est
couverte par `tests/dashboard-navigation.test.ts`.

- Par défaut, le mode pilote est actif : ces vues n'apparaissent pas dans la
  navigation du tableau de bord, et les sections devenues vides (Finances)
  ne sont pas affichées.
- `NEXT_PUBLIC_UNIVIA_PILOT_MODE=off` réaffiche la navigation complète, sans
  changement de code (stabilisation interne, démonstrations avancées).
- Une vue gelée reste « activée » (`isDashboardViewEnabled`) : le module
  continue de fonctionner et d'être testé pendant le gel.

Le masquage est une mesure de simplicité produit, pas une mesure de
sécurité : l'accès direct et les permissions serveur des modules gelés sont
évalués dans l'issue P0 sécurité du pilote (#421).

## Règle pendant le pilote

Toute nouvelle fonctionnalité hors périmètre gardé attend la fin du pilote,
sauf correction de sécurité ou de stabilité du périmètre gardé. Les demandes
de l'établissement pilote sont consignées avant toute décision de dégel.

## Critères de sortie

- Parcours démo bout-en-bout vérifié (#420)
- P0 sécurité du périmètre pilote traités ou acceptés par écrit (#421)
- Navigation pilote sans les modules gelés (#422)
- Checklist de livraison et onboarding manuel prêts (#423, voir
  [`docs/PILOT_DELIVERY_CHECKLIST.md`](./PILOT_DELIVERY_CHECKLIST.md))
- Un établissement pilote installé manuellement, cartes QR imprimées, scanner
  utilisé en conditions réelles

## Références

- #144 — extensions produit après le pilote (cadrage réactivé par cette
  décision, historique conservé)
- #150 — qualité, sécurité et préparation du pilote (validation Go/No-Go)
- `docs/PILOT_UAT_CHECKLIST.md`, `docs/ONBOARDING_ECOLE.md`

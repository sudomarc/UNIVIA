# UNIVIA — Parcours d'onboarding d'un établissement

**Issue de suivi :** #234  
**Version :** 1.1 — 1 décembre 2026  
**Statut :** procédure de travail à valider ; aucun onboarding réel n'est attesté par ce document.

Ce runbook décrit les étapes à préparer avant d'ouvrir UNIVIA à un établissement. Il ne constitue ni une autorisation d'opérer sur Production, ni une preuve que les prérequis techniques, contractuels ou juridiques sont remplis.

## Règles non négociables

- Le seul projet Supabase distant autorisé comme cible UNIVIA est le projet Production existant univia.
- L'inventaire de l'issue #156 signale également un projet univia-staging déjà existant. Il ne doit pas être utilisé, alimenté, supprimé ou modifié par ce runbook ; toute décision à son sujet appartient explicitement au mainteneur.
- Ne créer aucun autre projet, base, clone ou branche Supabase distante.
- Aucune migration, écriture de données, création de compte Auth, modification Storage ou configuration Production sans autorisation explicite préalable, sauvegarde vérifiée, plan d'exécution/retour et revue humaine.
- Ne jamais injecter de fixtures ou de données fictives dans les tenants réels. Les tests utilisent CI, mocks et données synthétiques isolées.
- Un compte scolaire appartient à un seul établissement. Le rôle DEV plateforme ne crée pas de membership scolaire et ne donne aucun accès automatique aux dossiers clients.
- Un abonnement et les permissions individuelles restent deux contrôles distincts.

## Phase 0 — Porte de préparation

Aucune étape de création client ne commence tant que les points applicables ci-dessous n'ont pas de preuve vérifiable.

| Contrôle | Preuve attendue | État connu au 1 décembre 2026 |
|---|---|---|
| Cible Supabase Production | Identifiant de projet confirmé sans secret | Projet univia identifié dans #156 |
| Schéma et historique des migrations | Inventaire lecture seule à jour, divergences résolues ou plan approuvé | Des divergences sont documentées dans #157 ; revalidation nécessaire |
| Migrations multi-écoles, LMD, admissions et finances | Historique distant et schéma comparés, revue humaine documentée | Application Production non attestée ici |
| Buckets privés et policies Storage | Contrôle des objets, ACL et policies sur Production | Non attesté ici |
| CI | Run CI vert sur le commit candidat | Le run #46572850627 est vert sur ba02cfd850a5cf585adaece2cbc3f5551eb26e8f ; il ne vérifie pas le schéma Production |
| Récupération | Sauvegarde vérifiée et procédure de restauration réaliste | Procédure écrite dans #165 ; exercice réel non attesté |
| Confidentialité et contrats | Validation par les responsables compétents, contrats et contacts confirmés | DPO, DPA et validation juridique restent à confirmer dans #227 |
| Support et incidents | Contacts nommés et procédure exercée | Non attesté |
| Tenant de démonstration | Audit d'isolation, autorisation explicite et règles d'accès | #228 est ouvert ; aucune disponibilité ni aucun compte de démo n'est présumé |

Le rapport de réconciliation #157 décrit des migrations locales non présentes dans l'historique distant lors de son inspection. Ce rapport doit être actualisé avant toute opération ; la CI ne remplace pas une vérification PostgreSQL Production.

## Phase 1 — Décisions et préparation du contrat

**Responsable :** propriétaire produit avec l'établissement et les référents compétents.

1. Confirmer l'identité juridique de l'établissement, son représentant habilité et le périmètre du service.
2. Valider les modules réellement livrés et autorisés. Ne pas vendre une page, une API ou une migration locale comme un parcours Production opérationnel.
3. Définir les responsables côté établissement : direction, scolarité, comptabilité, référent sécurité et contacts d'incident.
4. Faire valider les règles académiques, financières, de conservation et de support applicables à l'établissement.
5. Enregistrer les décisions et les points non décidés ; ne pas inventer de règles métier pour débloquer l'onboarding.

**Sortie :** périmètre, responsabilités et décisions signés ou explicitement acceptés par les personnes habilitées.

## Phase 2 — Autorisation de création

**Responsable :** mainteneur / opérateur Production autorisé.

1. Vérifier que les prérequis de Phase 0 sont toujours valides.
2. Préparer un plan d'exécution indiquant les objets touchés, les risques, les contrôles post-opération et le retour arrière.
3. Obtenir l'autorisation écrite explicite du mainteneur pour les mutations Production concernées.
4. Vérifier la sauvegarde avant d'effectuer une opération.
5. Créer l'établissement uniquement via le parcours applicatif validé, sans SQL ad hoc ni contournement des contrôles.

**Sortie :** établissement créé et contrôle non destructif de son état, si et seulement si l'opération a été autorisée et exécutée.

## Phase 3 — Identité et équipe

1. Inviter le directeur via le flux Auth pris en charge ; ne jamais transmettre de mot de passe partagé ou temporaire.
2. Vérifier l'adresse, l'activation, le membership unique et le rôle attribué.
3. Ajouter les autres membres par invitations individuelles et rôles limités.
4. Tester les refus : compte non rattaché, membership suspendu, autre tenant et rôle sans capacité requise.
5. Documenter les personnes habilitées et le processus de retrait d'accès.

**Sortie :** chaque compte accède uniquement à l'établissement et aux fonctions autorisés.

## Phase 4 — Paramétrage et import

1. Valider l'année académique, les formations, niveaux, semestres, groupes et calendriers avec l'établissement.
2. Définir la devise et le fuseau horaire à partir de paramètres réellement supportés ; aucun changement d'affichage ne convertit les montants.
3. Préparer un fichier d'import fourni par l'établissement, contrôler les champs et obtenir sa validation avant toute importation.
4. Utiliser le mécanisme d'import lorsqu'il est livré et testé ; conserver le rapport d'erreurs et le rapprochement des lignes.
5. Ne pas utiliser les dossiers réels pour des exercices ou des essais de formation.

**Sortie :** paramétrage approuvé et import autorisé, contrôlé et rapproché.

## Phase 5 — Formation

Tant que #228 n'a pas établi un tenant de démonstration sûr et expressément autorisé, les exercices ne sont pas exécutés dans Production. Utiliser des scénarios documentaires et les fixtures CI/mocks uniquement dans leur contexte de test.

Lorsqu'une démonstration opérationnelle sera autorisée, vérifier avant la session :
- le tenant dédié et son cloisonnement ;
- les comptes fictifs individuels, leurs permissions et leur révocation ;
- l'absence de données réelles d'élèves ;
- les fonctionnalités réellement disponibles pour chaque rôle ;
- l'autorisation et les limites de tout accès de formation.

Aucun identifiant de test, mot de passe ou tenant de démonstration n'est fourni ou présumé par ce document.

## Phase 6 — Acceptation et ouverture

Avant l'utilisation réelle, faire exécuter les scénarios du périmètre sous chaque rôle concerné : connexion, élèves, admissions si autorisées, inscriptions, présence, exports, paiements ou dépenses si activés, clôture de session et révocation.

Consigner les versions, résultats, défauts, limites et décision d'ouverture. Les contrôles CI ne prouvent pas le comportement de Production. Les vérifications Production restent non destructives sauf autorisation explicite séparée.

## Phase 7 — Suivi après ouverture

- Nommer un responsable de suivi côté UNIVIA et côté établissement.
- Suivre les incidents avec une référence et une gravité ; ne pas publier de délai de résolution non validé.
- Contrôler les accès, memberships et entitlements après chaque changement.
- Réexaminer les imports, exports et demandes de droits selon la procédure approuvée.
- Organiser une revue de démarrage et consigner les actions correctives.

## Checklist de décision

- [ ] Décisions produit, académiques, financières et contractuelles validées
- [ ] État des migrations et de Production revalidé en lecture seule
- [ ] Revue humaine SQL/RLS/Auth/Storage obtenue
- [ ] Sauvegarde vérifiée et plan d'exécution/retour accepté
- [ ] Autorisation explicite du mainteneur obtenue pour les mutations envisagées
- [ ] Identités et permissions vérifiées
- [ ] Import préparé, autorisé et rapproché
- [ ] Formation limitée à un environnement/dataset explicitement autorisé
- [ ] Tests d'acceptation par rôle exécutés et résultats consignés
- [ ] Décision d'ouverture documentée

**Statut final :** ce runbook est un cadre de préparation. Il ne certifie pas que l'environnement Production est prêt, qu'un tenant de démonstration existe ou qu'un établissement a été onboardé.

## Provisionnement technique idempotent (#213)

`POST /api/platform/provisioning` (rôle plateforme `dev` uniquement,
en-tête `Idempotency-Key` obligatoire) crée le tenant et journalise le
run dans `provisioning_runs` / `provisioning_steps`. Rejouer la même
clé rend le même run et les étapes restantes, sans doublon.

Étapes, dans l'ordre, chacune avec responsable et preuve attendue :

| Étape | Responsable | Preuve |
|---|---|---|
| `validate_input` | Plateforme | Nom, slug non réservé, plan et email Directeur validés |
| `create_tenant` | Plateforme | École créée, slug unique, aucune donnée copiée |
| `create_subscription` | Plateforme + contrat | Abonnement selon décision approuvée (#210) |
| `resolve_entitlements` | Serveur | Entitlements recalculés depuis le plan (#208) |
| `invite_director` | Plateforme | Invitation par lien sûr, aucun mot de passe temporaire ; Directeur sans membership dans un autre établissement |
| `init_academic_settings` | Direction + Scolarité | Année, périodes et référentiels minimaux du tenant |
| `verify_isolation` | Plateforme | Contrôles tenant : aucun accès croisé, rôles vérifiés |
| `acceptance_gate` | Propriétaire produit + établissement | Import validé, formation faite, critères d'acceptation signés avant bascule |

Un échec partiel se reprend à la première étape non `done`. Aucune
étape n'exige le partage d'un mot de passe ou d'une clé secrète.
Toute opération Production reste soumise à autorisation explicite,
sauvegarde vérifiée et revue humaine.

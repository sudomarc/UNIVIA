# UNIVIA — Inventaire technique de confidentialité et validations requises

**Issue de suivi :** #227  
**Version :** 1.2 — 8 décembre 2026  
**Statut :** inventaire technique préliminaire ; aucune certification de conformité juridique n'est revendiquée.

> Ce document n'est pas un avis juridique et ne détermine pas à lui seul les bases légales, durées de conservation, âges de consentement ou obligations de notification. Ces points doivent être validés par un conseil compétent et les responsables concernés pour chaque juridiction et chaque établissement.

La version précédente contenait des bases légales, durées, seuils d'âge et statuts de contrats fournisseurs présentés comme établis, alors que le DPO, certains champs de consentement, les procédures d'effacement et les preuves DPA étaient encore indiqués comme à faire. Ces éléments ne sont donc pas considérés comme validés.

## 1. Principes techniques à appliquer

- Limiter la collecte aux champs nécessaires à une finalité documentée.
- Séparer les données par établissement, rôle et ressource ; l'interface seule n'est pas une barrière.
- N'exposer aucune donnée personnelle dans les logs, fixtures, captures ou supports.
- Restreindre l'accès aux documents et photos ; produire les URL signées uniquement après contrôle d'autorisation.
- Utiliser uniquement des données synthétiques dans les tests.
- Documenter toute décision de conservation, d'export, d'archivage ou d'effacement avant de l'implémenter.
- Ne jamais considérer l'existence d'une colonne ou d'une route comme la preuve qu'un processus de droits des personnes est complet.

## 2. Catégories de données à inventorier

| Catégorie | Exemples de données | Contrôles techniques à examiner |
|---|---|---|
| Identité scolaire | Nom, prénom, identifiant interne | Accès par membership, rôle et tenant ; minimisation |
| Présence | Séance, horodatage, statut | Contexte de séance, exactitude et export autorisé |
| Documents | Pièces de candidature ou documents administratifs | Bucket privé, ownership, MIME, taille, URL signée, journalisation |
| Images | Photo de profil ou d'identification | Finalité, accès, consentement éventuel, stockage et durée à valider |
| Données financières | Frais, règlements, dépenses | Droits financiers, audit, séparation des flux et exports |
| Authentification | Email, sessions et événements de sécurité | Accès restreint, minimisation des journaux et durée à valider |
| Audit | Acteur, action, ressource, contexte | Intégrité, accès par rôle, minimisation des données contextuelles |

Cette liste doit être confrontée aux schémas réellement déployés et aux données collectées par les clients. Elle ne prouve pas que tous les champs ou contrôles correspondants existent en Production.

## 2.1 État Storage Production vérifié — 8 décembre 2026 (lecture seule)

Les métadonnées Supabase Production et des comptages agrégés ont été vérifiés sans ouvrir ni télécharger de fichier :

- Bucket `students` : `public = true`, mais 0 objet.
- Bucket `student-photos` : absent de Production.
- Bucket `school-documents` : `public = false`.
- Bucket `admission-documents` : absent de Production, alors que le code Admissions l'utilise.
- `students.photo_url` : 1 404 valeurs non nulles ; 1 404 chemins root-relative `/students/...`, 0 URL absolue. Aucun de ces chemins ne correspond à un objet actuellement présent dans le bucket `students`.

Ces constats ne permettent pas d'établir où les fichiers référencés sont servis ni de certifier leur confidentialité. Le champ `photo_url`, les helpers d'URL signée et les migrations privées présentes dans Git ne prouvent pas que les buckets et policies correspondants sont installés en Production. Les photos réelles restent bloquées par #162 / #142 ; les documents Admissions par la migration et le bucket privé à vérifier dans #320.

**Règle d'exploitation :** ne pas téléverser de photos ou documents confidentiels dans le bucket public `students`. Ne pas changer la visibilité, supprimer le bucket, déplacer des fichiers ou réécrire des références sans inventaire, contrôle d'intégrité, sauvegarde, rollback, revue humaine et autorisation Production explicite. Aucun fichier réel d'élève n'a été consulté pendant ce contrôle.

## 3. Rôles et accès

Les règles d'accès doivent respecter docs/ADMIN_ROLES.md :

- Les rôles scolaires opèrent uniquement dans le tenant correspondant à leur membership actif.
- Le compte DEV plateforme est distinct des memberships scolaires.
- DEV n'a aucun accès transversal implicite aux dossiers, paiements, présences ou fichiers des établissements.
- Un accès temporaire de support nécessitera une autorisation, un périmètre, une durée et un audit dédiés ; #243 reste ouvert.
- Les permissions métier et les entitlements de module sont deux contrôles distincts.

Aucune table de ce document ne doit présenter DEV comme un rôle de support ayant accès à « toutes » les données.

## 4. Consentement et demandes des personnes

Les finalités, bases légales, mécanismes de consentement, représentation des mineurs, modalités de retrait et preuves conservées doivent être définis et validés avant toute collecte correspondante.

Points techniques à vérifier dans le code et le schéma :
- existence et usage réel des champs de consentement ;
- séparation des consentements par finalité ;
- preuve de l'identité de la personne qui donne ou retire un consentement ;
- effet du retrait sur les photos, notifications et autres traitements ;
- processus de rectification, accès, portabilité, limitation et effacement ;
- conservation des journaux nécessaires sans garder des données non justifiées.

L'existence de photo_url, d'un archivage ou d'un export CSV ne suffit pas à prouver un traitement complet des droits des personnes. Les endpoints dédiés d'export/effacement doivent être vérifiés avant d'être annoncés comme disponibles.

## 5. Conservation, archivage et effacement

Aucune durée chiffrée n'est approuvée dans ce document. Pour chaque catégorie, le responsable du traitement et le conseil compétent doivent définir :
- la finalité et le fondement applicable ;
- la durée active et l'éventuelle période d'archivage ;
- l'événement de départ du calcul ;
- les exceptions, litiges et obligations de conservation ;
- la procédure d'effacement ou d'anonymisation ;
- la preuve d'exécution et les sauvegardes concernées.

Ne pas exécuter de suppression ou d'anonymisation massive sans procédure validée, autorisation explicite, sauvegarde vérifiée et analyse des cascades.

## 6. Sous-traitants et transferts

Aucun DPA, SCC, lieu d'hébergement ou transfert ne doit être considéré comme validé sur la seule base de ce fichier. Pour chaque fournisseur effectivement utilisé, archiver :
- l'entité contractante et le produit exact ;
- le DPA et ses annexes, version et date ;
- les lieux de traitement et transferts applicables ;
- les sous-traitants ultérieurs et mécanismes de transfert ;
- les mesures de sécurité et la procédure de fin de contrat.

Le statut des contrats Supabase, Vercel, Expo et GitHub doit être vérifié sur les documents signés réels. Le dépôt ne suffit pas à prouver leur signature.

## 7. Incidents et violations

Le plan doit définir les canaux de détection, responsables, conservation des éléments de preuve, confinement, évaluation du risque, communication et obligations de notification. Les autorités compétentes et délais applicables doivent être vérifiés par les responsables juridiques pour les juridictions concernées. Aucun contact DPO ou délai d'astreinte fictif n'est publié ici.

## 8. État de validation au 1 décembre 2026

| Élément | Statut prudent | Preuve attendue |
|---|---|---|
| Cartographie technique | Préliminaire | Inventaire du code, schéma et flux réels |
| Registre des traitements | Brouillon à valider | Finalités, responsables, destinataires, catégories et durées approuvés |
| DPO / référent données | Non confirmé | Désignation et coordonnées vérifiées |
| Consentement et mineurs | Non validé | Avis compétent et mécanismes techniques testés |
| Droits d'accès / portabilité | Incomplet / à vérifier | Parcours d'export de données personnelles vérifié |
| Effacement / anonymisation | Incomplet / à vérifier | Parcours testé, cascades et sauvegardes analysées |
| DPA / transferts | Non vérifiés ici | Contrats et annexes réels archivés |
| Procédure incident | À exercer | Responsables et exercice documenté |
| Revue juridique | Non attestée | Avis ou validation écrite et datée |

## 9. Actions requises avant pilote

1. Désigner les responsables de traitement et un référent/DPO lorsque requis.
2. Faire valider les finalités, bases, consentements, mineurs et durées par un conseil compétent.
3. Vérifier les contrats et documents de transfert des fournisseurs réellement utilisés.
4. Vérifier les parcours d'accès, d'export, de rectification, de limitation et d'effacement dans le code.
5. Examiner Auth, RLS, Storage et audit ; les changements sensibles requièrent revue humaine.
6. Exercer la procédure d'incident et enregistrer les mesures correctives.
7. Réviser ce document à partir des résultats observés et des validations reçues.

**Conclusion :** ce fichier est un inventaire de travail. UNIVIA ne doit pas être décrit comme juridiquement conforme tant que les validations et preuves ci-dessus ne sont pas obtenues.

## 10. Matrice technique vérifiable au 1 décembre 2026

Cette matrice distingue l'existence du mécanisme technique de sa validation juridique.

| Domaine | Éléments observés | Accès actuel | Statut juridique | Preuve restante |
|---|---|---|---|---|
| Identité | nom, prénom, email, matricule interne | membership et RLS tenant | Non validé | finalité, base, durée, rectification |
| Élèves mineurs | identité, classe, photo, téléphone | rôles scolaires autorisés | Non validé | tuteur/représentation et consentement |
| Présences | séance, heure, statut, source | tenant/rôle académique | Non validé | durée, correction et export |
| Documents candidats | code utilisant `admission-documents` ; bucket absent de Production au contrôle du 8 décembre 2026 | Non démontré en Production | Non validé | bucket privé, ownership, migration, rétention, effacement |
| Photos | `photo_url` : 1 404 chemins `/students/...` ; bucket `students` public mais vide ; bucket privé `student-photos` absent de Production | Aucune confidentialité Storage démontrée en Production | Non validé | localisation physique, bucket privé, accès tenant, consentement, retrait et durée |
| Finances | frais, paiements, dépenses | rôles finance | Non validé | durée, base, transfert et export |
| Authentification | email, sessions, événements | utilisateur et rôles système | Non validé | durée de session/journal |
| Audit | acteur, action, ressource, tenant | directeur/admin/DEV selon portée | Préliminaire | rétention et minimisation |
| Support | ticket, incident, acteur, tenant | rôles tenant/incident | Préliminaire | pièces, conservation et droits |
| Export | CSV, exports comptables/présences | rôles métier vérifiés | Préliminaire | avis, consentement et format |

## 11. Journal des décisions non tranchées

Toute clôture doit référencer une preuve écrite; les cellules suivantes ne constituent pas des décisions :

- identité du responsable de traitement ;
- référent/DPO ;
- base légale par catégorie ;
- âge ou mécanisme de représentation ;
- durée active ;
- période d'archivage ;
- délai d'effacement ;
- gouvernance des consentements ;
- droits d'export ;
- avis juridique ;
- DPA et transferts fournisseurs ;
- procédure d'incident ;
- liste des destinataires autorisés.

## 12. Règles avant implémentation technique

Avant tout endpoint d'export ou d'effacement :

1. vérifier l'identité et le membership actif ;
2. déterminer le tenant depuis le serveur ;
3. vérifier que chaque ressource appartient au même tenant ;
4. produire uniquement les données nécessaires ;
5. auditer la demande ;
6. limiter le volume ;
7. protéger contre les IDs arbitraires ;
8. prévoir une confirmation humaine pour l'effacement ;
9. analyser les cascades ;
10. vérifier sauvegarde/rollback ;
11. n'anonymiser que selon une règle validée.

# UNIVIA — Maquettes et contrat d’interface des espaces par rôle

## Objectif

Donner à chaque rôle un espace de travail cohérent, orienté métier, sans créer de commandes décoratives. Les maquettes sont statiques : les chiffres affichés dans les écrans réels doivent provenir des requêtes du backend. En cas d’indisponibilité d’une source, afficher un état d’erreur ou une absence de donnée, jamais une valeur d’exemple.

## Système visuel commun

- Navigation latérale sur grand écran, navigation horizontale compacte sur mobile.
- Barre supérieure : établissement, page courante, identité de session et déconnexion.
- Fond bleu-gris clair, surfaces blanches, bordures sobres, typographie système.
- Cartes KPI uniquement pour les indicateurs utiles au rôle connecté.
- Les actions restent dans les espaces métier qui les réalisent ; ne pas dupliquer les mêmes raccourcis dans la vue d’ensemble.
- Chaque page affiche clairement l’établissement et le rôle actifs.

## Navigation par rôle

| Rôle | Vue générale | Vie scolaire | Comptabilité | Équipe et accès |
|---|---:|---:|---:|---:|
| DEV / Super Admin | Oui | Oui, en contexte d’assistance | Oui, selon accès existant | Oui |
| Directeur | Oui | Oui | Oui | Oui |
| Administrateur | Oui | Oui | Oui | Oui |
| Comptable | Oui | Non | Oui | Non |
| Responsable scolarité | Oui | Oui | Non | Non |
| Enseignant | Oui | Espace pédagogique limité | Non | Non |
| Admissions | Non | Admissions uniquement | Non | Non |

La navigation applique les capacités définies dans `src/lib/school-permissions.ts`. Elle ne remplace jamais les vérifications côté serveur ou API.

## Maquettes fonctionnelles statiques

### 1. Super Admin — plateforme

- Vue d’ensemble : nombre et statut des établissements, comptes et activité de plateforme.
- Établissements : registre, identité, directeur, statut et accès au contexte scolaire.
- Comptes utilisateurs : identités, établissement, rôle et état d’accès.
- Activité et sécurité : journal d’audit et événements sensibles.
- Pas de rubrique de paramètres tant qu’aucun réglage global n’est réellement pris en charge par le backend.

### 2. Directeur — pilotage

- KPI : élèves, classes, enseignants, encaissements et dépenses.
- État de l’établissement : cours organisés, frais programmés et solde net.
- Synthèse financière avec renvoi vers la comptabilité.
- Accès à la vie scolaire et à la gestion d’équipe.

### 3. Administrateur — opérations

- KPI : élèves, enseignants, classes et cours.
- Synthèse des ressources opérationnelles.
- Suivi des opérations scolaires et des accès via les pages métier existantes.
- Accès à la vie scolaire, à l’équipe et à la comptabilité dans les limites du rôle.

### 4. Comptable — finances

- KPI : encaissements, dépenses, solde net et frais programmés.
- Historique récent des encaissements et dépenses.
- Formulaires de saisie des règlements et dépenses conservés depuis le workspace existant.
- Aucun dossier scolaire individuel ou menu académique.

### 5. Responsable scolarité — académique

- KPI : élèves, classes, enseignants et cours.
- Organisation pédagogique : classes, fiches enseignants et cours.
- Grilles de frais scolaires.
- Suivi des présences et dossiers élèves.
- Aucun accès à la comptabilité.

### 6. Enseignant — espace personnel

- KPI limités aux cours et classes affectés.
- Emploi du temps personnel.
- Présences des cours attribués.
- Liste d’élèves limitée aux classes affectées.
- Aucun accès aux données financières, à la gestion d’équipe ou aux opérations globales de scolarité.
- Si aucune fiche enseignant n’est associée, afficher une explication et ne pas exposer de données pédagogiques.

### 7. Admissions — candidatures

- Liste tenant-scoped des candidatures, avec recherche, filtres et consultation des dossiers.
- Lecture des pièces et de l'historique d'audit ; notes internes et transitions d'instruction.
- Aucun accès aux dossiers académiques, à la comptabilité, à l'équipe ou aux rapports.
- Les actions d'acceptation et de refus ne sont visibles et autorisées que pour le directeur.
- Aucune conversion automatique en dossier étudiant ou inscription pédagogique.

## Contrats de données et sécurité

- Toutes les requêtes métier restent limitées à l’identifiant de l’établissement résolu côté serveur (`school_id`).
- Les rôles et capacités restent issus de la session et du registre des rôles, jamais des champs éditables par le navigateur.
- Le rôle Enseignant doit être associé à une fiche enseignant avant d’afficher planning et listes.
- Les espaces Comptabilité et Vie scolaire réutilisent exclusivement les APIs tenant existantes.
- Ne pas introduire de données fictives, de métriques sans source, de boutons sans action ou de raccourcis redondants.
- Ne pas exposer la clé Supabase Service Role au client.

## Portée de cette refonte

La refonte porte sur la navigation partagée, la hiérarchie des tableaux de bord et la présentation des pages métier existantes. Elle ne crée pas de nouveaux contrats financiers, scolaires ou d’authentification. Les fonctions de création, modification, invitation et saisie continuent d’utiliser leurs handlers et composants existants.

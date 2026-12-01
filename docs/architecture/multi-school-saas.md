# Multi-écoles UNIVIA — fondation et école de démonstration

## Périmètre de cette première livraison

Cette étape prépare la base PostgreSQL au modèle multi-écoles et ajoute une deuxième école fictive dans les données de production, sans créer de compte Auth fictif.

- École historique : `principal`. Toutes les lignes existantes sont rattachées à cette école.
- École de démonstration : `institut-horizon-conakry`.
- Un utilisateur scolaire ne peut avoir qu'une seule appartenance active, grâce à `UNIQUE (user_id)`.
- Les rôles `dev` existants restent des administrateurs de plateforme ; ils ne sont pas rattachés à une école.
- Les comptes `admin` existants sont rattachés à l'école historique.
- Les données de démonstration sont accessibles aux comptes DEV seulement. Elles ne sont pas attribuées à un compte de connexion partagé.

## Données fictives semées

L'Institut Horizon de Conakry reçoit :

- 8 classes ;
- 120 élèves avec matricules QR synthétiques ;
- 12 enseignants avec adresses en domaine réservé `.invalid` ;
- 8 cours ;
- 120 lignes de présence fictives ;
- 8 frais de scolarité ;
- 70 règlements fictifs ;
- 5 dépenses ;
- 8 activités d'enseignants et 8 paies de démonstration.

Aucune photo, adresse e-mail réelle, donnée réelle d'élève ou identité de connexion n'est créée.

## Sécurité et compatibilité

Les tables métier reçoivent un `school_id`. Les politiques RLS existantes sont remplacées par une portée école pour les comptes ADMIN ; le rôle DEV conserve la visibilité de plateforme pour l'assistance. Des clés étrangères composites empêchent de relier un élève, une classe, un cours, un enseignant ou un paiement d'une autre école.

La valeur par défaut de `school_id` reste l'école historique pour préserver le fonctionnement des routes existantes. **Ce défaut est transitoire** : avant d'activer les comptes des nouvelles écoles, les API de création et les traitements mobiles/scanner devront résoudre l'école de la session et écrire explicitement son identifiant. Ne pas créer de compte scolaire pour une deuxième école avant cette étape.

## Ce que cette PR ne fait pas encore

Cette PR est une fondation de base de données, pas la livraison complète des dashboards par rôle.

- Les rôles métier `director`, `accountant`, `registrar` et `teacher` sont préparés dans `school_memberships`, mais l'authentification et les autorisations API correspondantes ne sont pas encore activées.
- Les pages comptabilité et scolarité ne sont pas réactivées.
- L'interface de sélection d'école du super-administrateur n'est pas encore branchée. Le dashboard existant ne doit donc pas être considéré comme un tableau de bord multi-écoles.
- Les règles Supabase Storage par chemin d'école doivent être ajoutées avant d'activer l'upload de documents par plusieurs écoles.
- Les endpoints web, scanner PWA et mobile doivent être audités pour ajouter le contexte école explicite avant l'ouverture commerciale.

## Ordre de mise en service

1. Relire les migrations et exécuter les contrôles statiques/SQL disponibles dans la CI. Comparer leur portée au schéma et à l'historique du seul projet Supabase Production au moyen d'inspections en lecture seule. Ne créer ni projet, ni base, ni branche distante de test.
2. Exécuter les assertions de `supabase/tests/multi_school_foundation.sql` uniquement après confirmation que les migrations prérequises sont déjà présentes dans Production. Ce script est en lecture seule : il ne crée ni école, ni compte Auth, ni ligne de test et ne modifie aucune donnée.
3. Vérifier les autorisations et l'isolation inter-écoles avec des fixtures synthétiques et des mocks dans les tests applicatifs, puis inspecter les politiques réellement installées par des requêtes SQL en lecture seule. Ne pas écrire ou tenter de modifier des données réelles pour simuler des rôles.
4. Vérifier les grants et l'exposition Data API de `schools` et `school_memberships` dans le projet Production par inspection des paramètres et métadonnées, sans modification distante.
5. Ajouter le contexte école à toutes les routes web, scanner et mobile.
6. Construire le sélecteur d'école DEV et les dashboards dédiés à chaque rôle.
7. Ajouter les politiques Storage multi-écoles.
8. Planifier toute application de migration sur Production seulement après revue humaine, autorisation explicite, sauvegarde vérifiée et plan d'exécution/retour.


## Rollback

Ne pas supprimer les nouvelles colonnes ou les écoles après que des comptes clients aient commencé à écrire des données. Avant toute mise en service, une restauration complète depuis sauvegarde est la voie de retour la plus sûre. Après mise en service, prévoir une migration de retour spécifique et une stratégie de conservation des données.

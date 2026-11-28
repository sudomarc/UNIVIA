# Dashboards par rôle et isolation multi-écoles

## Routes
- `/platform/schools` : annuaire des établissements, réservé aux comptes DEV.
- `/<slug>/dashboard` : espace de l'établissement ; le rôle provient de `school_memberships`, jamais du navigateur.
- `/api/platform/schools` : annuaire API DEV.
- `/api/schools/<slug>/overview` : résumé limité à l'établissement résolu côté serveur.

## Rôles
- **DEV / Super Admin** : voit tous les établissements et peut ouvrir leur contexte pour assistance.
- **director** : pilotage de l'établissement, données académiques et financières.
- **admin** : administration opérationnelle de l'établissement.
- **accountant** : recettes, frais, paiements, dépenses et paie ; pas d'accès aux dossiers scolaires nominatifs par défaut.
- **registrar** : classes, élèves, cours, frais et paiements nécessaires à la scolarité.
- **teacher** : cours affectés, élèves des classes correspondantes, présences et ses activités/paies.

Le rôle est lu dans la table privée `school_memberships`. Le rôle global `app_user_roles=dev` donne les capacités plateforme. Les métadonnées modifiables par l'utilisateur ne sont pas une source d'autorisation.

## URLs et contexte
Le slug est résolu vers `schools.id` côté serveur. Toutes les requêtes du dashboard filtrent explicitement par `school_id`; RLS demeure la seconde barrière. Les API tenant doivent appeler `resolveSchoolAccess` et vérifier `roleCanAccess` avant toute lecture/écriture.

## Storage
Les nouveaux documents doivent être téléversés dans le bucket privé `school-documents` sous le chemin `<school_uuid>/<resource>/<filename>`. Les policies vérifient l'identifiant d'école du membership et le rôle. Le bucket historique `students` reste public pour compatibilité des URLs de photos existantes ; il n'est donc pas adapté à de nouveaux documents privés multi-écoles. La migration des anciennes photos vers un bucket privé et des URLs signées est une étape distincte avant de pouvoir considérer l'ensemble du Storage comme privé.

## Limites explicites
- Le dashboard enseignant affiche son emploi du temps seulement si `school_memberships.teacher_id` est renseigné.
- La création/invitation des comptes et l'association d'un utilisateur à une fiche enseignant ne sont pas encore fournies par l'interface.
- Les routes historiques `/api/comptabilite`, `/api/scolarite` et les endpoints mobiles/scanner ne sont pas remplacés par les nouvelles API tenant ; ne pas les exposer à de nouveaux rôles avant leur migration vers `resolveSchoolAccess`.
- Le Super Admin peut consulter l'école via le slug, mais les actions de gestion commerciale (abonnement, suspension, facturation) ne sont pas implémentées.
- La migration ne doit pas être appliquée à Production avant tests sur staging, revue SQL/RLS/Storage et validation des workflows Auth.

## Mise en service
1. Tester toutes les migrations dans une base de staging restaurée.
2. Créer des comptes distincts par rôle et deux écoles, puis vérifier les refus inter-écoles et inter-rôles.
3. Tester les chemins Storage valides et invalides, y compris upsert (INSERT + SELECT + UPDATE).
4. Migrer les endpoints web, scanner et mobile vers le contexte tenant.
5. Migrer les anciennes photos publiques si la confidentialité est requise.
6. Appliquer les migrations en production seulement après approbation explicite.

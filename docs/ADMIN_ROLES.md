# Rôles plateforme et scolaires UNIVIA

## Modèle d'autorisation

UNIVIA sépare strictement l'identité plateforme et l'appartenance à un établissement.

- **DEV / Super Admin plateforme** : rôle dans `app_user_roles` (`role = 'dev'`, actif). Il administre les métadonnées plateforme via les routes dédiées. Il n'est ni membre scolaire ni autorisé par défaut à lire ou modifier les dossiers, paiements, présences, fichiers ou autres données métier des établissements.
- **Rôles scolaires** : `director`, `admin`, `accountant`, `registrar`, `teacher` et `admissions`, portés par un enregistrement `school_memberships` actif et unique. Le tenant est dérivé de ce membership, jamais d'un slug fourni par le client.
- **Agent de pointage (cible produit)** : rôle d'établissement distinct et minimal confirmé dans le cadrage fonctionnel, mais non implémenté dans le `SchoolRole` courant ni autorisé par les routes scanner tenant. L'issue #398 exige une affectation explicite aux cours/séances, un parcours API restreint et une RLS qui n'ouvre pas l'accès général aux dossiers étudiants. Ne pas l'assimiler à `teacher`, `registrar` ou `admin`.
- **Admissions / Scolarité** : `admissions` traite les candidatures et leurs pièces dans son établissement, sans accès académique ou financier général. `registrar` conserve les opérations académiques, sans accès aux candidatures. Les transitions d'instruction sont distinctes de la décision finale, réservée au `director` dans le code actuel ; cette délégation reste à valider avec chaque institution.
- **API historiques** : `requireAdmin` admet les memberships actifs `director` et `admin` uniquement. Le mécanisme de compatibilité ancien n'est conservé que lorsque la table `school_memberships` est réellement absente ; une table présente sans membership entraîne un refus.
- **Comptes suspendus ou sans membership** : aucun accès scolaire. Un compte plateforme DEV ne devient jamais implicitement un membre d'un établissement.
- **Abonnement et permissions** : l'abonnement active un module ; il ne donne pas de permission individuelle. L'application serveur complète du statut d'abonnement et des entitlements à chaque route, RPC, job et client est suivie dans #307 et reste incomplète. La présence d'un helper ou d'un catalogue de plans ne vaut pas enforcement.

Les routes plateforme sensibles utilisent `requirePlatformDev`. Les routes scolaires utilisent `resolveSchoolAccess`, un rôle de `SchoolRole`, une permission adaptée à l'action et la policy RLS. Aucun rôle n'est dérivé de `user_metadata`.

Le support inter-établissements n'est pas activé. Toute future exception nécessitera un motif, un tenant et des ressources explicitement limités, une durée courte, une approbation et une trace d'audit. Le rôle DEV seul ne confère pas cette autorisation.

## Privilèges SQL des tables et RLS

Les privilèges PostgreSQL et les policies RLS sont deux contrôles distincts :

- `anon` ne reçoit aucun privilège de table dans `public`.
- `authenticated` reçoit uniquement les opérations DML accordées explicitement par table ; RLS limite ensuite les lignes.
- `TRUNCATE`, `REFERENCES`, `TRIGGER` et `MAINTAIN` ne sont pas des permissions de rôle applicatif.
- Les privilèges par défaut de `postgres` dans `public` n'accordent aucun accès implicite aux rôles clients sur les futures tables. Toute nouvelle table doit activer RLS puis déclarer les privilèges DML requis.
- La migration `20261130011800_block_platform_dev_tenant_rls_bypass.sql` neutralise le bypass général `private.is_platform_admin()`. La migration `20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql` va plus loin : elle retire la branche bypass de toutes les policies `public`/`storage`, supprime la policy `platform admins manage applications` dont tout le prédicat était le bypass, révoque l'`EXECUTE` de la fonction (fermeture en échec plutôt qu'accès silencieux), passe `v_school_settings_resolved` en `security_invoker` et ferme le `WITH CHECK (true)` de `student_credit_usages`. Les handlers plateforme qui accèdent aux métadonnées utilisent `service_role` côté serveur après le garde DEV ; cette clé ne doit jamais exposer implicitement les dossiers scolaires.
- Les assertions SQL en lecture seule sont `supabase/tests/platform_role_tenant_isolation.sql` et `supabase/tests/public_table_privileges.sql`. L'issue #309 ajoute, en plus, un job CI PostgreSQL 17 qui rejoue la chaîne de migration complète et le schéma « forme Production » (8 migrations appliquées) puis exécute des assertions comportementales réelles : `supabase/tests/fixtures/tenant_isolation_assertions.sql` et `supabase/tests/fixtures/tenant_isolation_production_parity_assertions.sql`. Leur présence dans le dépôt ne prouve pas qu'elles ont été exécutées sur Production.
- Les privilèges `service_role` ne sont pas modifiés par la règle ACL ; sa clé reste serveur uniquement.

Les assertions SQL en lecture seule sont `supabase/tests/public_table_privileges.sql` et `supabase/tests/platform_role_tenant_isolation.sql`. Leur présence dans le dépôt ne prouve pas qu'elles ont été exécutées sur Production.

## Configuration serveur obligatoire

Définir côté serveur uniquement :

- `SUPABASE_SERVICE_ROLE_KEY`
- `AUTH_ACCOUNT_REDIRECT_URL`, URL HTTPS se terminant par `/auth/complete`.

Ne jamais préfixer une clé privilégiée par `NEXT_PUBLIC_` ou `EXPO_PUBLIC_`, ni la placer dans un client mobile, un fichier commité ou un log. L'URL doit également être autorisée dans Supabase Auth Redirect URLs et compatible avec les modèles d'e-mail.

## Initialiser le premier compte DEV

Confirmer l'adresse exacte auprès du propriétaire avant le bootstrap. Ne pas corriger une adresse supposée ni inventer un alias.

```bash
BOOTSTRAP_DEV_EMAIL='adresse-verifiee@domaine-reel' \
CONFIRM_BOOTSTRAP_DEV_EMAIL='adresse-verifiee@domaine-reel' \
BOOTSTRAP_DEV_NAME='Développeur UNIVIA' \
node scripts/bootstrap-dev-user.mjs
```

Le script utilise `AUTH_ACCOUNT_REDIRECT_URL`, n'écrit aucun mot de passe temporaire et doit être exécuté après application de la migration requise. L'invitation dépend de la configuration SMTP Supabase.

## Jeux de démonstration et accès DEV

Les enregistrements synthétiques `is_demo = true` ne constituent pas une autorisation de support. Le rôle DEV ne contourne plus RLS pour les lire directement. L'ancienne interface de scan et de consultation DEV n'est pas un accès plateforme autorisé par la nouvelle séparation ; elle reste indisponible tant qu'un mode de démonstration isolé et explicitement autorisé n'a pas été conçu et testé.

Aucune donnée fictive, compte de test ou ligne de vérification ne doit être créée dans Production. La CI utilise des fixtures synthétiques ou des mocks.

## Espace plateforme

Les écrans plateforme donnent accès aux métadonnées des établissements, aux comptes plateforme et aux journaux explicitement autorisés. Le journal plateforme ne lit que les événements sans `school_id` et ne renvoie que l'identité d'acteur, le rôle, l'action, l'entité et l'horodatage. Les instantanés `old_data`/`new_data`, motifs et métadonnées réseau ne sont pas exposés par cette vue. Les événements d'établissement ne sont pas consultables via cette route tant qu'un accès support explicitement autorisé et borné n'est pas livré. Ils ne doivent pas proposer de lien direct vers `/<slug>/dashboard`. Le travail métier est effectué depuis un compte actif rattaché à l'établissement.

Les endpoints `/api/admin/users`, `/api/admin/users/[id]`, `/api/admin/users/[id]/reset`, `/api/admin/audit` et `/api/admin/system` utilisent le garde `requirePlatformDev`. Les routes `/api/platform/*` restent réservées à l'identité plateforme.

## Limites métier qui restent à valider

- Les capacités actuelles (`school_read`, `academic_write`, `finance_read`, `finance_write`, `teacher_workspace`, `admissions_read`, `admissions_write`) sont des regroupements et non des autorisations CRUD universelles.
- Les différences précises entre `director` et `admin` doivent être décidées par action.
- Les droits financiers doivent distinguer consultation, saisie, approbation, annulation, remboursement, rapprochement et export.
- Le périmètre financier minimal visible par Scolarité n'est pas encore spécifié.
- L'incohérence entre l'ancienne route `POST /api/scolarite/reglement` et la route tenant `POST /api/schools/{slug}/accounting/payments` reste à arbitrer ; la présente correction ne l'élargit pas.
- Le scanner PWA et l'application mobile utilisent les routes tenant `/api/schools/{slug}/scan/*` ; les rôles autorisés ne comprennent pas encore l'Agent de pointage (#398). L'ancien endpoint `/api/scan` reste historique et protégé par `requireAdmin`.
- Les RPC `SECURITY DEFINER` directement exécutables, les exports, les jobs et les clients mobiles doivent être inclus dans l'audit d'entitlements #307 ; les guards HTTP seuls ne suffisent pas.
- Le périmètre des exports, du mobile, du scanner et des entitlements doit faire l'objet de contrôles complémentaires.

## Suppression et données sensibles

L'archivage conserve les historiques. Une suppression physique peut déclencher des cascades sur présences et règlements ; elle doit être explicitement confirmée et précédée d'un avertissement adapté. Aucun nettoyage massif n'est exécuté automatiquement.

## Mise en service

1. Revoir les diffs de code et de migration, puis exécuter CI avec fixtures et mocks.
2. Vérifier l'installation préalable des migrations avant d'exécuter les assertions SQL en lecture seule.
3. Examiner refus inter-tenant, memberships absents/suspendus, rôles, exports, mobile, RLS et Storage.
4. N'appliquer aucune migration sur Production sans revue humaine, autorisation explicite, sauvegarde vérifiée, plan d'exécution et rollback.
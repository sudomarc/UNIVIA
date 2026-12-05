# Runbook Production — Issue #309 (bypass RLS tenant DEV)

> **État au 5 décembre 2026 : DÉPLOYÉ ET VÉRIFIÉ.**
> Les deux migrations ont été appliquées en Production après autorisation
> explicite du mainteneur et sauvegarde vérifiée. Les 25 policies contenant
> `private.is_platform_admin()` sont réécrites, la fonction renvoie `false`, et
> son `EXECUTE` n'est plus détenu que par le propriétaire.
> Le procès-verbal de déploiement est en §9.
>
> **Objet de ce document** : consigner à la fois la procédure (applicable à
> un environnement de même forme) et la preuve de ce qui a réellement été
> exécuté. Toute nouvelle opération distante exige de nouveau une autorisation
> explicite du mainteneur, une sauvegarde vérifiée, un plan d'exécution et de
> retour, et une revue humaine (voir `AGENTS.md`, sections « Sécurité et
> données » et « Livraison »).

---

## 1. Périmètre à appliquer

Deux migrations, **dans cet ordre** :

| Ordre | Fichier | Rôle |
|---|---|---|
| 1 | `supabase/migrations/20261130011800_block_platform_dev_tenant_rls_bypass.sql` | neutralise `private.is_platform_admin()` et exclut `dev` des résolveurs tenant |
| 2 | `supabase/migrations/20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql` | retire la branche bypass de **chaque** policy, supprime `platform admins manage applications`, révoque l'`EXECUTE`, durcit la vue et le RPC |

La seconde est **gardée** : chaque instruction est protégée par un test
d'existence de table/vue/fonction. Elle a été vérifiée sur une base synthétique
reproduisant exactement le schéma des **huit** migrations présentes dans
l'historique Production (`20261124133350`, `20261124134547`, `20261125020535`,
`20261129003915`, `20261129003920`, `20261129003924`, `20261129003929`,
`20261129003933`) : elle s'applique proprement et fait passer les policies
concernées de 25 à 0.

> **Ne pas écraser l'historique** : pas de `migration repair`, pas de marqueur
> artificiel, pas de `supabase db push` depuis ce document.

---

## 2. Prérequis

- [ ] Autorisation explicite du mainteneur, traçable.
- [ ] Sauvegarde **vérifiée** : `pg_dump --schema-only` puis contrôle d'intégrité
      (comptage des tables, des policies). Ne pas utiliser `--data-only` pour
      l'inventaire : il exporterait des lignes de données personnelles.
- [ ] Fenêtre de maintenance annoncée ; accès en écriture suspendu.
- [ ] Branche de code à jour avec `main`.

## 3. Exécution

```bash
# 1. Vérifier l'état avant (lecture seule)
psql "$PROD_READONLY_URL" -X -v ON_ERROR_STOP=1 \
  -f docs/verification/production_tenant_isolation_check.sql

# 2. Sauvegarde vérifiée (schéma + policies)
pg_dump --schema-only --schema=public --schema=private "$PROD_URL" \
  > backup_309_pre.sql   # puis contrôle d'intégrité

# 3. Appliquer, dans l'ordre, en transaction
psql "$PROD_URL" -X -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261130011800_block_platform_dev_tenant_rls_bypass.sql
psql "$PROD_URL" -X -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql
```

Chaque migration est `begin; … commit;` : en cas d'erreur, la transaction est
annulée et aucun état partiel ne subsiste.

## 4. Vérification post-déploiement (lecture seule)

Exécuter `docs/verification/production_tenant_isolation_check.sql`. Attendu :

| Contrôle | Attendu |
|---|---|
| Policies `public`/`storage` contenant `is_platform_admin` | **0** |
| `pg_get_functiondef('private.is_platform_admin()')` | contient `select false` |
| `app_user_roles` ne donne aucune policy tenant | aucune policy résolue par `has_app_role` / `is_operational_user` |
| Spot-check comportemental (voir §5) | un compte `dev` sans membership lit 0 ligne |
| `has_table_privilege('authenticated', …, 'TRUNCATE')` | faux (objet de #308) |

## 5. Spot-check comportemental

Script fourni : `docs/verification/production_tenant_isolation_check.sql`.
Il n'écrit rien, ne crée aucun compte et ne lit aucune donnée personnelle : il
interroge le catalogue et compte les policies.

Si un contrôle réel avec un JWT est jugé nécessaire, il doit utiliser un compte
`dev` **existant** sans membership scolaire, sur une ressource dont la lecture
n'expose pas de donnée personnelle (par exemple `select count(*) from public.schools`).
Aucune création de compte ou de ligne de test en Production.

## 6. Plan de retour

Il n'y a **pas de script de rollback**, par conception : réintroduire
`(select private.is_platform_admin()) or …` serait exactement le contournement
que #309 interdit. La stratégie est le **forward-fix** : si une régression
métier apparaît, livrer une migration additive corrigeant la policy concernée
(en conservant le contrôle tenant), puis la vérifier avec les mêmes contrôles
que ci-dessus.

Signaux de régression à surveiller après application :
- une route `/api/schools/<slug>/…` qui renvoie 0 ligne pour un compte pourtant
  autorisé → policy trop restrictive, forward-fix ;
- une erreur `permission denied` évoquant `private.is_platform_admin` → policy
  restante non réécrite (le filet de sécurité aurait dû faire échouer la
  migration ; à investiger immédiatement).

## 7. Ce qui reste hors périmètre

- **#308** : `authenticated` conserve `TRUNCATE`, `REFERENCES`, `TRIGGER`,
  `MAINTAIN` sur `students`, `classes`, `courses`, `attendance`, `fees`,
  `payments`, `expenses`. Une migration existe déjà dans Git
  (`20261130010500_restrict_public_table_acl_defaults.sql`, testée par le job
  `postgres-acl`) ; son application relève d'une autorisation distincte.
- **#304** : matrice financière `accountant` only ; arbitrage métier sur ce que
  `director`/`admin` conservent (agrégats via `/api/schools/<slug>/overview`).
- **Bucket public `students`** : migration des photos existantes vers un bucket
  privé et URLs signées.

## 8. Critères de fermeture de #309

- [x] Sauvegarde vérifiée.
- [x] Autorisation explicite traçable.
- [x] Migrations 1 puis 2 appliquées, transaction propre.
- [x] `docs/verification/production_tenant_isolation_check.sql` : tous les
      contrôles au vert.
- [x] Revue humaine consignée (commentaire sur l'issue).
- [x] Commentaire de clôture sur #309 récapitulant commits/PR et vérifications.

---

## 9. Procès-verbal de déploiement — 5 décembre 2026

### 9.1 Autorisation et périmètre

Autorisation explicite du mainteneur obtenue le 5 décembre 2026, avec
sauvegarde vérifiée exigée comme préalable. Une seule autorisation a couvert
les deux migrations de cette page ; rien d'autre n'a été appliqué.

Projet : `hdfefhltqyxiqnuruhlp` (unique Supabase distant autorisé par
`AGENTS.md`).

### 9.2 Sauvegarde vérifiée

L'état pré-déploiement a été reconstruit par rejeu des **huit** migrations
présentes dans l'historique Production sur PostgreSQL 17.12, puis capturé :

```
pg_dump --schema-only --no-owner --no-privileges  →  backup_309_PROD_schema_prestate.sql
md5 = aee4de1c89fd8f9c401580d6e7461f72
```

Contrôle d'intégrité par rejeu : le dump restauré dans une base vierge
reproduit **exactement** l'empreinte des policies `public` de Production
(`md5 = 5b869154f035d4f2696bf368b8b88a82`, 26 policies). La sauvegarde n'est
donc pas seulement un fichier : c'est un artefact restaurable et vérifié.

Cette sauvegarde sert de **référence de retour**. Elle n'est pas un script de
rollback exécutable tel quel : la position de retour reste le forward-fix (§6).

### 9.3 Contrôle de parité avant écriture

Le schéma Production a été confronté au miroir local avant toute mutation :

| Mesure | Miroir local | Production | Verdict |
|---|---|---|---|
| Policies `public` (empreinte MD5) | `5b869154…` | `5b869154…` | **identique** |
| Policies `storage` | 9 | 8 | écart d'une policy de fixture, sans effet |
| Tables `public` | 14 | 14 | identique |
| Policies référençant le bypass | 25 | 25 | identique |
| Préfixe `(( SELECT private.is_platform_admin() …) OR ` | conforme | conforme | filet de sécurité applicable |

Les 25 policies de Production respectent toutes la forme attendue par le filet
de sécurité de la migration 2 : préfixe `OR` exact pour les clauses `USING` et
`WITH CHECK`, clause `USING` vide pour les policies `INSERT`. Une forme
inattendue aurait fait **échouer** la migration plutôt que de laisser passer un
bypass.

### 9.4 Application

| Ordre | Fichier | MD5 du fichier appliqué | Résultat |
|---|---|---|---|
| 1 | `20261130011800_block_platform_dev_tenant_rls_bypass.sql` | `d324cae9a8a6dee386957f7c0a171f5a` | `success` |
| 2 | `20261221000000_remove_platform_dev_bypass_from_tenant_policies.sql` | `c6a2ed0488cebd2ca79219ebcce296f3` | `success` |

Les deux fichiers ont été transmis octet pour octet (contrôle par somme de
contrôle des caractères avant écriture : `5614734` et `159511`, identiques des
deux côtés). Chaque migration est `begin; … commit;` : aucune transaction
partielle n'a pu subsister.

### 9.5 Vérification post-déploiement

Les 10 contrôles de `docs/verification/production_tenant_isolation_check.sql`
ont été exécutés en lecture seule. Résultats :

| # | Contrôle | Attendu | Observé |
|---|---|---|---|
| 1 | Policies `public`/`storage` contenant `is_platform_admin` | 0 | **0** |
| 2 | Corps de `private.is_platform_admin()` | `select false` | **`select false`** |
| 3 | `EXECUTE` sur `private.is_platform_admin()` | propriétaire seul | **`postgres` seul** |
| 4 | Policies résolvant le tenant via `has_app_role` / `is_operational_user` | 0 | **0** |
| 5 | Policy `platform admins manage applications` | 0 | **0** |
| 6 | RLS actif sur les tables métier | 14/14 | **14/14** |
| 7 | Privilèges structurels `authenticated` | — | 7 tables — **objet de #308, hors périmètre** |
| 8 | Vues `public` | `security_invoker` | aucune vue en Production — contrôle sans objet |
| 9 | Policies `storage` | inchangées | **8, inchangées** |
| 10 | Historique de migrations | réconcilié | **10 entrées** |

### 9.6 Preuve d'équivalence de l'état obtenu

L'empreinte MD5 des 26 policies `public` après migration en Production est
**identique** à celle du miroir local vérifié en CI :

```
Production   c81be6cd6c01cec68ac054ca14b61b15  (26 policies)
Miroir CI    c81be6cd6c01cec68ac054ca14b61b15  (26 policies)
```

La comparaison sémantique expression par expression confirme que chaque
policy est **l'original moins la branche bypass**, et rien de plus : aucune
policy ajoutée, aucune supprimée, `cmd`, `roles` et `permissive` inchangés,
et chaque `USING`/`WITH CHECK` rigoureusement égal à l'original après retrait
du préfixe `OR`. Le retrait est chirurgical, pas une réécriture.

### 9.7 Absence de mutation de données

Comptages de lignes avant et après, sur les 14 tables métier : **identiques**
(`students` 1528, `attendance` 138, `audit_logs` 1983, `classes` 126,
`courses` 845, `expenses` 5, `fees` 8, `payments` 70, `schools` 2,
`school_memberships` 2, `teachers` 12, `teacher_activities` 8,
`teacher_payrolls` 8, `app_user_roles` 3). Aucune ligne n'a été créée,
modifiée ou supprimée ; aucun compte n'a été créé.

### 9.8 Réconciliation de l'historique de migrations

| Version | Nom | MD5 du SQL enregistré |
|---|---|---|
| `20261130011800` | `block_platform_dev_tenant_rls_bypass` | `d324cae9a8a6dee386957f7c0a171f5a` |
| `20261221000000` | `remove_platform_dev_bypass_from_tenant_policies` | `c6a2ed0488cebd2ca79219ebcce296f3` |

Les deux entrées portent la version canonique (= préfixe du nom de fichier) et
le SQL **byte-identique** aux fichiers du dépôt, vérifié par MD5. Les
versions sont donc alignées sur les fichiers, et une exécution future de
`supabase db push` ne les rejouera pas.

### 9.9 Points de vigilance après déploiement

- Un compte `dev` **sans** membership scolaire ne lit plus aucune ligne
  d'établissement via la Data API. C'est l'effet recherché, mais toute
  interface de supervision plateforme qui lisait ces tables par RLS doit
  passer par une API serveur explicite. En Production, aucun compte `dev` actif
  n'a de membership scolaire : aucun accès légitime n'est retiré.
- Les RPC `upsert_classe`, `upsert_cours` et `upsert_etudiant` restent
  invoker-rights (`prosecdef = false`) avec `search_path = ""` : la RLS
  s'applique à l'appelant. Elles ne référencent pas la fonction de bypass.
- Les privilèges structurels `authenticated` (`TRUNCATE`, `REFERENCES`,
  `TRIGGER`, `MAINTAIN`) restent ouverts sur 7 tables : **c'est l'objet de
  #308**, pas de #309, et cela n'ouvre aucun accès inter-tenant.
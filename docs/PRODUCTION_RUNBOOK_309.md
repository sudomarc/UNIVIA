# Runbook Production — Issue #309 (bypass RLS tenant DEV)

> **Objet** : préparer le déploiement. **Ce document n'autorise aucune exécution.**
> Toute opération réelle exige une autorisation explicite du mainteneur, une
> sauvegarde vérifiée, un plan d'exécution et de retour, et une revue humaine
> (voir `AGENTS.md`, sections « Sécurité et données » et « Livraison »).
>
> **État au 5 décembre 2026** : rien n'est appliqué. Les 25 policies contenant
> `private.is_platform_admin()` et la fonction qui renvoie `true` pour un compte
> `dev` actif sont toujours actives en Production.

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

- [ ] Sauvegarde vérifiée.
- [ ] Autorisation explicite traçable.
- [ ] Migrations 1 puis 2 appliquées, transaction propre.
- [ ] `docs/verification/production_tenant_isolation_check.sql` : tous les
      contrôles au vert.
- [ ] Revue humaine consignée (commentaire sur l'issue).
- [ ] Commentaire de clôture sur #309 récapitulant commits/PR et vérifications.
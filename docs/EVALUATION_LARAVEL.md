# Évaluation d'une éventuelle migration backend vers Laravel (#415)

> **Statut : notes d'évaluation documentaires uniquement.** Direction
> confirmée par Patrick le 2026-12-16 : aucune migration Laravel
> pendant le pilote ; UNIVIA reste un monolithe modulaire
> Next.js/TypeScript/Supabase/PostgreSQL/Expo, sans microservices.
> Aucun prototype, aucune coexistence de backends, aucune migration
> module par module avant : (1) les critères de sortie du pilote
> (#419) atteints, (2) un audit démontrant un problème que
> l'architecture actuelle ne peut pas résoudre, et (3) une décision
> technique explicite de Patrick. **La décision finale appartient à
> Patrick.** Ce document ne tranche pas.

Date de l'inventaire : 2026-12-18 (boucle post-pilote, `main`).

## 1. Architecture actuelle auditée (faits du dépôt)

| Élément | État vérifié |
| --- | --- |
| Frontend web | Next.js 16 / React 18 / TypeScript, scanner PWA |
| Mobile | React Native / Expo ~51 (scanner, file hors ligne chiffrée) |
| Backend | Routes API Next.js : **163 routes** `src/app/api/**/route.ts` |
| Logique métier | **93 modules** `src/lib/*.ts`, fonctions pures testées |
| Base de données | PostgreSQL via Supabase, **95 migrations** SQL incrémentales |
| Isolation tenant | RLS activée sur les tables (150 activations dans les migrations), accès serveur `service_role` confiné au backend, jamais exposé au navigateur/mobile |
| Auth | Supabase Auth ; rôles scolaires et capacités centralisés (`school-permissions`), Super Admin plateforme distinct |
| Tests | **109 fichiers** de tests, suite locale 708/708 au 2026-12-18, typecheck + lint verts |
| Taille | ~52 700 lignes sous `src/` |
| Déploiement | Vercel (web) + Supabase (données/Auth/Storage), aucun auto-déploiement activé |

Points forts actuels, démontrés par le code et les tests :

- **Isolation multi-établissements** : tenant scoping systématique dans
  les routes, RLS en défense en profondeur, tests d'isolation et
  fixtures deux tenants.
- **Règles métier pures et testées** : validation comptable, crédit
  étudiant, délibérations, quotas, etc. sont des fonctions TypeScript
  couvertes par la suite, indépendantes du framework web.
- **Transactions et contraintes en base** : unicités partielles,
  compteurs bornés, historiques append-only et FK composites portent
  déjà les invariants critiques dans PostgreSQL.
- **Un seul langage** (TypeScript) du web au mobile : recrutement,
  relecture et partage de types simplifiés pour une petite équipe.
- **Coût d'exploitation faible** : pas de serveur PHP à opérer, files
  et cron limités aux besoins réels (outbox de notifications en base).

Limites actuelles honnêtes :

- Pas de file de jobs applicative mature (retries de notifications,
  imports lourds, génération PDF en masse reposent sur des mécanismes
  maison ou synchrones).
- Les routes API mélangent parfois transport HTTP et orchestration ;
  la discipline « lib pure + route mince » doit être maintenue à la
  main.
- Supabase couple Auth/Storage/RLS à un fournisseur ; une sortie
  exigerait un travail d'abstraction, quel que soit le backend.
- PHP/Laravel est plus répandu dans certains bassins de développeurs
  en Afrique francophone ; si l'équipe grandit côté PHP, l'équilibre
  peut changer. C'est un argument d'équipe, pas de technologie.

## 2. Ce que Laravel apporterait réellement

- **Eloquent + Policies/Gates** : structuration ORM et autorisations
  idiomatiques, mais équivalents fonctionnels déjà présents ici
  (capacités centralisées, RLS, contraintes SQL). Gain surtout
  ergonomique pour une équipe PHP.
- **Jobs/Queues/Events/Notifications** : vrai gain si les traitements
  asynchrones deviennent centraux (envois massifs, imports, rapports).
  Alternative sans migration : worker Node dédié consommant l'outbox
  existante.
- **Migrations/seeders Laravel** : comparables aux migrations SQL
  actuelles ; les réécrire serait un coût, pas un gain.
- **Hébergement autonome Linux/Docker** : indépendance vis-à-vis de
  Vercel/Supabase, au prix de l'exploitation (mises à jour, sauvegardes,
  supervision) à assumer par l'équipe.

Ce que Laravel ne résout pas par lui-même : l'isolation tenant (à
reconcevoir : global scopes + RLS ou schémas), la compatibilité RLS
Supabase Auth (les JWT et `auth.uid()` sont spécifiques), le scanner
hors ligne mobile, ni la qualité des règles métier.

## 3. Risques et coûts d'une migration

- **Réécriture de 163 routes et 93 modules** : même progressive, chaque
  module migré exige parité fonctionnelle, tests de non-régression et
  plan de retour. Estimation grossière : plusieurs mois d'effort
  concentré, pendant lesquels les fonctionnalités concurrentes
  attendent.
- **Double backend temporaire** : deux authentifications à faire
  coexister, deux surfaces d'attaque, contrats API à versionner,
  observabilité doublée.
- **Sécurité** : réimplémenter l'isolation tenant et les permissions
  est le point le plus risqué ; une régression y est critique
  (données d'élèves, finances).
- **Équipe** : compétences PHP/Laravel à acquérir ou recruter ;
  l'équipe actuelle est productive en TypeScript.
- **Coûts directs** : hébergement et exploitation d'un serveur
  applicatif, contre l'offre managée actuelle.

## 4. Conditions préalables (garde-fous de l'issue)

Aucun prototype ni migration avant, cumulativement :

1. Critères de sortie du pilote (#419) atteints, parcours démo réel
   prouvé (#420) et P0 pilote traités (#421).
2. Audit démontrant un problème concret que l'architecture actuelle
   ne peut pas résoudre (pas une préférence de framework).
3. Décision technique explicite de Patrick.

Si ces conditions sont un jour réunies, la démarche sûre serait :
inventaire contractuel des routes, prototype sur un module non
critique et non financier, coexistence derrière le même contrat API,
migration module par module avec tests de parité, PostgreSQL conservé
comme source centrale, retour arrière par module.

## 5. Recommandation d'évaluation (à valider par Patrick)

À ce jour, aucun problème démontré ne justifie la migration : les
invariants critiques tiennent en base, les règles métier sont testées
et l'équipe avance vite en TypeScript. Les gains plausibles de
Laravel (jobs, ergonomie PHP, hébergement autonome) peuvent être
obtenus sans réécriture si le besoin apparaît (worker Node, extraction
de services ciblés). **Décision finale : Patrick.** Cette évaluation
devra être relue après le pilote, avec des données d'usage réelles.

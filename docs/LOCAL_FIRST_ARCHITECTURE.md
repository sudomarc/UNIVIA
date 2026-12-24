# Architecture local-first Windows (décision #595 / #208)

Statut : décision actée le 2026-12-23 par Patrick. Ce document fixe
l'architecture cible. **État au 2026-12-24 (Bloc D)** : parcours `/setup`
durci, licence Ed25519 + révocation signée, serveur local complet
(`desktop/` : rôles métier, auth, sauvegarde, journal, sync quotidienne,
connecteur cloud lecture seule), Tauri bundlé local + sidecar préparé,
NSIS+MSI configurés, guide `docs/INSTALLATION-WINDOWS.md`.
**Limites assumées** : aucun installateur Windows signé, aucune
installation Windows réelle, aucun test multi-postes LAN réel n'est
prouvé à ce jour.

## 1. Décision

UNIVIA pour écoles fonctionne **local-first sur Windows** :

- **Application Windows** : Tauri 2 (WebView système, binaire léger).
- **Serveur local dans l'établissement** : processus Node accompagné
  d'une base **SQLite en mode WAL**, hébergée sur le poste-serveur de
  l'école. La base locale est la **source de vérité**.
- **Postes navigateur sur le LAN** : les autres postes de
  l'établissement (secrétariat, salle des profs, salle de pointage)
  accèdent au serveur local via un simple navigateur, sans
  installation. **Postes illimités** dans l'établissement.
- **Synchronisation quotidienne école → cloud** : push planifié du
  delta local vers le cloud Supabase via l'outbox idempotente (voir
  `desktop/local-store.ts` et `desktop/sync-worker.ts`).
- **Cloud en projection lecture seule** pour les étudiants et les
  parents (consultation web), et pour la sauvegarde. Le cloud ne
  réécrit jamais dans l'école (projection cloud, migration
  `20261231000200_cloud_projection.sql`).

## 2. Licence annuelle signée Ed25519

- Une **licence annuelle liée à une école** (pair `school_id` /
  `school_slug`), signée **Ed25519** par l'éditeur ; seul le
  vérificateur à clé publique embarque dans le produit (voir
  `src/lib/desktop-onboarding.ts`, jeton `UNIVIA1`).
- **Postes illimités** (`workstations: "unlimited"`), synchronisation
  cloud quotidienne et sauvegarde cloud **incluses**.
- **Grâce de 30 jours** après expiration : l'application reste
  utilisable en écriture pendant la grâce, puis passe en **lecture
  seule** (consultation et export toujours possibles).
- **Les données de l'école ne sont jamais bloquées, verrouillées ni
  supprimées**, quel que soit l'état de licence : lecture, export et
  synchronisation vers le cloud restent toujours permis ; seule
  l'écriture locale s'arrête après la grâce.
- La licence est **indépendante des permissions utilisateurs** :
  entitlements d'abonnement et permissions par rôle restent deux
  contrôles séparés, conformément aux invariants du produit.

## 3. Prix

Licence annuelle **2 000 000 GNF / an** par établissement, **à titre
provisoire** (décision du 2026-12-23, à réviser après le pilote) —
affichée publiquement sur `/tarifs` via `src/lib/public-pricing.ts`.
Les plans SaaS mensuels/annuels du catalogue restent non vendables
(`PLANS_CATALOG`, prix `null`) tant que la tarification n'est pas
validée commercialement.

## 4. Chaînes de données

```
Postes navigateur (LAN) ─┐
                         ├─▶ Serveur local Node + SQLite WAL  ──▶ Source de vérité école
Application Windows ─────┘              │
                                        │ outbox idempotente (push quotidien, op_id)
                                        ▼
                        Cloud Supabase — projection LECTURE SEULE
                        (consultation étudiant/parent + sauvegarde)
```

- Aucune écriture étudiant/parent depuis le web, conformément à la
  décision lecture seule du 2026-12-23 (#595) : la consultation web
  étudiant/parent s'appuie sur la projection cloud, jamais sur des
  mutations.
- La synchronisation est **résiliente hors ligne** : les opérations
  locales sont journalisées dans l'outbox et livrées à la reprise,
  avec backoff et dead letters conservées ; rien n'est perdu
  silencieusement.
- Les cartes QR imprimables et le scanner PWA restent fonctionnels
  sur le LAN : le pointage écrit dans la base locale.

## 5. Ce qui est livré ici / ce qui reste à produire

| Élément | État |
| --- | --- |
| Licence Ed25519 (vérification, grâce 30 j, lecture seule, jamais de blocage) | Livré + testé (`tests/desktop-onboarding.test.ts`) |
| Outbox locale SQLite WAL idempotente | Livré + testé (`tests/local-sync.test.ts`) |
| Projection cloud lecture seule | Livrée (migration + sync, PR #599) |
| Parcours `/setup` local/cloud + shell Tauri 2 | Livré (PR #604), non déployé |
| Décision d'architecture et garanties produit | Ce document |
| Installateur Windows signé + auto-update signé | **Non prouvé** (MSI jamais compilé, CI bloquée facturation) |
| Test multi-postes LAN réel / charge SQLite WAL | **Non produit** |
| Job de planification quotidien réel (cron local) | **À produire** |

Ces éléments restants ne sont pas prétendus livrés : aucune capture,
aucun installateur et aucun test Windows ne sont avancés sans
production réelle.

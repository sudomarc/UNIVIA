# Refonte du dashboard UNIVIA

## Objectif

Unifier la présentation de l'espace établissement, de la console Super Admin et des vues historiques autour d'un système visuel institutionnel, sans fusionner leurs responsabilités ni élargir les permissions métier.

## Système visuel

Les tokens partagés sont définis dans `src/app/globals.css` :

- Bleu institutionnel : `--univia-navy` / `--univia-blue`.
- Fond général et surfaces : `--univia-canvas`, `--univia-surface`.
- Bordures, texte, états et ombres : tokens `--univia-*`.
- Les anciens alias `--vc-*` sont conservés pour permettre une migration progressive des composants historiques.

Les composants partagés sont organisés dans :

- `src/components/schools/SchoolWorkspace.module.css` pour les pages d'établissement.
- `src/components/dashboard/Management.module.css` pour les formulaires, tables, états et contrôles réutilisés.
- `src/components/platform/PlatformConsole.module.css` pour la console centrale.
- `src/components/schools/SchoolShell.module.css` et `src/components/platform/PlatformShell.module.css` pour les cadres de navigation.

## Espaces et routes

### Espace établissement

| Route | Écran | Accès / périmètre |
| --- | --- | --- |
| `/[slug]/dashboard` | Vue générale | Indicateurs filtrés par rôle |
| `/[slug]/students` | Étudiants | `academic_write` |
| `/[slug]/classes` | Classes et cours | `academic_write` |
| `/[slug]/attendance` | Présences | `academic_write` ou espace enseignant limité |
| `/[slug]/qr-cards` | Cartes QR | `academic_write` |
| `/[slug]/school-life` | Scolarité / espace enseignant | Selon rôle |
| `/[slug]/accounting` | Comptabilité | `finance_read` |
| `/[slug]/team` | Personnel | Direction / Administration |
| `/[slug]/settings` | Paramètres | Direction / Administration / garde existant |
| `/[slug]/reports` | Rapports | Hors enseignant, données selon capacités |
| `/[slug]/support` | Support | Membre de l'établissement |
| `/[slug]/notifications` | Notifications | Membre authentifié, sous réserve des contrôles API |
| `/[slug]/admissions` | Admissions | `academic_write` |
| `/[slug]/academic-structure` | Structure LMD | Direction / Administration uniquement |
| `/[slug]/subscription` | Abonnement | Direction / Administration / Comptable |

Les liens visibles dans le shell sont construits à partir du rôle courant. La recherche `Ctrl+K` filtre ces destinations accessibles ; elle ne prétend pas effectuer une recherche globale dans les dossiers d'élèves ou les transactions.

### Console Super Admin

| Route | Écran |
| --- | --- |
| `/platform/schools` | Vue d'ensemble |
| `/platform/establishments` | Établissements |
| `/platform/accounts` | Comptes utilisateurs |
| `/platform/activity` | Activité et sécurité |
| `/platform/plans` | Forfaits et modules |

La console plateforme reste distincte des données opérationnelles de chaque établissement.

## Limites fonctionnelles visibles

Les vues suivantes sont volontairement limitées à ce que les API exposent réellement :

- Les rapports utilisent les indicateurs de l'API overview et l'export CSV des présences. Les rapports de notes/réussite, les agrégats d'admissions, les rapports de paie et les exports PDF personnalisés sont signalés comme à développer.
- Admissions permet la consultation, les notes internes et les transitions de statut prévues par le backend. La création de candidature côté établissement n'est pas exposée par l'API utilisée.
- Les grilles de frais peuvent être créées et consultées ; modification et suppression ne sont pas proposées par l'interface tenant actuelle.
- Les ressources LMD sont créables et consultables. L'édition/archivage n'est pas simulé lorsque l'API ne le permet pas.
- La définition de l'année académique courante n'est pas proposée dans l'interface LMD : l'API actuelle désactive la valeur courante avant l'insertion et n'expose pas une opération atomique dédiée.
- Les modules d'un forfait peuvent être activés/désactivés seulement parmi les associations déjà présentes. Le catalogue global des modules n'a pas de route de lecture dédiée.
- L'écran Abonnement est en lecture seule. Les endpoints actuels ne constituent pas un circuit de paiement réel ; aucun achat ou upgrade n'est simulé.
- Les préférences de notification utilisent les canaux et catégories déjà fournis par l'API. Aucune catégorie inconnue n'est inventée.

## Non-régression et sécurité

- Les endpoints tenant restent sous `/api/schools/[slug]/...` et conservent la résolution serveur du tenant, les contrôles de capacité et RLS.
- Le rôle plateforme DEV reste séparé des rôles scolaires.
- Les permissions d'API ne sont pas élargies par le seul fait d'afficher une page.
- Les cartes QR utilisent toujours les données et QR générés côté serveur.
- Le scanner PWA, les flux de synchronisation hors ligne et l'application mobile ne sont pas modifiés dans cette étape.
- Aucun changement de schéma, RLS, Auth, Storage ou données Supabase Production n'est inclus.

## Vérifications attendues

Avant de fusionner la refonte :

1. `npm run typecheck`
2. `npm test`
3. `npm run lint`
4. `npm run build`
5. Parcours manuels desktop, tablette et mobile par rôle.
6. Vérification du QR imprimé, du scan PWA et du comportement hors ligne.
7. Revue humaine des changements de permission ou de données sensibles.

Une interface visuellement intégrée n'est pas considérée comme une fonctionnalité livrée tant que ses critères d'acceptation et ses vérifications ne sont pas satisfaits.

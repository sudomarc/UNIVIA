# UNIVIA

**Plateforme universitaire multi-établissements — Guinée**

UNIVIA est une plateforme SaaS destinée aux universités et instituts d'enseignement supérieur. Le dépôt regroupe une application web, un scanner PWA, une application mobile et un backend Supabase/PostgreSQL.

Le produit vise à couvrir les parcours administratifs, académiques, les admissions, la comptabilité et les services aux étudiants. **La présence d'un écran, d'une route API ou d'une migration dans le dépôt ne signifie pas que la fonctionnalité est complète, activée ou déployée en Production.** Les états vérifiés, décisions et travaux restants sont suivis dans la spécification maître Notion et les issues/PR GitHub.

## Applications et architecture

- **Web** : Next.js App Router, React et TypeScript.
- **Scanner PWA** : caméra du navigateur, contexte de pointage et file hors ligne.
- **Mobile** : React Native / Expo dans `mobile/`.
- **Backend** : Route Handlers Next.js, Supabase Auth, PostgreSQL et Row Level Security (RLS).
- **Fichiers** : Supabase Storage ; les documents confidentiels doivent rester dans des buckets privés et être servis avec des contrôles d'accès adaptés.
- **Android** : workflow GitHub Actions défini dans `.github/workflows/build-apk.yml`.
- **Hébergement web** : Vercel.

Les versions précises sont définies dans `package.json`, `mobile/package.json`, les lockfiles et les workflows. Ne pas se fier à une version recopiée dans une documentation.

## Modules du produit

Le code contient notamment des espaces et services liés à :
- établissements, utilisateurs et permissions ;
- formations, organisation académique et inscriptions ;
- étudiants, enseignants, cours et présences QR ;
- admissions et dossiers candidats ;
- paiements, comptabilité et suivi financier ;
- notifications, documents et services mobiles.

Ces domaines ne sont pas tous au même niveau de livraison. Avant d'utiliser un module, vérifier ses critères d'acceptation, ses permissions serveur, les migrations installées, ses tests et son état Production. Consulter les issues ouvertes et la page maître Notion plutôt que de déduire son état depuis le code.

## Prérequis

- Node.js compatible avec la version déclarée dans `.github/workflows/ci.yml` (actuellement Node 22).
- npm.
- Accès aux variables d'environnement nécessaires pour le service que l'on exécute.
- Navigateur avec accès caméra pour le scanner PWA.

## Installation web

```bash
git clone https://github.com/sudomarc/UNIVIA.git
cd UNIVIA
npm ci
cp .env.example .env.local
```

Configurer dans `.env.local` les variables requises par `.env.example`, notamment :

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://VOTRE-PROJET.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=VOTRE_CLE_PUBLIQUE
```

Les variables `NEXT_PUBLIC_*` sont exposées au navigateur. N'y placer aucun secret, token privé ou clé `service_role`.

Puis démarrer :

```bash
npm run dev
```

Ouvrir http://localhost:3000.

## Base de données et gouvernance Supabase

- `supabase/schema.sql` décrit le schéma de référence ; `supabase/migrations/` contient les migrations versionnées.
- Lire `AGENTS.md`, `CONTRIBUTING.md` et la documentation pertinente avant toute modification.
- **Le projet Supabase Production est le seul projet Supabase distant autorisé pour UNIVIA.** Ne pas créer de projet staging/test, de clone, de branche Supabase distante ou de seconde base Supabase distante.
- Les tests doivent utiliser des mocks, des fixtures synthétiques et, lorsque le workflow le prévoit, un PostgreSQL éphémère en CI. Ne jamais injecter de données fictives dans Production.
- Ne jamais appliquer une migration, modifier les données, les paramètres Auth, les policies RLS ou Storage sur Production sans autorisation explicite du mainteneur, sauvegarde vérifiée, plan d'exécution/retour et revue humaine.
- Ne pas réécrire l'historique des migrations pour masquer une dérive. Réconcilier les versions Git et l'historique distant de manière documentée.
- Ne jamais exposer `SUPABASE_SERVICE_ROLE_KEY` dans le navigateur, une variable `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` ou les logs.

## Application mobile

Consulter [mobile/README.md](mobile/README.md) et [mobile/AGENTS.md](mobile/AGENTS.md).

```bash
cd mobile
npm ci
npx expo start
```

Créer `mobile/.env` à partir de `mobile/.env.example` et renseigner uniquement les variables publiques requises :
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_API_BASE_URL`

Les variables `EXPO_PUBLIC_*` sont intégrées au client. Aucun secret ou clé `service_role` ne doit y figurer.

## Vérifications

Vérifications web :

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

Vérifications mobile :

```bash
cd mobile
npm run typecheck
npm test
npm run lint
```

Vérifier les scripts réels dans les manifests avant de les exécuter. La CI de pull request exécute les contrôles définis dans `.github/workflows/ci.yml`. Un build, des tests unitaires ou une validation de configuration E2E ne remplacent pas une recette métier complète, un test RLS réel ou un essai de scan sur un appareil Android.

## Déploiement

- Le dashboard web est déployé sur Vercel.
- La production doit provenir de `main` après revue et CI verte.
- Le workflow Android est défini dans `.github/workflows/build-apk.yml`; consulter ses exécutions pour récupérer l'artefact ou la release correspondante.
- Ne pas annoncer une fonctionnalité comme disponible en Production sans preuve de déploiement et de vérification.

## Sécurité et données personnelles

Les dossiers universitaires contiennent des données personnelles et financières :
- appliquer le moindre privilège côté serveur, RLS et Storage ;
- isoler strictement les établissements ;
- ne pas exposer les détails financiers individuels aux rôles non autorisés ;
- ne jamais téléverser de documents ou photos confidentiels dans un bucket public ;
- **Exception Production connue à traiter avant tout nouvel upload étudiant :** le dernier inventaire Storage en lecture seule (2 décembre 2026) signalait le bucket `students` comme public. Ce constat ne doit pas être interprété comme une autorisation d'y déposer des photos réelles. Le statut doit être revalidé et corrigé dans le chantier dédié #162 avant toute utilisation confidentielle ;
- ne pas commiter de données réelles, secrets, tokens ou fichiers d'environnement ;
- utiliser uniquement des données synthétiques dans les tests ;
- conserver la traçabilité des opérations sensibles.

Toute modification du schéma, des politiques RLS, de l'authentification, de Storage ou des données personnelles exige une revue humaine.

## Structure

```text
.
├── .github/workflows/  # CI et build Android
├── docs/               # Architecture, décisions et procédures
├── mobile/             # Application Expo
├── public/scanner/     # Scanner PWA
├── src/                # Application Next.js, API et logique métier
├── supabase/           # Schéma, migrations et assertions SQL
└── tests/              # Tests web
```

## Contribution

Lire [AGENTS.md](AGENTS.md) et [CONTRIBUTING.md](CONTRIBUTING.md), puis créer une branche dédiée et ouvrir une PR vers `main`. Utiliser le [template de PR](.github/pull_request_template.md), lier les issues et rapporter uniquement les vérifications réellement exécutées. Ne pas merger avant CI verte et revue humaine lorsque requise.

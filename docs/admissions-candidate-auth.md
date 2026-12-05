# Authentification et API candidat — correctifs (issues #317, #318)

Ce document décrit les correctifs applicatifs et la migration additive
`20261223000000_candidate_auth_catalog_and_documents_fixes.sql`. Aucune
ressource distante (Supabase Production, Auth, Storage, SMTP) n'a été modifiée.

## Correctifs livrés

### Cycle d'authentification (#317)

- `resolveCandidateSession` valide un vrai access token JWT via `auth.getUser`,
  exige un profil `candidates` actif et un e-mail confirmé, puis rafraîchit la
  session avec le refresh token. L'UUID utilisateur n'est jamais utilisé comme JWT.
- Les réponses d'authentification (login, register, confirm, logout, password,
  session) portent `Cache-Control: no-store` et ne contiennent jamais
  `access_token` ni `refresh_token` : les jetons restent dans des cookies
  HTTP-only.
- La rotation des refresh tokens met à jour les deux cookies.
- La déconnexion révoque la session Supabase (`auth.admin.signOut`) en
  best-effort puis efface les cookies.
- L'inscription passe par `auth.signUp` ; Supabase Auth reste l'unique
  gestionnaire des mots de passe. `candidates.password_hash` demeure nullable et
  inutilisé.

### API candidat et documents (#318)

- Toutes les routes `/api/admissions/candidates/me/**` utilisent le JWT résolu.
- Liste des candidatures et notifications : `count: "exact"` pour un total de
  pagination réel.
- Plafond `max_applications` : comptage global via la fonction
  `SECURITY DEFINER count_active_program_applications(uuid)`, sans élargir la RLS.
- Mises à jour et retraits filtrés par `candidate_id` ; une ressource étrangère
  ne peut être ni modifiée ni retirée.
- Upload : taille ≤ 10 Mio, types MIME autorisés, validation par signature
  (magic bytes) côté serveur, extension dérivée du MIME validé, chemin
  `candidate_id/application_id/uuid.ext`.
- Suppression : vérification du préfixe de chemin, retrait Storage avant la base,
  compensation (`upsert`) si la suppression PostgreSQL échoue.
- Téléchargement : URL signée limitée à 60 secondes, propriété vérifiée.
- Reprise après `additional_docs_requested` : la RPC de soumission accepte ce
  statut en plus de `draft` et le stamp `submitted_at` est imposé par le serveur.

### Catalogue public

- La route `/api/admissions/programs` interroge Supabase avec la clé anon. La
  migration accorde à `anon` le strict nécessaire (`admission_programs`,
  `programs`, `academic_years`, `schools`) avec des policies limitées aux
  programmes publiés, ouverts et à leur établissement actif.

### Durcissement des données

- `authenticated` ne peut plus lire `candidates.password_hash` ni écrire
  l'e-mail, la confirmation ou le statut d'activation du profil.
- La policy d'insertion ouverte sur `candidate_notifications` est supprimée ;
  les notifications système restent écrites par des fonctions `SECURITY DEFINER`.
- Bucket `admission-documents` privé, taille et MIME bornés.

## Tests exécutés

- `npm test` : 402 tests, 0 échec.
- `npm run typecheck` : OK.
- `npm run lint` : OK.
- `npm run build` : OK.
- PostgreSQL 17 local (cluster synthétique) :
  - migrations `postgres-migrations` + assertions : OK ;
  - cycle de vie `postgres-admissions-lifecycle` + assertions, y compris les
    contrôles négatifs cross-candidate, cross-application, cross-establishment
    et Storage : OK.

## Opérations nécessitant une intervention humaine

1. **Appliquer la migration en Production** après autorisation explicite,
   sauvegarde vérifiée et plan de retour, conformément à `AGENTS.md`.
2. **Vérifier le bucket `admission-documents`** dans le projet Supabase réel
   (privé, limite 10 Mio, types MIME autorisés) après application de la
   migration.
3. **Configurer les URLs de retour Auth** : `AUTH_CANDIDATE_EMAIL_CONFIRM_REDIRECT_URL`
   et `AUTH_PASSWORD_RESET_REDIRECT_URL` doivent aussi être déclarées dans
   Supabase Auth > URL Configuration > Redirect URLs.
4. **Configurer SMTP / le fournisseur d'e-mail Supabase** et vérifier une
   livraison réelle de confirmation et de récupération. Aucun e-mail n'est
   annoncé comme livré sans cette vérification.
5. **Tester le parcours réel** inscription → confirmation → connexion →
   rafraîchissement → déconnexion, ainsi que récupération de mot de passe, sur
   un environnement autorisé.

## Limites connues

- La CI verte ne prouve pas l'intégration Supabase distante : elle valide le
  code, les policies et les fonctions sur PostgreSQL 17 synthétique.
- Les tests Auth/SMTP réels ne peuvent pas être exécutés sans configuration
  Supabase et fournisseur d'e-mail.

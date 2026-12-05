# Protection Supabase Auth contre les mots de passe compromis (HaveIBeenPwned)

## Référence

- Issue GitHub : [#315](https://github.com/sudomarc/UNIVIA/issues/315)
- Advisor Supabase : `auth_leaked_password_protection` (état constaté : `WARN`, protection désactivée)
- Documentation officielle : https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## Contexte

La protection contre les mots de passe compromis (intégration HaveIBeenPwned) est **désactivée** dans les paramètres Auth du projet Supabase Production UNIVIA. Cela permet à un utilisateur de définir un mot de passe déjà exposé dans une fuite de données publique, augmentant le risque de credential stuffing et de prise de contrôle de compte.

L'activation est une **modification de configuration Auth Production** (tableau de bord Supabase, section Auth > Settings). Aucune migration SQL n'est requise. Elle ne réinitialise pas les mots de passe existants et ne déconnecte aucun utilisateur.

## Ce qui a été modifié dans le dépôt (code)

| Fichier | Changement |
|---------|------------|
| `src/lib/auth-error.ts` (nouveau) | Helper de détection et de traduction des erreurs Supabase "mot de passe compromis" (`weak_password` / libellé HaveIBeenPwned). Aucun mot de passe ni secret n'est lu ni exposé. |
| `src/app/api/admissions/candidates/auth/register/route.ts` | Inscription candidat : si Supabase refuse le mot de passe comme compromis, retourne `error: "mot_de_passe_compromis"` + message utilisateur clair (HTTP 400). |
| `src/app/api/auth/password/route.ts` | Changement de mot de passe compte scolaire/admin : même gestion d'erreur compromission (HTTP 400). |
| `src/app/api/admissions/candidates/auth/password/route.ts` | Réinitialisation de mot de passe candidat : même gestion d'erreur compromission (HTTP 400). |
| `src/components/schools/AccountSecurityWorkspace.tsx` | Affichage côté web du message clair pour `mot_de_passe_compromis`. |
| `src/components/admissions/CandidatePortal.tsx` | Affichage côté portail candidat du message clair pour `mot_de_passe_compromis`. |
| `tests/leaked-password-protection.test.ts` (nouveau) | Tests unitaires du helper de détection d'erreur. |

## Parcours impactés et non impactés

### Impactés (création / changement de mot de passe)
- Inscription nouveau compte candidat (`POST /api/admissions/candidates/auth/register`)
- Changement de mot de passe compte scolaire (`POST /api/auth/password`)
- Réinitialisation de mot de passe candidat (`PATCH /api/admissions/candidates/auth/password`)

Quand Supabase refuse un mot de passe compromis, l'API renvoie une erreur explicite en français sans jamais exposer le mot de passe tenté.

### Non impactés (connexion uniquement)
- Connexion candidat et compte scolaire (`signInWithPassword`) : la protection ne s'applique pas à l'authentification. Un utilisateur existant dont le mot de passe est compromis peut toujours se connecter.
- Application mobile : ne fait que du login Supabase natif. Aucun écran d'inscription, de réinitialisation ou de changement de mot de passe n'existe côté mobile. Aucun changement de code mobile n'est nécessaire.

## Procédure d'activation dans Supabase Production

⚠️ **Cette procédure modifie la configuration Auth Production. Elle exige une autorisation explicite, une sauvegarde vérifiée, un plan d'exécution/retour et une revue humaine avant exécution.**

### 1. Prérequis (avant activation)
- [ ] Accès au tableau de bord Supabase du projet `univia` (Projet Production).
- [ ] Vérifier le plan Supabase : la protection HaveIBeenPwned est disponible sur les plans payants (Pro/Team/Enterprise). Confirmer que le projet y est éligible.
- [ ] Sauvegarde vérifiée de la configuration Auth actuelle (capture d'écran ou export des paramètres Auth > Settings).
- [ ] Autorisation explicite du propriétaire/mainteneur du dépôt.
- [ ] Prévoir une communication aux utilisateurs : si un utilisateur tente de changer son mot de passe avec un mot de passe compromis, il recevra un message l'invitant à en choisir un autre.

### 2. Activation (tableau de bord Supabase)
1. Ouvrir le projet Supabase Production `univia`.
2. Aller dans **Authentication > Settings** (ou "Auth Configuration").
3. Trouver l'option **"Leaked password protection"** / "Protection contre les mots de passe compromis" (HaveIBeenPwned).
4. La passer à **Enabled** (activée).
5. Enregistrer les modifications.

> Aucun changement de code, aucune migration SQL et aucune modification de variable d'environnement ne sont nécessaires côté application.

### 3. Plan de retour
- Désactiver à nouveau l'option dans Authentication > Settings si un incident survient. La désactivation est immédiate et sans impact sur les sessions actives.

### 4. Vérifications post-activation attendues (Security Advisor)
- Dans **Security Advisor**, l'avertissement `auth_leaked_password_protection` doit passer de `WARN` à résolu (plus de finding "Leaked Password Protection Disabled").
- Confirmer que `count` passe à 0 pour ce finding.

### 5. Tests fonctionnels (comptes synthétiques uniquement)
Réaliser sur un environnement de développement autorisé (ou Production avec comptes synthétiques dédiés, jamais de vrais comptes élèves) :
- [ ] Inscription avec un mot de passe compromis (ex. un mot de passe connu dans HaveIBeenPwned) → refusée avec message clair.
- [ ] Inscription avec un mot de passe valide → réussie.
- [ ] Changement de mot de passe avec un mot de passe compromis → refusé.
- [ ] Changement de mot de passe avec un mot de passe valide → réussi.
- [ ] Réinitialisation de mot de passe avec un mot de passe compromis → refusée.
- [ ] Activation de compte (code à 6 chiffres / confirmation e-mail) → opérationnelle.
- [ ] Parcours mobile (connexion uniquement) → opérationnel.
- [ ] Aucun mot de passe, token ou secret n'apparaît dans les logs ni les tests.

### 6. Clôture de l'issue
- Une fois la protection activée et vérifiée dans Security Advisor, fermer l'issue #315 en commentant les changements, le(s) commit(s)/PR associé(s) et les vérifications effectuées.

## Sécurité

- Aucun mot de passe réel, token ou secret ne doit figurer dans les logs, les tests ou le dépôt.
- Les tests utilisent exclusivement des comptes synthétiques et des fixtures.
- La clé `service_role` ne doit jamais être exposée côté client ni dans une variable `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*`.

# Contribuer à UNIVIA

## Flux de contribution
1. Mettre à jour `main` et créer une branche dédiée : `feat/*`, `fix/*`, `docs/*` ou `chore/*`.
2. Lire `AGENTS.md` et, pour le mobile, `mobile/AGENTS.md`.
3. **Identifier l'issue GitHub concernée** : lire sa description, ses critères d'acceptation et ses commentaires avant de commencer.
4. Effectuer un changement ciblé et ajouter/adapter les tests nécessaires en suivant les critères d'acceptation de l'issue.
5. Exécuter les contrôles pertinents :
   - Web : `npm run typecheck`, `npm test`, `npm run lint`, `npm run build`.
   - Mobile : `cd mobile && npm run typecheck && npm test && npm run lint`.
   Vérifier les scripts présents dans le manifest avant exécution.
6. Relire le diff, documenter les résultats réels et ouvrir une PR vers `main` en liant l'issue avec `Closes #XXX` dans la description.
7. Attendre une CI verte. Le propriétaire/mainteneur peut effectuer lui-même la revue et merger sa propre PR ; aucune approbation distincte n'est imposée par ces instructions. Ne pas merger une PR rouge.
8. **À la fin de la tâche** : vérifier que tous les critères d'acceptation de l'issue sont satisfaits, fermer l'issue via `Closes #XXX` ou commentaire GitHub si non fusionnée, ne jamais laisser une issue terminée ouverte par oubli.

## Revue et merge
Le propriétaire/mainteneur peut effectuer lui-même la revue et fusionner sa propre PR. Aucune approbation d'un second reviewer n'est exigée par ces instructions. Les protections GitHub effectivement activées, si elles existent, restent applicables. Les contrôles CI doivent être verts avant merge.

## Gestion des issues GitHub
- Une issue ne doit être fermée que lorsque tous ses critères d'acceptation sont satisfaits, les changements poussés, et les vérifications réussies.
- Si une issue est partiellement traitée, bloquée ou nécessite une décision humaine : la laisser ouverte et commenter précisément ce qui reste à faire.
- Ne jamais fermer une issue uniquement parce qu'une PR existe, le code a été écrit, ou un test superficiel passe.
- Lors de la fermeture d'une issue : ajouter un commentaire récapitulant les changements, commits/PR associés et vérifications effectuées.
- Si une issue fermée précédemment n'est pas réellement terminée : la signaler et proposer sa réouverture avec les éléments techniques.

## Sécurité
- Ne jamais commiter de secrets, tokens, clés privées ou fichiers d'environnement réels.
- Ne jamais placer une clé Supabase `service_role` dans du code client ou une variable publique.
- Utiliser exclusivement des données fictives dans les tests et exemples.
- Ne pas appliquer de migration ou modifier la base distante sans autorisation explicite.

## Pull requests
La description doit préciser : problème, solution, périmètre, tests réellement exécutés, limites et éventuels risques. Les changements de documentation doivent rester cohérents avec le code et la CI. **Inclure `Closes #XXX` pour lier l'issue traitée.**

## Labels GitHub

Taxonomie obligatoire : `type:*` (feature, bug, security, chore, docs, test, task, performance), `priority:P0` à `priority:P3`, `difficulty:easy|medium|hard|expert`, `size:XS|S|M|L|XL`, et `area:*` (platform, finance, security, attendance, mobile, devex, admissions, academic, notifications, portals, analytics). Chaque issue ouverte porte au minimum un label de type, de priorité, de difficulté, de taille et de domaine quand ils sont connus.

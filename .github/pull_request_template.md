## Résumé

<!-- Expliquer le problème, le contexte et le résultat attendu. -->

## Issue liée et niveau de livraison visé

- Issue(s) :
- Niveau revendiqué : <!-- Développement / CI validée / Autorisation Production / Production déployée et vérifiée / Pilote Production / Commercialisation -->
- Décision produit ou ADR de référence :

## Modifications apportées

<!-- Lister les changements concrets et les chemins importants. -->

## Vérifications effectuées

<!-- Rapporter uniquement les commandes réellement exécutées, leur résultat et les limites. -->

| Vérification | Commande / scénario | Résultat | Preuve ou lien |
| --- | --- | --- | --- |
| CI | Workflow GitHub Actions | En attente / Réussi / Échoué | |
| Types / lint / tests / build | | | |
| Tests de permissions / tenant | | | |
| Parcours manuel / E2E | | | |
| Vérification Production post-déploiement (si opération autorisée) | | | |

## Sécurité, données et changements Production

- Données de test : <!-- Fixtures synthétiques CI / mocks / Aucune -->
- Les tests écrivent-ils dans les données réelles Production ? <!-- Non ; toute exception doit être justifiée et autorisée avant exécution -->
- Permissions serveur, tenant et entitlement vérifiés : <!-- scénario positif et négatif -->
- SQL / RLS / Auth / Storage / données d'élèves modifiés : <!-- Non / Oui — détailler la revue humaine -->
- Opération distante Production demandée : <!-- Aucune / Décrire exactement -->
- Autorisation explicite du mainteneur : <!-- Non / Oui — preuve ou lien -->
- Sauvegarde vérifiée et plan rollback/forward-fix : <!-- N/A ou liens/preuves -->

## Non-régression

<!-- Pour les changements concernés, préciser les vérifications QR, impression des cartes, scan hors ligne, synchronisation et exports. Écrire « N/A » avec justification si le périmètre ne les touche pas. -->

## Limites et points à suivre

<!-- Éléments non testés, risques, décisions en attente et raisons pour lesquelles une opération Production n'est pas encore autorisée ou exécutée. -->

## Checklist de livraison

Consulter la [Definition of Done UNIVIA](../docs/DEFINITION_OF_DONE.md). Une case ne doit être cochée que si sa preuve existe.

- [ ] L'issue comporte des critères d'acceptation vérifiables et les décisions non tranchées restent explicitement ouvertes.
- [ ] Le parcours est complet : interface, API, validations, états d'erreur et documentation selon le périmètre.
- [ ] Les permissions sont vérifiées côté serveur ; tenant et abonnement ne reposent pas sur une valeur fournie librement par le client.
- [ ] Les contrôles RLS et Storage sont couverts si des données ou fichiers concernés existent.
- [ ] Les tests pertinents incluent les cas négatifs et les refus d'accès ; les résultats ci-dessus sont exacts.
- [ ] Les tests utilisent des fixtures synthétiques ou des mocks sans injecter de données fictives dans Production.
- [ ] La CI obligatoire est verte avant merge ; les contrôles non exécutés sont signalés.
- [ ] Les régressions QR, impression, mode hors ligne, synchronisation et exports sont vérifiées ou justifiées N/A.
- [ ] Aucun secret, clé privée, donnée réelle d'élève ou identifiant personnel inutile n'est ajouté.
- [ ] Toute modification SQL, migration, RLS, Auth, Storage sensible ou donnée d'élève a une revue humaine documentée avant merge.
- [ ] Aucune seconde instance, base, branche Supabase distante, aucun projet staging/test ni clone n'est créé ou requis.
- [ ] Toute opération Production dispose d'une autorisation explicite, d'une sauvegarde vérifiée et d'un plan d'exécution/retour avant d'être lancée.
- [ ] Pour chaque niveau revendiqué (CI, Production autorisée, Production déployée et vérifiée, pilote Production ou commercialisation), les portes correspondantes de la Definition of Done sont satisfaites et leurs preuves sont jointes.
- [ ] La documentation et les limites restantes sont à jour.

## Checklist contributeur

- [ ] Le titre et la description de la PR sont en français.
- [ ] Les messages de commit respectent les conventions de `CONTRIBUTING.md`.
- [ ] La branche est dédiée et la cible est `main`.
- [ ] Aucun service payant ni nouvelle dépendance payante n'est introduit sans décision validée.

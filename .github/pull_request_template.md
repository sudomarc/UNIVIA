## Résumé

<!-- Expliquer le problème, le contexte et le résultat attendu. -->

## Issue liée et niveau de livraison visé

- Issue(s) : <!-- ex. Fixes #155 -->
- Niveau revendiqué : <!-- Développement / Staging / Pilote / Production / Commercial -->
- Décision produit ou ADR de référence : <!-- lien, ou « Aucune » -->

## Modifications apportées

<!-- Lister les changements concrets et les chemins importants. -->

## Vérifications effectuées

<!-- Rapporter uniquement les commandes réellement exécutées, leur résultat et, si pertinent, l'environnement utilisé. -->

| Vérification | Commande / scénario | Résultat | Preuve ou lien |
| --- | --- | --- | --- |
| CI | Workflow GitHub Actions | En attente / Réussi / Échoué | |
| Types / lint / tests / build | | | |
| Parcours manuel / E2E | | | |

## Sécurité, données et migrations

- Données utilisées : <!-- Synthétiques / Aucune / Autre (justifier) -->
- Permissions serveur, tenant et entitlement vérifiés : <!-- scénario positif et négatif -->
- SQL / RLS / Auth / Storage / données d'élèves modifiés : <!-- Non / Oui — détailler la revue humaine -->
- Plan de migration, sauvegarde et rollback : <!-- N/A ou liens/preuves -->

## Non-régression

<!-- Pour les changements concernés, préciser les vérifications QR, impression des cartes, scan hors ligne, synchronisation et exports. Écrire « N/A » avec justification si le périmètre ne les touche pas. -->

## Limites et points à suivre

<!-- Éléments non testés, risques, décisions en attente et raisons pour lesquelles un niveau supérieur n'est pas encore revendiqué. -->

## Checklist de livraison

Consulter la [Definition of Done UNIVIA](../docs/DEFINITION_OF_DONE.md). Une case ne doit être cochée que si sa preuve existe.

- [ ] L'issue comporte des critères d'acceptation vérifiables et les décisions non tranchées restent explicitement ouvertes.
- [ ] Le parcours est complet : interface, API, validations, états d'erreur et documentation selon le périmètre.
- [ ] Les permissions sont vérifiées côté serveur ; tenant et abonnement ne reposent pas sur une valeur fournie librement par le client.
- [ ] Les contrôles RLS et Storage sont couverts si des données ou fichiers concernés existent.
- [ ] Les tests pertinents incluent les cas négatifs et les refus d'accès ; les résultats ci-dessus sont exacts.
- [ ] La CI obligatoire est verte avant merge ; les contrôles non exécutés sont signalés.
- [ ] Les régressions QR, impression, mode hors ligne, synchronisation et exports sont vérifiées ou justifiées N/A.
- [ ] Aucun secret, clé privée, donnée réelle d'élève ou identifiant personnel inutile n'est ajouté.
- [ ] Toute modification SQL, migration, RLS, Auth, Storage sensible ou donnée d'élève a une revue humaine documentée avant merge.
- [ ] Pour toute livraison staging/pilote/production revendiquée, les portes correspondantes de la Definition of Done sont satisfaites.
- [ ] La documentation et les limites restantes sont à jour.

## Checklist contributeur

- [ ] Le titre et la description de la PR sont en français.
- [ ] Les messages de commit respectent les conventions de `CONTRIBUTING.md`.
- [ ] La branche est dédiée et la cible est `main`.
- [ ] Aucun service payant ni nouvelle dépendance payante n'est introduit sans décision validée.

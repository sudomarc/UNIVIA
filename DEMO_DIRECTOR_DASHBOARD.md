# Maquette du dashboard Directeur — UNIVIA

## Accès

Route isolée, réservée à l'évaluation UX/UI :

```
http://localhost:3000/demo/dashboard-directeur
```

La page utilise exclusivement des fixtures synthétiques. Elle n'appelle aucune API et ne lit ni n'écrit aucune donnée Supabase Production.

## Direction visuelle

La maquette suit la référence validée dans `docs/design-brief.md` :

- composition desktop prioritaire, optimisée pour 1440 px ;
- sidebar institutionnelle bleu marine, environ 232 px ;
- en-tête supérieur blanc et zone de travail bleu-gris clair ;
- panneaux blancs, bordures discrètes et typographie système ;
- vert pour les présences confirmées, rouge pour les absences confirmées, orange pour les états en cours ;
- aucune décoration superflue, aucun dégradé, glassmorphism ou emoji d'interface.

## Contenu

- quatre indicateurs : effectif concerné, présents, scans confirmés et cours prévus ;
- filtres locaux par date, classe, état du cours et recherche ;
- registre tabulaire : classe, cours, salle, horaire, présents, absents et état du cours ;
- synthèse des états de cours et rappel des règles de lecture ;
- export CSV local du registre filtré.

Les données de démonstration sont fixées au 8 décembre 2026. Une autre date ne retourne aucune ligne : la maquette ne prétend pas contenir un historique réel.

## Règles métier représentées

- une présence n'est considérée confirmée qu'après réponse serveur dans le produit réel ;
- une absence n'est affichée qu'après la fin du cours ;
- pour un cours en cours ou à venir, le nombre d'absents reste non calculé ;
- les compteurs affichés sont dérivés des seules lignes synthétiques actuellement filtrées.

## Limites

Cette page est un prototype de présentation, pas un dashboard métier livré. Les filtres et l'export opèrent uniquement sur les fixtures locales. La navigation secondaire est présentée à titre de structure visuelle et n'ouvre pas de pages fonctionnelles dans cette démo.

Aucune route métier existante, permission, API, schéma, migration, Auth, RLS, Storage ou donnée Production n'est modifié.

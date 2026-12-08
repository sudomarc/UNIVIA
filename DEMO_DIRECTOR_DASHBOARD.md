# Maquette du dashboard Directeur — UNIVIA

## Accès

Route isolée, réservée à l'évaluation UX/UI :

```
http://localhost:3000/demo/dashboard-directeur
```

La page utilise exclusivement des fixtures synthétiques. Elle n'appelle aucune API et ne lit ni n'écrit aucune donnée Supabase Production.

## Référence appliquée

La maquette suit la révision visuelle du 23 novembre 2026 de `docs/design-brief.md` :

- zone de travail bleu-gris clair `#F3F6FA`, panneaux blancs et bordures discrètes ;
- sidebar bleu marine d'environ 220 px et barre supérieure blanche ;
- titre de page suivi d'une seule ligne de filtres : date, classe et cours ;
- quatre indicateurs : effectif, présents, scans et cours prévus ;
- registre tabulaire limité à six colonnes : classe, cours, salle, horaire, présents et absents ;
- vert pour les présences confirmées, rouge pour les absences confirmées et orange pour les absences non encore calculables.

## Navigation représentée

Les sous-vues « Classes & cours » et « Élèves » sont regroupées dans « Gestion académique », conformément à DEC-025. La maquette ne recrée pas de rubrique principale Notifications. Les entrées secondaires sont uniquement illustratives et ne prétendent pas être des destinations fonctionnelles.

## Comportements du prototype

- filtres locaux par date, classe et cours ;
- export CSV du registre filtré ;
- absences non calculées pour les cours en cours ou à venir ;
- données fictives fixées au 8 décembre 2026 ; une autre date n'affiche aucune ligne.

## Limites

Cette page est un prototype de présentation, pas un dashboard métier livré. Les compteurs, horaires, classes, cours et statuts de production devront provenir des réponses API et du modèle métier. Dans le produit réel, une présence n'est confirmée qu'après réponse serveur ; hors ligne, elle reste en attente jusqu'à synchronisation.

Aucune route métier, permission, API, schéma, migration, Auth, RLS, Storage ou donnée Supabase Production n'est modifié.

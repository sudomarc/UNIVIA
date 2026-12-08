# Maquette du dashboard Directeur — UNIVIA

## Accès

Route isolée, réservée à l'évaluation UX/UI :

```
http://localhost:3000/demo/dashboard-directeur
```

## Référence réellement appliquée

La source visuelle est l'image utilisateur `VerifyCheck Attendance Dashboard and Mobile Scanner.png`, référencée par la révision du 23 novembre 2026 de `docs/design-brief.md`.

La page web reproduit la composition desktop de cette image, avec l'identité actuelle UNIVIA et les décisions produit postérieures :

- sidebar claire de 220 px, logo UNIVIA, liens à pictogrammes et entrée active bleu marine ;
- « Classes & cours » et « Élèves » regroupés dans « Gestion académique » ; aucune entrée Notifications dans le menu ;
- carte d'établissement en bas de la sidebar ;
- topbar blanche avec date, cloche contextuelle et profil de compte ;
- titre « Vue générale » et filtres sur une ligne (date, classe, cours) suivis du bouton « Actualiser » ;
- quatre indicateurs avec pictogrammes, valeur, sous-texte et accent latéral coloré ;
- registre tabulaire à six colonnes et états textuels en pastilles vertes/rouges/oranges ;
- surface bleu-gris claire, panneaux blancs, bordures fines et aucun dégradé ni glassmorphism.

Le scanner Android reste une surface distincte. Cette route ne tente pas de placer une maquette de téléphone dans le dashboard web.

## Données et comportements du prototype

La page utilise uniquement des fixtures synthétiques, distinctes des chiffres de l'image de référence. Elle n'appelle aucune API et ne lit ni n'écrit aucune donnée Supabase Production.

- filtres locaux par date, classe et cours ;
- bouton d'actualisation qui indique explicitement qu'il actualise les données de démonstration ;
- export CSV local du registre filtré ;
- absences non calculées pour les cours en cours ou à venir ;
- fixtures datées du 8 décembre 2026 ; une autre date n'affiche aucune ligne.

## Limites

Il s'agit d'une maquette UX/UI isolée, pas d'un dashboard métier livré. Les compteurs, horaires, classes, cours et statuts du produit devront provenir des réponses API et du modèle métier. Dans le produit réel, une présence n'est confirmée qu'après réponse serveur ; hors ligne, elle reste en attente jusqu'à synchronisation.

Les destinations secondaires et les contrôles de profil/notifications sont représentés visuellement et ne sont pas des parcours fonctionnels dans cette maquette.

Aucune route métier, permission, API, schéma, migration, Auth, RLS, Storage ou donnée Supabase Production n'est modifié.

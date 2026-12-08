# Maquette du dashboard Directeur — UNIVIA

## Accès

Route isolée, réservée à l'évaluation UX/UI :

```
http://localhost:3000/demo/dashboard-directeur
```

## Référence visuelle

La page suit l'image utilisateur `VerifyCheck Attendance Dashboard and Mobile Scanner.png`, citée par la révision du 23 novembre 2026 de `docs/design-brief.md`.

- Sidebar claire de 220 px, logo UNIVIA, pictogrammes et entrée active bleu marine.
- « Classes & cours » et « Élèves » regroupés sous « Gestion académique ».
- Pas de rubrique Notifications dans la navigation ; cloche conservée dans la barre supérieure.
- Filtres Date / Classe / Cours et bouton « Actualiser ».
- Quatre indicateurs avec pictogrammes, valeurs, sous-textes et accents latéraux.
- Registre à six colonnes avec statuts textuels en pastilles.

## Navigation interactive de la maquette

Chaque entrée de la sidebar ouvre son contenu dans la zone centrale, sans recharger la page :

- **Vue générale** : indicateurs de présence et registre filtrable.
- **Absences** : liste des absences et états de justification.
- **Gestion académique → Classes & cours** : vues « Classes » et « Cours » accessibles par onglets.
- **Gestion académique → Élèves** : aperçu des dossiers élèves.
- **Cartes QR** : liste des cartes, références et états de préparation.
- **Scolarité** : aperçu des grilles de frais scolaires.
- **Comptabilité** : écran de restriction ; aucun paiement, reçu ou mouvement financier détaillé n'est exposé à la Direction.

L'état actif du menu et le titre de la zone de travail suivent la rubrique sélectionnée. Les contrôles de navigation et les onglets sont utilisables au clavier.

## Données et comportements

Toutes les données sont des fixtures synthétiques locales, sans API ni accès Supabase Production. Les montants de Scolarité sont illustratifs et ne constituent pas des tarifs réels.

- filtres locaux par date, classe et cours sur la vue générale ;
- bouton « Actualiser » qui indique explicitement qu'il actualise les données de démonstration ;
- export CSV local du registre filtré ;
- absences non calculées pour les cours en cours ou à venir ;
- aucune génération réelle de QR ni modification de dossier dans cette maquette.

## Limites

Cette route est une maquette UX/UI, pas une livraison des workflows métier. Admissions n'est pas ajoutée. Les catégories Scolarité et Comptabilité restent des aperçus limités ; leur périmètre fonctionnel complet demeure à cadrer. Les données opérationnelles réelles devront venir des API et permissions de UNIVIA.

Aucune route métier, permission, API, schéma, migration, Auth, RLS, Storage ou donnée Supabase Production n'est modifié.

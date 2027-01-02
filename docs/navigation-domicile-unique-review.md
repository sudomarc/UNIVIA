# Domicile unique — Équipe en barre latérale (2027-01-02)

Décision Patrick : « Équipe » était dans la barre latérale ET dans
Paramètres, le clic latéral ramenait dans Paramètres. Un seul
domicile, aucun raccourci.

## Domiciles choisis

- **Équipe → barre latérale** (`/team`, vraie page, direction et
  administration). Gestion quotidienne des comptes/rôles/invitations
  = espace de travail Administration, pas un réglage.
- **Personnel → Mon compte** : profil, mot de passe, thème,
  préférences de notifications. Sections compte/notifications et
  lignes mot de passe/session retirées du hub Paramètres.
- **Paramètres → réglages établissement seulement** : établissement,
  année, licence, données, sécurité (journal), serveur local,
  localisation. Entrée seulement pour direction, administration,
  comptabilité, scolarité ; les autres rôles sont renvoyés vers
  Mon compte en URL directe.
- Raccourcis retirés : Exporter (→ Rapports) et Importer des élèves
  (→ QR) dans Données ; Paramètres de l'établissement et Langue
  cliquable dans Mon compte ; actions rapides Paramètres/Abonnement
  mortes du tableau de bord direction.

## Trois cycles de review

1. Diff complet : lint a attrapé deux variables devenues inutiles
   (`hrefSegment` démo, `slug` Mon compte), corrigées. Tests alignés
   sur le domicile unique (17 assertions), nouveau test
   `navigation-domicile-unique` : zéro doublon href/libellé, aucune
   entrée latérale vers Paramètres, accueil en première entrée,
   7 rôles × pilote on/off.
2. Bugs/données : menu compte du shell promettait Paramètres à tous
   les rôles (`canOpenSettings = true`) alors que le hub n'a plus de
   section pour enseignant/admissions/agent — dérivé de la
   navigation utilitaire. Hub vide en URL directe pour ces rôles —
   redirection Mon compte. Démo : écrans autorisés alignés sur les
   utilitaires réels, Équipe écran propre.
3. Dernière passe : relecture du diff, E2E démo shell + tranche 3
   (équipe, thèmes, mobile) 6/6, suite complète 1282/1282,
   typecheck et lint des fichiers touchés verts, build vérifié,
   déploiement production par connecteur Vercel, Ignored Build Step
   restauré, /setup, /login et révocation vérifiés en ligne.

Limite : validation finale sur le téléphone réel de Patrick.

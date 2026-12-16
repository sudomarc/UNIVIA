# Demo 1 — Environnement de démonstration UNIVIA

**Route :** `/demo/etablissement-1`  
**Nature :** espace fictif local au navigateur, indépendant des comptes et des données réels.

## Accès

Ouvrir directement `https://univiaschool.vercel.app/demo/etablissement-1` ou démarrer `npm run dev` et ouvrir `http://localhost:3000/demo/etablissement-1`.

Aucun identifiant ni mot de passe n'est demandé. Le sélecteur de rôle permet de parcourir les vues prévues pour Direction, Administration, Scolarité, Comptabilité et Enseignant. Il s'agit de profils simulés, pas de comptes Supabase Auth.

## Données initiales

Le jeu local inclut :
- 12 élèves fictifs ;
- 4 classes ;
- 8 cours et horaires ;
- 5 profils d'équipe avec adresses réservées au domaine `.test` ;
- 12 lignes de présence fictives ;
- cartes QR imprimables, contenant uniquement l'identifiant synthétique de l'élève ;
- deux portraits statiques déjà présents dans `public/students/`.

## Actions disponibles

Les actions Ajouter un élève, Ajouter une classe, Ajouter un cours et Créer un profil modifient uniquement le jeu local du navigateur. Le registre de présence peut être simulé. Les cartes QR sont générées côté client depuis des identifiants synthétiques et peuvent être imprimées.

Les modifications sont persistées avec la clé de stockage local `univia-demo1-workspace-v1`. Le bouton Réinitialiser restaure le jeu initial pour ce navigateur.

## Isolation et limites

- Aucune requête Supabase n'est émise par l'espace Demo 1.
- Aucun enregistrement, membership, compte Auth ou fichier Storage n'est créé ou modifié.
- Les profils `@demo1.univia.test` n'ont pas de mot de passe et ne peuvent pas se connecter à UNIVIA.
- Le scan caméra, la synchronisation hors ligne et la confirmation de présence serveur ne sont pas simulés comme s'ils étaient réellement opérationnels.
- Le jeu est stocké dans le navigateur de la personne qui l'utilise ; il n'est pas partagé entre navigateurs, appareils ou visiteurs.
- Les photos sont des ressources fictives déjà versionnées dans le dépôt. Aucune photo personnelle n'est ajoutée.

Pour disposer de véritables comptes, d'un tenant persistant partagé entre appareils ou d'une recette multi-tenant distante, il faut un environnement isolé et une autorisation distincte. La Production actuelle n'est pas utilisée comme bac à sable.

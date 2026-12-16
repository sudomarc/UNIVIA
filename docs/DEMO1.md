# Demo 1 — Environnement de démonstration UNIVIA

**Route :** `/demo/etablissement-1`  
**Nature :** établissement fictif, données locales au navigateur, sans authentification ni backend.

## Accès

Ouvrir directement `https://univiaschool.vercel.app/demo/etablissement-1` ou démarrer `npm run dev` et ouvrir `http://localhost:3000/demo/etablissement-1`.

Aucun identifiant ni mot de passe n'est demandé. Le sélecteur « Profil simulé » permet de parcourir les cinq vues : Direction, Administrateur, Responsable scolarité, Comptabilité et Enseignant. Ces options sont des scénarios de démonstration, pas des comptes Supabase Auth.

## Matrice des accès de démonstration

| Fonction | Direction | Administrateur | Scolarité | Comptabilité | Enseignant |
|---|---|---|---|---|---|
| Vue générale | Oui | Oui | Oui | Non | Oui, périmètre affecté |
| Dossiers élèves | Gérer | Gérer | Gérer | Non | Non |
| Classes et cours | Gérer | Gérer | Gérer | Non | Lire ses affectations |
| Présences | Lire / modifier | Lire / modifier | Lire / modifier | Non | Cours affectés uniquement |
| Cartes QR | Imprimer | Imprimer | Imprimer | Non | Non |
| Équipe | Gérer | Gérer les rôles subalternes | Non | Non | Non |
| Comptabilité agrégée | Lire | Lire | Non | Lire | Non |
| Paiements individuels et dépenses détaillées | Non | Non | Non | Lire | Non |
| Réinitialisation globale | Oui | Non | Non | Non | Non |

La gestion d'équipe suit la hiérarchie d'affectation existante dans UNIVIA :
- Direction peut créer et retirer des profils Administrateur, Comptabilité, Scolarité et Enseignant.
- Administrateur peut créer et retirer des profils Comptabilité, Scolarité et Enseignant.
- Aucun profil ne peut créer ou retirer un Directeur ; un Administrateur ne peut pas créer ou retirer un autre Administrateur.

L'Enseignant ne voit que ses cours et les élèves/présences des classes liées à ces cours. La Comptabilité ne voit pas le dashboard scolaire ; elle seule accède aux exemples de paiements individuels et aux dépenses détaillées. Direction et Administrateur ne reçoivent que les indicateurs financiers agrégés.

## Données initiales

Le jeu local inclut :
- 12 élèves fictifs ;
- 4 classes ;
- 8 cours et horaires, avec affectations d'enseignants ;
- 5 profils d'équipe simulés avec adresses réservées au domaine `.test` ;
- 12 lignes de présence fictives ;
- un petit journal comptable fictif en lecture seule ;
- cartes QR imprimables, contenant uniquement un identifiant synthétique ;
- deux portraits statiques déjà présents dans `public/students/`.

## Actions disponibles

Direction, Administrateur et Scolarité peuvent ajouter/retirer localement des élèves, créer classes et cours. L'enseignant ne peut ni créer des ressources académiques ni modifier les présences en dehors de ses cours affectés. Seuls Direction et Administrateur gèrent les profils d'équipe, avec la hiérarchie de rôles ci-dessus. Seule Direction peut réinitialiser l'ensemble du jeu. Les opérations comptables sont présentées en lecture seule.

Les modifications sont persistées dans le stockage du navigateur sous la clé `univia-demo1-workspace-v1`. « Réinitialiser » restaure les fixtures initiales.

## Isolation et limites importantes

- Aucune requête Supabase n'est émise par l'espace Demo 1.
- Aucun enregistrement, membership, compte Auth, migration ou fichier Storage n'est créé ou modifié.
- Les profils `@demo1.univia.test` n'ont pas de mot de passe et ne peuvent pas se connecter à UNIVIA.
- **Le sélecteur de rôle est librement utilisable par le visiteur.** Les restrictions ci-dessus servent à démontrer les écrans et responsabilités par rôle ; elles ne constituent pas une authentification ou une frontière de sécurité. Le navigateur contrôle le code et le stockage local. Elles ne remplacent en aucun cas les autorisations côté serveur, le membership, les entitlements ou les policies RLS de l'application réelle.
- Le scan caméra, la synchronisation hors ligne, les confirmations de présence serveur, les invitations e-mail et les écritures comptables ne sont pas simulés comme s'ils étaient réellement opérationnels.
- Le jeu est stocké dans le navigateur de la personne qui l'utilise ; il n'est pas partagé entre navigateurs, appareils ou visiteurs.
- Les photos et données sont fictives. Aucun portrait personnel n'est ajouté.

La Production Supabase n'est pas utilisée comme bac à sable. La présente démo n'est pas un environnement pilote ni une preuve de validation de la sécurité backend.

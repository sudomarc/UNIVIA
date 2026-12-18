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
| Validation comptable des paiements déclarés (simulation locale) | Non | Non | Non | Valider / rejeter | Non |
| Crédit étudiant, barèmes, échéanciers (aperçu) | Lire agrégé | Lire agrégé | Non | Lire détaillé | Non |
| Bourses / réductions / exonérations (simulation locale) | Décider | Lire | Non | Lire | Non |
| Admissions : catalogue, portail candidat, attestations | Décider | Lire | Décider | Non | Non |
| Scolarité : inscriptions, grille de notes, délibération | Lire | Lire | Saisir / lire | Non | Non |
| Mes séances & cahier de texte | Non | Non | Non | Non | Cours affectés uniquement |
| Portail Étudiant (aperçu fictif) | Lire | Lire | Lire | Non | Lire |
| Reporting KPI | Lire | Lire | Non | KPI comptabilité | Non |
| Plateforme SaaS — démonstration opérateur | Lire (démo) | Non | Non | Non | Non |
| Modules dormants, désactivés par défaut (aperçu) | Lire | Lire | Non | Non | Non |
| Réinitialisation globale | Oui | Non | Non | Non | Non |

La gestion d'équipe suit la hiérarchie d'affectation existante dans UNIVIA :
- Direction peut créer et retirer des profils Administrateur, Comptabilité, Scolarité et Enseignant.
- Administrateur peut créer et retirer des profils Comptabilité, Scolarité et Enseignant.
- Aucun profil ne peut créer ou retirer un Directeur ; un Administrateur ne peut pas créer ou retirer un autre Administrateur.

L'Enseignant ne voit que ses cours et les élèves/présences des classes liées à ces cours ; ses séances et son cahier de texte sont limités à ces mêmes cours affectés. La Comptabilité ne voit pas le dashboard scolaire ; elle seule accède aux exemples de paiements individuels, aux dépenses détaillées et à la validation simulée des paiements déclarés. Direction et Administrateur ne reçoivent que les indicateurs financiers agrégés. Les bourses, réductions et exonérations ne sont décidées (en simulation locale) que par la Direction. La vue « Plateforme SaaS (démonstration) » est un aperçu opérateur fictif réservé au profil Direction dans la démo ; dans l'application réelle, le Super Admin plateforme est distinct des rôles scolaires et aucun établissement ne peut s'activer seul un abonnement, déclarer sa propre consommation ou se déclarer payé. Les prix des plans y sont affichés comme non décidés.

## Données initiales

Le jeu local inclut :
- 12 élèves fictifs ;
- 4 classes ;
- 8 cours et horaires, avec affectations d'enseignants ;
- 5 profils d'équipe simulés avec adresses réservées au domaine `.test` ;
- 12 lignes de présence fictives ;
- un petit journal comptable fictif, plus les aperçus de parité des modules mergés (PR #465-#530) : paiements déclarés en attente de validation, crédit étudiant, barèmes versionnés, moyens de paiement et échéanciers, bourses, alertes d'échéances sans sanction automatique, catalogue d'admissions et portail candidat, attestations et documents vérifiables, inscriptions, grille de notes (une présence sans note ne devient jamais un zéro), délibération et progression, séances à récurrence bornée et cahier de texte, portail étudiant, KPI avec fraîcheur, plateforme SaaS de démonstration et modules dormants désactivés par défaut (parent/tuteur, multi-campus, bibliothèque, services de campus, inventaire/maintenance, stages/mémoires/alumni, réussite étudiante, API partenaires/webhooks, RH/paie, import CSV/XLSX en dry-run) ;
- cartes QR imprimables, contenant uniquement un identifiant synthétique ;
- deux portraits statiques déjà présents dans `public/students/`.

## Actions disponibles

Direction, Administrateur et Scolarité peuvent ajouter/retirer localement des élèves, créer classes et cours. L'enseignant ne peut ni créer des ressources académiques ni modifier les présences en dehors de ses cours affectés. Seuls Direction et Administrateur gèrent les profils d'équipe, avec la hiérarchie de rôles ci-dessus. Seule Direction peut réinitialiser l'ensemble du jeu, y compris les décisions simulées de parité. Les actions de parité (valider/rejeter un paiement déclaré, approuver/refuser une bourse, admettre/mettre en liste d'attente un candidat, saisir une note, ajouter une entrée de cahier de texte) sont des simulations locales étiquetées comme telles : aucun encaissement, aucun avoir, aucune admission, aucune note et aucun envoi réels.

Les modifications sont persistées dans le stockage du navigateur sous les clés `univia-demo1-workspace-v2` et `univia-demo1-parity-v1`. « Réinitialiser » restaure les fixtures initiales des deux jeux.

## Isolation et limites importantes

- Aucune requête Supabase n'est émise par l'espace Demo 1.
- Aucun enregistrement, membership, compte Auth, migration ou fichier Storage n'est créé ou modifié.
- Les profils `@demo1.univia.test` n'ont pas de mot de passe et ne peuvent pas se connecter à UNIVIA.
- **Le sélecteur de rôle est librement utilisable par le visiteur.** Les restrictions ci-dessus servent à démontrer les écrans et responsabilités par rôle ; elles ne constituent pas une authentification ou une frontière de sécurité. Le navigateur contrôle le code et le stockage local. Elles ne remplacent en aucun cas les autorisations côté serveur, le membership, les entitlements ou les policies RLS de l'application réelle.
- Le scan caméra, la synchronisation hors ligne, les confirmations de présence serveur, les invitations e-mail et les écritures comptables ne sont pas simulés comme s'ils étaient réellement opérationnels.
- Les sections de parité sont des aperçus d'écrans avec données fictives : elles ne prouvent ni le backend, ni les policies RLS, ni l'application des migrations, ni l'activation réelle des modules dormants, qui restent désactivés par défaut dans l'application tant qu'une décision d'abonnement et d'établissement ne les active pas.
- Le jeu est stocké dans le navigateur de la personne qui l'utilise ; il n'est pas partagé entre navigateurs, appareils ou visiteurs.
- Les photos et données sont fictives. Aucun portrait personnel n'est ajouté.

La Production Supabase n'est pas utilisée comme bac à sable. La présente démo n'est pas un environnement pilote ni une preuve de validation de la sécurité backend.

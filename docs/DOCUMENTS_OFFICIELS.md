# Documents officiels

## Émission actuelle

Seule l'attestation de scolarité est générable sans décision institutionnelle
supplémentaire. Son émission est réservée aux rôles direction et administration
et exige un étudiant actif dans le tenant courant.

Chaque nouvelle émission enregistre dans le snapshot immuable :

- les données utilisées pour produire le document ;
- la version du modèle (`attestation_scolarite-v1`) ;
- une empreinte SHA-256 du PDF rendu.

Le PDF affiche cette version. Les snapshots antérieurs au versionnement restent
téléchargeables sans version affichée ; aucun numéro de version n'est inventé
pour ces documents historiques.

Au téléchargement, le PDF régénéré depuis le snapshot doit correspondre à
l'empreinte enregistrée avant d'être placé dans le stockage privé et servi par
URL signée. En cas d'écart ou d'empreinte mal formée, le téléchargement échoue
sans remplacer l'objet stocké ni émettre d'URL.

## Limites avant usage officiel

Les relevés et procès-verbaux restent bloqués tant que leurs règles métier ne
sont pas validées. Les autorités de signature, mentions légales et durées de
conservation doivent être configurées et approuvées par l'établissement et
selon le pays avant tout usage officiel. La vérification publique expose un
statut minimal et n'affiche pas le snapshot ni les données nominatives.

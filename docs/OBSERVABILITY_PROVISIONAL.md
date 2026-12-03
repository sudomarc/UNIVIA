# Observabilité provisoire — état non activé

**Statut :** préparation technique seulement. Aucune collecte, alerte ou télémétrie Production n'est activée.

## Décision en vigueur

Le propriétaire du projet assure provisoirement le suivi. Toute télémétrie produit automatisée reste bloquée jusqu'à validation séparée de sa finalité, minimisation, rétention et accès.

## Données autorisées dans les événements techniques

- type d'événement allowlisté ;
- gravité ;
- tenant agrégé ou identifiant opaque déjà autorisé ;
- identifiant de requête/corrélation UUID ;
- route ou module générique ;
- code d'erreur ;
- durée agrégée ;
- compte agrégé ;
- horodatage serveur.

## Données interdites

- adresse e-mail ;
- téléphone ;
- mot de passe ;
- token ou secret ;
- nom ou identifiant individuel d'élève ;
- code QR ;
- photo ;
- contenu de dossier ;
- payload métier complet ;
- données financières individuelles ;
- IP brute ou user-agent sauf finalité documentée et durée validée.

## Alertes prévues

Les règles actuelles sont des règles synthétiques sans seuils contractuels :

| Règle | Événement | Seuil synthétique | Fenêtre | Propriétaire |
|---|---|---:|---:|---|
| API critique | `api.error` | 10 | 5 min | Technique |
| Échecs synchronisation | `scan.sync_failed` | 5 | 15 min | Technique |
| Tâche bloquée | `job.stalled` | 1 | 30 min | Technique |

Ces seuils ne prouvent ni disponibilité, ni engagement, ni délai de réponse.

## Tests requis

- allowlist des événements ;
- UUID de corrélation ;
- retrait des champs sensibles ;
- seuil inférieur/supérieur ;
- tenant demo exclu des agrégats commerciaux ;
- compte agrégé minimum ;
- refus d'un détail métier interdit ;
- aucune donnée réelle dans les fixtures.

## Activation interdite

Ne pas activer :

- dashboard externalisé ;
- provider analytics ;
- webhook externe ;
- push/email/SMS automatique ;
- rétention non validée ;
- collecte par tenant/demo ;
- export individuel ;
- seuils contractuels ;
- mesure commerciale ;

avant validation explicite des dépendances #227, #228 et du propriétaire produit.

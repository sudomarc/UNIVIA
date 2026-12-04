# Checklist UAT pilote

**Statut :** modèle uniquement. Aucun établissement, test Production ou Go/No-Go n'est présumé.

## 1. Informations de l'essai

| Champ | Valeur |
|---|---|
| Établissement synthétique | |
| Version / commit | |
| Environnement autorisé | |
| Date | |
| Responsable UAT | |
| Participants | |
| Décision finale | Go / No-Go |

## 2. Portes techniques

| Porte | Résultat attendu | Résultat | Preuve |
|---|---|---|---|
| CI | Tests, lint, typecheck, build verts | | |
| Identité single | Aucun compte scolaire multi-école | | |
| Isolation tenant | Deux tenants, accès croisé refusé | | |
| Storage | URLs signées, MIME/size, ACL | | |
| Finance | Totaux, paiements, doublons, exports | | |
| QR | Scan confirmé, doublon, hors ligne, reprise | | |
| Rôles | directeur, admin, admissions, registrar, comptable, enseignant | | |
| Confidentialité | Inventaire, responsables, export/effacement décidés | | |
| UAT | Parcours réels sur données synthétiques | | |
| Autorisation Production | Sauvegarde, revue, plan retour | | |

## 3. Scénarios financiers synthétiques

- frais complets ;
- paiement partiel ;
- paiement double ;
- trop-perçu ;
- dépense ;
- soldes ;
- export ;
- accès comptable autorisé ;
- accès regist/enseignant refusé ;
- mauvais tenant refusé.

## 4. Scénarios QR synthétiques

- scan accepté ;
- doublon ;
- changement de séance ;
- session expirée ;
- perte réseau ;
- reprise hors ligne ;
- changement de compte ;
- changement d'établissement ;
- scan non confirmé absent des présences.

## 5. Scénarios rôle

- Super Admin reste plateforme ;
- directeur/admin restent tenant-scoped ;
- comptable n'accède pas aux vues académiques non autorisées ;
- registrar n'accède pas aux opérations financières ;
- Admissions est limité aux candidatures de son tenant et ne peut pas accepter/refuser ;
- seul le directeur peut accepter/refuser une candidature, y compris via API/RLS ;
- enseignant reste dans son périmètre ;
- chaque lien directeur vers une vue placeholder est identifiable comme non livré.

## 6. Décision

- Aucune sélection Go n'est valide tant que les portes bloquantes ne sont pas toutes passées.
- Une décision humaine est nécessaire.
- Une autorisation Production nécessite une porte distincte avec preuve écrite.
- Les limites ouvertes doivent être consignées dans le rapport.

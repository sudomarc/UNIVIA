# UNIVIA — Guide utilisateur et limites fonctionnelles

**Issue de suivi :** #235  
**Version :** 1.2 — 3 décembre 2026  
> Révision du 3 décembre 2026 : les sections « import étudiant », « scanner hors ligne », « enseignants » et « admissions » sont corrigées pour refléter l'état du code ; les passages historiques sont conservés avec leur justification.  
**Statut :** guide de cadrage et d'utilisation interne ; ne pas distribuer comme manuel d'un déploiement client avant validation par rôle et version.

Ce guide décrit les rôles d'autorisation et les parcours dont l'existence est étayée par le dépôt. Une route, une table ou un helper ne prouve pas qu'un parcours utilisateur complet est disponible en Production.

## 1. Rôles et règles d'accès

| Rôle | Appartenance | Périmètre documenté |
|---|---|---|
| DEV / Super Admin plateforme | Identité plateforme, sans membership scolaire | Métadonnées de la plateforme via routes dédiées ; aucun accès transversal implicite aux dossiers d'étudiants |
| Directeur | Membership actif d'un établissement | Pilotage et opérations autorisées par les permissions serveur |
| Administrateur | Membership actif d'un établissement | Administration scolaire et équipe selon permissions |
| Responsable Scolarité (registrar) | Membership actif d'un établissement | Opérations académiques autorisées par \`academic_write\` |
| Comptable | Membership actif d'un établissement | Consultation/saisie financière selon \`finance_read\` / \`finance_write\` et disponibilité du module |
| Enseignant | Membership actif d'un établissement | Espace et opérations d'enseignement autorisés ; les capacités fines restent à préciser |
| Agent de pointage | Compte d'établissement autorisé | Scanner PWA/mobile, selon membership, rôle et contexte d'établissement |

Un compte scolaire appartient à un seul établissement. L'établissement est résolu côté serveur depuis le membership actif ; l'utilisateur ne doit pas choisir ou substituer librement un \`school_id\`.

Les capacités actuelles sont des regroupements et ne constituent pas une matrice CRUD exhaustive. Les différences précises entre Directeur et Administrateur, les droits fins sur les finances, les exports et plusieurs actions académiques restent à arbitrer. Voir \`docs/ADMIN_ROLES.md\` et \`docs/architecture/permissions-matrix.md\`.

## 2. Dashboard d'établissement

Le dashboard existant contient des vues historiques et des espaces tenant-scoped. Leur disponibilité dépend du déploiement, du rôle, du module activé et des contrôles correspondants.

### Direction et administration

Les vues générales, classes, cours, élèves, présences et cartes peuvent servir au suivi quotidien lorsqu'elles sont disponibles pour le rôle. Vérifier la date, la classe et le cours sélectionnés avant d'interpréter un indicateur.

- Une présence est confirmée par une réponse du serveur.
- Un scan hors ligne est en attente, jamais une présence confirmée.
- Une absence ne doit pas être calculée pour un cours futur ou encore en cours.
- Un QR identifie un dossier et ne constitue pas une preuve d'identité physique.

### Cartes QR

Le workspace tenant-scoped \`QrCardsWorkspace\` filtre les cartes par classe, attend le chargement des PNG QR et bloque l'impression si une image n'a pas chargé. Le serveur vérifie le membership, la capacité \`academic_write\` et que l'étudiant appartient au même établissement.

Limite : l'ancien dashboard utilise encore une route QR historique. La migration de toutes les surfaces et les tests d'impression par rôle sont suivis dans #159, #163 et #214. Ne pas considérer l'ensemble du parcours comme validé tant que ces contrôles ne sont pas terminés.

### Scolarité et comptabilité

Des endpoints et vues existent pour les frais, règlements, dépenses et exports. Leur réactivation ou utilisation réelle dépend de la porte Production #113, de la réconciliation #157, des permissions et de la décision de périmètre #190.

Ne pas utiliser ces éléments pour produire un bilan, une comptabilité générale ou un document fiscal officiel. Le périmètre comptable n'est pas validé par un simple endpoint. Les corrections, remboursements, soldes par inscription et rapports cohérents restent suivis dans #190–#196.

## 3. Gestion des étudiants et import

La gestion des étudiants et un import CSV/XLSX (limite d'interface : 500 lignes, fichier de moins de 5 Mo) sont présents dans l'ancien espace de gestion. L'interface prépare un aperçu local des lignes et le serveur vérifie certains champs, classes et doublons avant l'insertion.

**Limite importante :** l'import appelle encore \`POST /api/students/import\`, une route historique sans contexte \`/{slug}\`. L'API ne fournit pas encore le cycle tenant-scoped, la prévisualisation serveur, la reprise par lots et le rapport complet exigés par #222. Ne pas utiliser cet import pour un nouvel établissement tant que la migration et les tests multi-tenant ne sont pas terminés.
  > Vérification du 3 décembre 2026 : la route tenant-scoped \`POST /api/schools/[slug]/students/import\` **existe** et doublonne la route historique. La prévisualisation serveur, la reprise par lots et le rapport d'erreurs complets exigés par #222 restent en revanche non livrés.

L'archivage, l'effacement physique et les demandes liées aux données personnelles doivent suivre une procédure approuvée. Aucune suppression massive ou import réel ne doit être utilisé comme exercice.

## 4. Scanner PWA et application mobile

Le scanner PWA et le client mobile s'appuient sur une session authentifiée et sur le contexte d'établissement obtenu depuis le serveur. La PR #267 corrige le fallback vers les routes globales lorsque le contexte/slug est absent ; attendre la fusion et le déploiement de cette correction avant de présenter ce comportement comme disponible sur la version publiée.
  > Vérification du 3 décembre 2026 : la PR #267 est fusionnée (1er décembre 2026) ; \`mobile/src/lib/tenantRouting.ts\` (\`schoolScopedApiPath\`) est en place. L'attente de fusion ci-dessus est levée.

Après déploiement et validation :
1. Se connecter avec un compte scolaire actif et autorisé.
2. Vérifier que l'établissement affiché correspond au compte.
3. Sélectionner une classe et un cours réellement actif.
4. Scanner une carte ; vérifier la réponse du serveur.
5. En cas de perte réseau, vérifier que l'état reste **EN ATTENTE**.
6. Ne considérer le scan confirmé qu'après réponse de confirmation serveur.

Limites restantes :
- Les files hors ligne ne sont pas encore liées de manière persistante au tenant/compte d'origine.
- La gestion des files lors d'une déconnexion ou d'un changement de compte reste à terminer (#216, #219).
- Aucun test physique d'acceptation sur appareil n'est attesté par ce guide.
  > Vérification du 3 décembre 2026 : les deux premières limites sont dépassées par le code. La PWA (IndexedDB, clé \`vc-scanner\`) et l'application Expo (AsyncStorage) attribuent à chaque entrée une origine \`{userId, schoolSlug}\` persistée ; une entrée sans origine ou d'un autre établissement/compte est mise en quarantaine et n'est jamais rejouée. Le point réellement ouvert est le **chiffrement au repos** (session mobile et file non chiffrées), suivi dans #311.

## 5. Enseignants, évaluations et LMD

Des tables, helpers, endpoints et certains écrans existent pour les enseignants et activités. Ils ne démontrent pas encore un parcours complet d'affectation, de séances prévues/effectuées, de saisie/validation des notes, de délibération et de progression LMD.

Les issues #182–#189 et #265 suivent ces chantiers. Les règles de notation, compensation, capitalisation, rattrapage, redoublement, rémunération et clôture doivent être validées par l'établissement avant d'être codées ou utilisées pour des documents officiels.
  > Complément du 3 décembre 2026 : la règle de rémunération « tarif de référence deux heures » n'est **pas** une décision validée. Elle vit uniquement sur la branche \`feat/teacher-payroll-two-hour-rate\` (hors \`main\`) et fait l'objet de l'issue #350, ouverte faute de décision métier.

## 6. Admissions, étudiants et parents

**Règle produit actuelle du MVP pilote :** les admissions sont traitées manuellement hors UNIVIA ; le workflow candidat complet est post-MVP. Les issues #174–#181 ne constituent pas la preuve qu'un portail candidat ou une conversion admission→étudiant est livré.
  > **Révision du 3 décembre 2026.** La phrase ci-dessus est historiquement exacte mais n'est plus l'état courant. Le mandat master du 2 décembre 2026 réintègre les admissions dans le périmètre actif : des routes et migrations candidat/admissions existent désormais dans le dépôt (\`/api/admissions/candidates/**\`, \`/api/schools/[slug]/admissions/applications\`, migration \`20261203000001_admissions_system.sql\`). **Aucune de ces tables n'est déployée en Production** et le bucket \`admission-documents\` est absent, donc aucun parcours candidat n'est opérationnel. Les règles restent valables : ne pas annoncer le portail candidat ni la conversion vers un dossier étudiant comme livrés. Suivi : #317, #318, #319, #320, PR #349.

Aucun portail Étudiant ou Parent/Tuteur complet n'est attesté par ce guide. Ne pas annoncer de consultation personnelle, consentement parental ou publication de résultats via ces portails tant que #203 et #204 ne sont pas livrées et testées.

## 7. Console plateforme (DEV)

La console plateforme permet de gérer des métadonnées d'établissement et des comptes/événements plateforme dans le périmètre des routes autorisées.

- DEV n'est pas un membre scolaire.
- DEV ne peut pas ouvrir implicitement les dossiers des établissements.
- La suspension, la résiliation, les quotas et les abonnements nécessitent des parcours explicitement autorisés et testés.
- L'accès temporaire de support n'est pas activé ; ne pas l'improviser depuis un compte DEV. Voir #243.

## 8. Confidentialité, exports et support

- L'export RGPD/portabilité complet n'est pas attesté ; les références dans d'anciens guides à \`/export/gdpr\` sont retirées comme fonction disponible. Voir #223 et #227.
- Les durées de conservation, bases légales, consentements, contrats fournisseurs et coordonnées DPO restent à valider par les responsables compétents.
- Les demandes de support client avec ticket, priorité, responsable, historique et accès limité ne sont pas encore livrées (#237, #243).
- Le plan d'incident doit être exercé et les contacts/délais confirmés avant toute promesse client (#238, #239).

## 9. Vérifier une version avant formation ou remise au client

Avant toute session, consigner :
- version ou commit exact présenté ;
- établissement et environnement explicitement autorisés ;
- rôle et membership utilisés ;
- scénarios réellement exécutés ;
- fonctions disponibles, limites et erreurs observées ;
- défauts et actions de suivi.

Les captures et exemples doivent utiliser des données synthétiques dans un contexte de test autorisé. Aucun tenant ou compte de démonstration Production n'est présumé disponible ; se reporter à #228 et aux règles de \`AGENTS.md\`.

## 10. Sources de vérité du dépôt

- \`AGENTS.md\` — consignes et garde-fous du dépôt.
- \`docs/ADMIN_ROLES.md\` — identité, rôles et accès plateforme/scolaires.
- \`docs/architecture/permissions-matrix.md\` — capacités et limites d'autorisation.
- \`docs/produit-architecture.md\` — décisions produit MVP et parcours documentés.
- \`docs/INVENTORY_API_ROUTES.md\` — inventaire des routes, à actualiser dans #154.
- \`docs/GLOSSAIRE_METIER.md\` — vocabulaire métier.
- \`docs/DEFINITION_OF_DONE.md\` — critères de livraison et de validation.

**Statut final :** ce guide vise à éviter les promesses non vérifiées. Il ne certifie ni la disponibilité Production, ni les portails post-MVP, ni la conformité juridique, ni l'achèvement de toutes les issues associées.

# UNIVIA — Préparation des niveaux de service et du support

**Issue de suivi :** #239  
**Version :** 1.1 — 1 décembre 2026  
**Statut :** document de préparation interne, non contractuel et non approuvé.

> Ce document ne constitue pas un SLA, une offre de support, une garantie de disponibilité ou un engagement contractuel. Il ne doit pas être joint à un contrat ni publié comme promesse commerciale.

La version précédente contenait des pourcentages de disponibilité, des objectifs de latence, des crédits de service, des horaires de maintenance et des coordonnées 24/7 qui n'étaient pas étayés par des mesures ou des validations. Ces valeurs et engagements sont retirés. Ils ne doivent pas être repris comme des objectifs approuvés.

## 1. État des preuves

| Domaine | Ce qui est vérifiable à ce stade | Ce qui reste nécessaire |
|---|---|---|
| CI applicative | Le run #46572850627 sur le commit ba02cfd850a5cf585adaece2cbc3f5551eb26e8f est vert : dépendances, lint, tests, typecheck et build web | Suivi dans la durée et contrôles en conditions réelles |
| Disponibilité Production | Aucune série de mesures consolidée n'est fournie par ce dépôt | Instrumentation, définition du calcul, fenêtre de mesure et rapports vérifiables |
| Latence / performance | Pas de benchmark reproductible documenté ici | Scénarios, charge, appareils, régions, percentiles et résultats avant/après |
| Sauvegarde / restauration | Une procédure documentaire existe (#165) | Vérifier le backup réellement disponible et réaliser un exercice de restauration autorisé |
| Incidents | Des éléments de procédure sont documentés | Désigner les responsables, contacts et circuits validés, puis faire un exercice |
| Support client | Aucun délai contractuel approuvé n'est établi ici | Définir le canal, horaires, priorités, propriétaires et capacité réelle |
| DPA et contrats | Les preuves contractuelles ne sont pas dans ce dépôt | Vérification documentaire fournisseur par fournisseur et approbation compétente |

La réussite d'un run CI ne mesure pas la disponibilité, la latence, la capacité de restauration ou le délai de support de Production.

## 2. Mesures à établir avant toute proposition de SLA

Pour chaque service, définir une méthode reproductible :
- périmètre technique et dépendances inclus ;
- source de mesure et accès aux données ;
- fréquence, période et exclusions ;
- gestion des interruptions planifiées et incidents fournisseurs ;
- propriétaire de la mesure et conservation des rapports ;
- seuils d'alerte validés à partir de mesures observées.

Les valeurs de disponibilité, latence, quotas, délais de prise en charge et crédits sont **non définies / non mesurées**. Aucune valeur indicative ne doit être présentée comme engagement.

## 3. Sauvegarde, RPO et RTO

Ne publier aucun RPO ou RTO avant :
1. identification des sauvegardes effectivement activées sur le projet Production existant ;
2. vérification de leur disponibilité et de leur rétention ;
3. test autorisé de restauration et mesure du temps réel ;
4. validation du périmètre de perte acceptable et du processus de décision.

Les procédures de #165 et #231 sont des documents de préparation ; elles ne prouvent pas qu'une restauration a été exercée.

## 4. Support et escalade

Les contacts, horaires de permanence, délais de première réponse et délais de résolution doivent rester non publiés tant que les personnes responsables et la capacité opérationnelle ne sont pas confirmées.

Avant signature d'un engagement, renseigner et faire approuver :
- canal de support et modalités d'authentification ;
- catégories et niveaux de gravité ;
- responsable de triage et escalade technique/sécurité/finance ;
- plages horaires effectivement couvertes ;
- délais cibles distincts des délais garantis ;
- procédure de communication et de clôture ;
- règles de conservation et d'accès aux tickets.

Ne pas utiliser d'adresse e-mail, de numéro de téléphone ou d'astreinte fictifs ou de substitution.

## 5. Gestion des incidents

Le plan opérationnel doit identifier les responsables réels, les moyens de contact, la conservation des preuves, les mesures de confinement et les conditions de communication aux établissements. Toute notification légale ou contractuelle doit être validée par un conseil compétent pour les juridictions concernées. Les délais légaux ne doivent pas être transformés ici en promesse générale de support.

L'issue #238 suit le plan d'incident et l'exercice ; #237 suit le processus de support. Ces issues restent les références de mise en œuvre.

## 6. Validation avant publication

Un SLA contractuel ne peut être rédigé qu'après obtention et archivage des preuves de mesure, des exercices de restauration, de la validation des rôles support et d'une revue contractuelle/juridique.

- [ ] Mesures Production reproductibles obtenues
- [ ] Méthode de calcul et exclusions approuvées
- [ ] Sauvegarde et restauration réellement testées
- [ ] RPO/RTO fondés sur des résultats, et non estimés
- [ ] Contacts et capacité de support confirmés
- [ ] Gestion d'incident exercée
- [ ] Clauses et crédits validés par les responsables compétents
- [ ] Approbation du propriétaire produit et revue juridique enregistrées

**Jusqu'à validation de cette checklist, ce document reste interne, non contractuel et ne constitue aucun engagement de service.**

## 7. Registre opérationnel minimal disponible

Le dépôt peut porter les données suivantes une fois la migration revue et autorisée :

- demandes tenant-aware avec catégorie, gravité, priorité, statut, responsable et historique ;
- incidents tenant-aware avec sévérité, états de détection, confinement, récupération, résolution et clôture ;
- événements de cycle de vie liés au ticket ou incident ;
- séparation des voies technique, produit, sécurité, données personnelles et finance.

Ces structures ne prouvent pas elles-mêmes :

- une disponibilité mesurée ;
- une capacité de support ;
- un délai de prise en charge ;
- un RPO ou RTO ;
- une notification légale ;
- un exercice d'incident réussi ;
- un engagement contractuel.

## 8. Exercice synthétique requis

Avant toute revendication opérationnelle, réaliser et conserver un exercice synthétique contenant :

- deux établissements fictifs ;
- une demande P0 simulée ;
- un incident avec confinement avant restauration ;
- les rôles directeur/admin autorisés ;
- un refus inter-tenant ;
- une escalade sécurité ou données personnelles ;
- une communication interne simulée ;
- une clôture avec actions correctives ;
- les identifiants de requête et les horodatages ;
- aucune donnée réelle d'étudiant.

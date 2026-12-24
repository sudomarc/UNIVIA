# Runbook Bloc F — notifications simulées et Orange Money sandbox (#586/#587/#221)

État : branché en **simulation/sandbox uniquement**. Aucun envoi réel,
aucun paiement réel. Migration **non appliquée en Production** par défaut.

## Ce qui est branché

- Notifications : les événements confirmés serveur déjà émis dans
  l'outbox (`action_request.decided`, `payment.overdue_alert`,
  `schedule.changed`, `candidate.*`, `payment.validated`) créent aussi
  une ligne WhatsApp (SMS en repli après échec définitif) si le
  destinataire est autorisé (membre actif du tenant avec le rôle requis,
  ou candidat de l'établissement) et a renseigné un numéro E.164
  explicite dans ses préférences. Déduplication par l'unicité outbox,
  retries bornés avec backoff, journal de tentatives append-only.
  Le worker traite ces lignes via le fournisseur simulé : statut
  `simulated`, `provider: "simulated"`, `real_send: false` — jamais
  présenté comme envoyé.
- Orange Money sandbox : initiation par la comptabilité
  (`POST /api/schools/[slug]/accounting/orange-money-sandbox`,
  `finance_write` seul), confirmation par webhook signé HMAC
  (`POST /api/webhooks/orange-money-sandbox`, en-tête
  `x-univia-signature: t=<secondes>,v1=<hex>`), anti-rejeu par
  `event_id`, idempotence par `transaction_id` et référence
  fournisseur, rapprochement étudiant/échéancier du tenant, exceptions
  isolées pour la comptabilité (partiel, supérieur, doublon, référence
  inconnue, hors tenant), écriture comptable traçable (paiement validé
  par l'acteur ayant initié la simulation, note « SANDBOX — aucun
  argent réel »), reçu au registre `payment_receipts`, solde, événement
  `payment.validated` vers les comptables du tenant.
  `GET` sur la même route liste transactions et exceptions.

## Fail closed

- `ORANGE_MONEY_MODE=live` : toujours refusé
  (`paiement_reel_non_autorise`), en code comme en base
  (`mode = 'sandbox'` par contrainte).
- Sandbox inactif sans `ORANGE_MONEY_SANDBOX_ENABLED=true` **et**
  `ORANGE_MONEY_SANDBOX_WEBHOOK_SECRET` (≥ 16 caractères, jamais
  commité) : réponses `sandbox_non_configure`, aucune écriture.
- Tentatives de notification : `real_send = false` par contrainte base.

## Application Production (décision Patrick requise)

1. Sauvegarde vérifiée + plan de retour (procédure habituelle #130).
2. Appliquer `supabase/migrations/20270102000000_bloc_f_notifications_paiements_sandbox.sql`
   (additive : canaux/statut outbox, journal, préférences,
   tables sandbox, index d'idempotence). Vérifier au préalable que
   `20261227000022_business_notification_outbox.sql` est appliquée.
3. Déployer le code (manuel, avec autorisation).
4. Activer le sandbox par variables d'environnement serveur uniquement,
   tester avec des données fictives, vérifier journal et exceptions.
5. Retour arrière : désactiver `ORANGE_MONEY_SANDBOX_ENABLED` (arrêt
   immédiat des écritures sandbox) ; les lignes outbox whatsapp/sms
   restent en file sans envoi réel. Aucune suppression de données.

## Décisions restantes (Patrick)

- #221/#586 : fournisseur WhatsApp/SMS et coût par message, puis preuve
  d'un message reçu sur un vrai téléphone avant tout envoi réel.
- #587 : compte marchand Orange Money, frais, autorisation explicite de
  paiement réel ; politique sur les montants partiels/supérieurs en
  réel (aujourd'hui exceptions comptabilité, aucun crédit automatique).
- Application de la migration et déploiement Production (ci-dessus).

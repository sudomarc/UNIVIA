# Incohérences redesign disposition 2 — audit, corrections, 3 cycles

Demande Patrick 2027-01-02 : chercher les incohérences sans qu'il les nomme, les régler.

## Audit (3 angles, preuves fichier:ligne)
- Navigation : écrans orphelins prod (admissions, structure LMD, emploi du temps, frais, paie), boucles Admissions/Agent pointage, démo ≠ réel, intentions commande mortes/fausses, doublons.
- Visuel : plateforme/candidat/legacy illisibles en Sombre, logo setup invisible, rayons en dur contournant les thèmes, cibles <44px, loader flash.
- Contenu/fonctionnel : enseignant « Mes élèves » non scopé + code_qr affiché, modifier coordonnées no-op, focus modale à chaque frappe, UUID rapport parent, codes bruts, confirm() natifs, thème fuité appareil partagé.

## Corrections
Navigation source unique par rôle, agent Présences scopé affectations, commande dédupliquée et honnête (segments comptabilité, impayés comptable seul), tokens plateforme/candidat/legacy, logo currentColor, rayons tokenisés, cibles 44px, fiche édition réelle segment conservé, modale focus/piège/pile, libellés français, dates fr, confirmations en modale, thème nettoyé à la déconnexion et restauré par compte.

## Trois cycles de review
1. Diff complet : modale sous fiche élève (z-index/Échap), roster agent 403, démo équipe/timetable, commande mon compte/paramètres/impayés. Corrigés.
2. Sécurité/données : API students agent/enseignant scopées sans code_qr, attendance enseignant scopée, guardian borné vérifié, nav vs gardes vérifiées 7 rôles.
3. UX/cohérence : doublon paramètres, rayons 16/18/20 restants, cibles legacy, rapport comptable dates/statuts, confirm échec, thème plateforme. Corrigés.

## Preuves
Suite 1264/1264, typecheck vert, E2E redesign 10/10 (shell, tranche2, tranche5). Lint global : 11 erreurs préexistantes hors diff (data-import).
Limites : pas de test compte réel Supabase ni téléphone bas de gamme ; écrans connectés à valider par Patrick ; licence/abonnement double bloc et segments écrans empilés (structure LMD, QR, rapports) restent des chantiers de disposition séparés.

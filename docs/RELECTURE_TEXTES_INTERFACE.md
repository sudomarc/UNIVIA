# Relecture des textes d'interface en français — #464

**Date :** 24 décembre 2026 · **Périmètre :** textes visibles uniquement (`libellés`, `messages d'état`, `messages d'erreur`, textes d'espaces vides). Aucune logique, aucun backend, aucune migration, aucune permission ni déploiement n'a été touché.

## Constat

Les écrans du pilote mélangent deux registres : la plupart des textes institutionnels emploient le vouvoiement (« Consultez l'historique et saisissez les présences », « Ce qui attend votre action »), tandis que 47 messages d'erreur, de confirmation ou d'état vide emploient le tutoiement ou l'impératif à la seconde personne du singulier (« Tu n'as pas l'autorisation… », « Pointe la première présence du jour », « Crée le premier forfait »). Cette incohérence de vocabulaire est particulièrement visible dans la démo pilote présentée aux établissements.

## Décision de relecture

Uniformiser ces 47 textes au **vouvoiement** (formes « vous » / impératif « -ez »), sans modifier le sens, les codes d'erreur, les clés de traduction ni les libellés de boutons déjà au vouvoiement ou neutres. Les apostrophes typographiques existantes et les acronymes (`CSV`, `QR`, `LMD`, `PWA`) sont conservés tels quels.

## Corrections appliquées (47 textes)

| Fichier | Avant → Après |
| --- | --- |
| `src/app/auth/complete/AuthCompleteClient.tsx` | « Vérifie la politique de mot de passe du projet. » → « Vérifiez la politique de mot de passe du projet. » |
| `src/components/admissions/CandidatePortal.tsx` | « Choisis une formation ci-dessous. » → « Choisissez une formation ci-dessous. » ; « Essaie un autre terme. » → « Essayez un autre terme. » ; « Reviens plus tard. » → « Revenez plus tard. » ; « Ajoute les pièces demandées. » → « Ajoutez les pièces demandées. » |
| `src/components/dashboard/DirectorDashboardPreview.tsx` | « Essaie une autre date, classe ou cours. » → « Essayez une autre date, classe ou cours. » |
| `src/components/dashboard/FinancialWorkspaces.tsx` | « Sélectionne un élève et un frais de sa classe. » → « Sélectionnez… » ; « Vérifie l'historique avant de ressaisir. » → « Vérifiez… » |
| `src/components/dashboard/ManagementViews.tsx` | « Tu ne peux pas désactiver ou rétrograder ton propre compte. » → « Vous ne pouvez pas désactiver ou rétrograder votre propre compte. » ; « Vérifie l'adresse et la configuration e-mail. » → « Vérifiez… » ; « Vérifie que la migration de gestion des enseignants est appliquée. » → « Vérifiez… » ; « Sélectionne un fichier CSV ou XLSX de moins de 5 Mo. » → « Sélectionnez… » ; « Utilise le nouveau mot de passe lors de ta prochaine connexion. » → « Utilisez le nouveau mot de passe lors de votre prochaine connexion. » |
| `src/components/dashboard/TeachersManager.tsx` | « Vérifie la date, la matière, la classe et les heures (maximum 24 h). » → « Vérifiez… » |
| `src/components/platform/PlatformAccountsManager.tsx` | « Essaie un autre terme ou retire les filtres. » → « Essayez un autre terme ou retirez les filtres. » |
| `src/components/platform/PlatformEstablishmentsManager.tsx` | « Essaie un autre terme. » → « Essayez un autre terme. » ; « Crée le premier établissement. » → « Créez le premier établissement. » |
| `src/components/platform/PlatformPlansManager.tsx` | « Crée le premier forfait. » → « Créez le premier forfait. » |
| `src/components/schools/AcademicStructureManager.tsx` | « Vérifie les champs saisis. » → « Vérifiez… » ; « Tu n'as pas les droits nécessaires pour cette opération. » → « Vous n'avez pas les droits nécessaires pour cette opération. » ; « Crée le premier cours. » → « Créez… » ; « Crée d'abord une classe. » → « Créez… » ; « Invite son compte depuis Équipe. » → « Invitez son compte depuis Équipe. » |
| `src/components/schools/AccountingWorkspace.tsx` | « Tu n'as pas l'autorisation d'effectuer cette opération. » → « Vous n'avez pas l'autorisation d'effectuer cette opération. » ; « Sélectionne une catégorie valide. » → « Sélectionnez… » ; « Vérifie le nom ou le matricule. » → « Vérifiez… » ; « Sélectionne un élève et ses frais avant d'enregistrer un règlement. » → « Sélectionnez… » ; « Utilise « Nouvelle dépense » pour enregistrer une sortie. » → « Utilisez… » ; « Vérifie les informations et réessaie. » → « Vérifiez les informations et réessayez. » |
| `src/components/schools/AdmissionsWorkspace.tsx` | « Essaie un autre terme de recherche. » → « Essayez un autre terme de recherche. » |
| `src/components/schools/AttendanceWorkspace.tsx` | « Vérifie la date, l'heure, le cours, l'élève et le motif. » → « Vérifiez… » ; « Tu ne peux enregistrer une présence que pour tes propres cours. » → « Vous ne pouvez enregistrer une présence que pour vos propres cours. » ; « Tu n'as pas l'autorisation de saisir les présences. » → « Vous n'avez pas l'autorisation de saisir les présences. » ; « Pointe la première présence du jour. » → « Pointez la première présence du jour. » |
| `src/components/schools/CataloguePublicationAdmin.tsx` | « Crée une première entrée, publiée quand tu le décides. » → « Créez une première entrée, publiée quand vous le décidez. » |
| `src/components/schools/FeeManager.tsx` | « Crée la première grille de frais. » → « Créez la première grille de frais. » |
| `src/components/schools/FeeObligationGeneration.tsx` | « Publie d'abord une grille de frais. » → « Publiez d'abord une grille de frais. » |
| `src/components/schools/QrWorkspace.tsx` | « Essaie un autre nom. » → « Essayez un autre nom. » ; « Ajoute le premier élève. » → « Ajoutez le premier élève. » |
| `src/components/schools/SchoolCreateForm.tsx` | « Vérifie le nom et le slug. » → « Vérifiez le nom et le slug. » |
| `src/components/schools/StudentImport.tsx` | « Sélectionne un fichier CSV de moins de 5 Mo. » → « Sélectionnez… » |
| `src/components/schools/StudentManager.tsx` | « Essaie un autre nom ou retire les filtres. » → « Essayez un autre nom ou retirez les filtres. » ; « Ajoute le premier étudiant de l'établissement. » → « Ajoutez… » |
| `src/components/schools/StudentPortal.tsx` | « Ton compte n'est pas encore associé à un dossier. Contacte la scolarité. » → « Votre compte n'est pas encore associé à un dossier. Contactez la scolarité. » ; « Ton dossier se chargera dès le retour du réseau. » → « Votre dossier se chargera dès le retour du réseau. » |
| `src/components/schools/SubscriptionWorkspace.tsx` | « Choisis une offre ci-dessus pour commencer. » → « Choisissez une offre ci-dessus pour commencer. » |
| `src/components/schools/SupportWorkspace.tsx` | « Crée la première demande de support. » → « Créez la première demande de support. » |
| `src/components/schools/TeachingSessions.tsx` | « Crée d'abord une affectation pour planifier des séances. » → « Créez d'abord une affectation pour planifier des séances. » |
| `src/components/schools/TeamManager.tsx` | « Tu ne peux pas attribuer ce rôle. » → « Vous ne pouvez pas attribuer ce rôle. » ; « Tu ne peux pas modifier ton propre accès ici. » → « Vous ne pouvez pas modifier votre propre accès ici. » ; « Vérifie les champs et réessaie. » → « Vérifiez les champs et réessayez. » ; « Essaie un autre nom ou retire les filtres. » → « Essayez un autre nom ou retirez les filtres. » ; « Invite le premier membre de l'équipe. » → « Invitez le premier membre de l'équipe. » |

## Limites

- Le scanner PWA (`public/scanner/`) et les textes de l'application mobile / de la landing publique n'ont pas été modifiés dans cette passe : ils relèvent d'une relecture distincte à valider avec Patrick avant publication.
- Aucune relecture juridique, pédagogique ou de conformité n'est revendiquée ; uniquement la cohérence de registre et de formulation en français.

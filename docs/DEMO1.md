# Démo — Parité application UNIVIA

**Route :** `/demo/etablissement-1`
**Nature :** la même application, avec des données fictives. Aucun compte réel, aucun appel réseau vers l'API ou Supabase Production.

## Principe

La démo rend les mêmes composants que l'application : `SchoolShell`
(navigation par rôle via `getSchoolNavigation`), `DirectorDashboardLive` /
`RoleDashboardInsights`, et les workspaces réels de
`src/components/schools/` (Comptabilité, Présences, Élèves, Enseignant,
QR, Équipe, Rapports, Support, Admissions, Scolarité, Portail étudiant,
Notifications…) ainsi que le portail candidat.

Les workspaces appellent `/api/*` via `fetch` : en démo, ces appels sont
interceptés localement dans le navigateur et répondus depuis un état
fictif unique partagé entre rôles (`src/lib/demo-app-store.ts` +
`src/lib/demo-app-api.ts`). Aucune requête ne part vers le serveur pour
les données métier, et les images QR sont générées localement.

## Sélecteur de rôle et impact croisé

Le bandeau supérieur permet de changer de rôle : Direction, Scolarité,
Comptabilité, Enseignant, Admissions, Agent de pointage, Étudiant,
Candidat. Chaque rôle ne voit que sa navigation et ses fonctionnalités,
comme dans l'application. L'écran courant est synchronisé avec le hash
(`#comptabilite` n'existe pas : format `#rôle/écran`, par exemple
`#accountant/accounting`).

L'état est partagé : une action d'un rôle impacte la vision des autres.
Exemples : l'étudiant déclare un paiement (boîte d'actions « À traiter »
de son portail), la Comptabilité l'approuve dans sa boîte d'actions, le
portail étudiant et les encaissés comptables augmentent ; la Direction
approuve une remise, la réduction apparaît côté Comptabilité ; le
candidat soumet un dossier, les Admissions le voient et décident, le
candidat est notifié. « Réinitialiser » restaure les données fictives
initiales. L'état vit en mémoire de l'onglet (pas de persistance).

## Différences assumées avec l'application

- Mode pilote désactivé en démo : Scolarité, Notes et Séances sont
  visibles dans la navigation alors qu'ils sont gelés hors navigation
  pendant le pilote.
- Entrées de navigation ajoutées en démo pour des écrans que la
  navigation app n'expose pas encore : Admissions, Vie scolaire,
  Structure LMD, Notifications (et Présences pour l'agent de pointage,
  dont l'outil réel est le scanner).
- La boîte d'actions « À traiter » (`ActionInbox`) est branchée sur le
  moteur de demandes existant (`/action-requests`, #533) ; l'écran
  n'existe pas encore dans l'application connectée.
- Aucune authentification : le sélecteur de rôle est librement
  utilisable par le visiteur. Ce n'est ni une frontière de sécurité ni
  une preuve du backend, des policies RLS ou des migrations.
- Les données sont synthétiques (domaine `.test`) ; la Production
  Supabase n'est jamais utilisée comme bac à sable.

-- UNIVIA — Étudiant et parent en lecture seule (décision Patrick,
-- 2026-12-23, #595 ; matrice actions/réactions §7, trou 2).
-- Migration additive (remplacement de policies uniquement).
-- NON appliquée en Production : application uniquement après
-- autorisation explicite, sauvegarde vérifiée et revue humaine (#130).
--
-- Les routes API refusent déjà toute écriture étudiant/parent ; cette
-- migration ferme aussi l'accès direct PostgREST/RLS, qui permettait
-- à tout compte authentifié d'insérer sa propre demande. Après elle :
--   * un étudiant ou un parent ne peut ni créer, ni décider/annuler
--     une demande, ni écrire dans le journal — consultation seule ;
--   * le personnel ne crée que sous son rôle d'établissement réel ;
--   * le candidat (cas non tranché, trou 8) garde son comportement :
--     ses types, pour une candidature qui lui appartient.
-- Les anciennes demandes étudiant/parent restent lisibles (historique)
-- et traitables par le rôle école destinataire.

begin;

-- Création : personnel sous son rôle tenant réel, ou candidat pour
-- sa propre candidature. Jamais étudiant, jamais parent, et jamais
-- un type historique étudiant/parent, quel que soit le rôle déclaré.
drop policy if exists "action requests insert own" on public.action_requests;
create policy "action requests insert staff or candidate"
  on public.action_requests
  for insert to authenticated
  with check (
    requester_user_id = (select auth.uid())
    and requester_role not in ('student', 'guardian')
    and type not in (
      'attestation', 'certificate', 'absence_justification',
      'payment_declaration', 'grade_contestation', 'option_enrollment',
      'appointment', 'guardian_absence_justification',
      'guardian_payment_declaration', 'outing_authorization',
      'guardian_message'
    )
    and (
      (
        school_id = (select private.current_school_id())
        and (select private.current_school_role()) = requester_role
      )
      or (
        requester_role = 'candidate'
        and type in (
          'application_completion', 'candidate_appointment',
          'application_fee_declaration'
        )
        and exists (
          select 1 from public.applications a
          where a.candidate_id = (select auth.uid())
            and a.school_id = action_requests.school_id
        )
      )
    )
  );

-- Décision/annulation : rôle traitant du tenant (ou admin) ; le
-- demandeur ne peut annuler que s'il est candidat. Un étudiant ou un
-- parent ne modifie rien, même ses anciennes demandes.
drop policy if exists "action requests update handler or requester" on public.action_requests;
create policy "action requests update handler or candidate requester"
  on public.action_requests
  for update to authenticated
  using (
    (
      school_id = (select private.current_school_id())
      and ((select private.current_school_role()) = handler_role
        or (select private.current_school_role()) = 'admin')
    )
    or (
      requester_user_id = (select auth.uid())
      and requester_role = 'candidate'
    )
  )
  with check (
    (
      school_id = (select private.current_school_id())
      and ((select private.current_school_role()) = handler_role
        or (select private.current_school_role()) = 'admin')
    )
    or (
      requester_user_id = (select auth.uid())
      and requester_role = 'candidate'
    )
  );

-- Journal append-only : aucun événement signé étudiant ou parent.
drop policy if exists "action request events insert actor" on public.action_request_events;
create policy "action request events insert non read only actor"
  on public.action_request_events
  for insert to authenticated
  with check (
    actor_user_id = (select auth.uid())
    and actor_role not in ('student', 'guardian')
    and exists (
      select 1 from public.action_requests r
      where r.id = request_id
        and r.school_id = action_request_events.school_id
        and (
          (
            r.school_id = (select private.current_school_id())
            and ((select private.current_school_role()) = r.handler_role
              or (select private.current_school_role()) = r.requester_role
              or (select private.current_school_role()) = 'admin')
          )
          or (
            r.requester_user_id = (select auth.uid())
            and r.requester_role = 'candidate'
            and actor_role = 'candidate'
          )
        )
    )
  );

commit;

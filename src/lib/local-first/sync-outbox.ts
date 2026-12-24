/**
 * Outbox de synchronisation local-first (#595).
 *
 * Le serveur local de l'école écrit d'abord dans sa base SQLite (WAL),
 * puis pousse les opérations vers le cloud via cette outbox :
 * - idempotence par `op_id` généré côté école : rejouer une opération
 *   ne crée jamais de doublon dans la file ; côté cloud, le destinataire
 *   déduplique aussi par `op_id` (contrat du transport) ;
 * - ordre FIFO par séquence croissante ;
 * - reprise avec backoff : une opération qui échoue reste en file,
 *   n'est jamais perdue ni supprimée silencieusement ;
 * - au-delà du nombre maximum de tentatives, l'opération passe en
 *   « dead letter » mais reste conservée : les données de l'école ne
 *   sont jamais abandonnées ;
 * - une opération livrée avec succès est acquittée (retirée de la
 *   file) ; tant qu'elle est en file, elle peut être relivree — le
 *   cloud doit donc rester idempotent par `op_id`.
 */

export type OutboxAction = "insert" | "update" | "delete";

export type OutboxOperation = {
  op_id: string;
  table: string;
  action: OutboxAction;
  row_id: string;
  payload: unknown;
  seq: number;
  enqueued_at: string;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
  dead: boolean;
};

export type OutboxState = {
  ops: OutboxOperation[];
  last_seq: number;
};

export type OutboxDrainResult = {
  delivered: string[];
  retried: string[];
  dead: string[];
};

export function createOutboxState(): OutboxState {
  return { ops: [], last_seq: 0 };
}

/**
 * Enfile une opération de manière idempotente : un `op_id` déjà connu
 * est ignoré (même opération rejouée), sans changer sa séquence.
 */
export function enqueueOutboxOperation(
  state: OutboxState,
  op: {
    op_id: string;
    table: string;
    action: OutboxAction;
    row_id: string;
    payload?: unknown;
  },
  options: { now?: Date } = {}
): { ok: true; operation: OutboxOperation; duplicate: boolean } | { ok: false; reason: "invalid_op" } {
  if (
    typeof op.op_id !== "string" ||
    op.op_id.length < 8 ||
    typeof op.table !== "string" ||
    op.table.length === 0 ||
    typeof op.row_id !== "string" ||
    op.row_id.length === 0 ||
    !["insert", "update", "delete"].includes(op.action)
  ) {
    return { ok: false, reason: "invalid_op" };
  }
  const existing = state.ops.find((candidate) => candidate.op_id === op.op_id);
  if (existing) return { ok: true, operation: existing, duplicate: true };
  const now = (options.now ?? new Date()).toISOString();
  state.last_seq += 1;
  const operation: OutboxOperation = {
    op_id: op.op_id,
    table: op.table,
    action: op.action,
    row_id: op.row_id,
    payload: op.payload ?? null,
    seq: state.last_seq,
    enqueued_at: now,
    attempts: 0,
    next_attempt_at: null,
    last_error: null,
    dead: false,
  };
  state.ops.push(operation);
  state.ops.sort((a, b) => a.seq - b.seq);
  return { ok: true, operation, duplicate: false };
}

/**
 * Livre les opérations prêtes, dans l'ordre FIFO. Une opération
 * livrée est acquittée (retirée de la file). Un échec programme une
 * nouvelle tentative avec backoff ; au maximum d'essais elle devient
 * une dead letter conservée en file pour intervention.
 */
export async function drainOutbox(
  state: OutboxState,
  transport: (op: OutboxOperation) => Promise<void>,
  options: {
    now?: Date;
    maxAttempts?: number;
    backoffMs?: (attempt: number) => number;
  } = {}
): Promise<OutboxDrainResult> {
  const now = options.now ?? new Date();
  const maxAttempts = options.maxAttempts ?? 5;
  const backoffMs = options.backoffMs ?? ((attempt) => Math.min(2 ** attempt, 3600) * 1000);
  const result: OutboxDrainResult = { delivered: [], retried: [], dead: [] };
  const remaining: OutboxOperation[] = [];
  for (const op of state.ops) {
    if (op.dead) {
      remaining.push(op);
      continue;
    }
    if (op.next_attempt_at && new Date(op.next_attempt_at).getTime() > now.getTime()) {
      remaining.push(op);
      continue;
    }
    try {
      await transport(op);
      result.delivered.push(op.op_id);
    } catch (error) {
      op.attempts += 1;
      op.last_error = error instanceof Error ? error.message : "erreur_inconnue";
      if (op.attempts >= maxAttempts) {
        // Dead letter : conservée en file, jamais supprimée.
        op.dead = true;
        result.dead.push(op.op_id);
      } else {
        op.next_attempt_at = new Date(now.getTime() + backoffMs(op.attempts)).toISOString();
        result.retried.push(op.op_id);
      }
      remaining.push(op);
    }
  }
  state.ops = remaining;
  return result;
}

/** Opérations encore en file (retries programmés + dead letters). */
export function pendingOutboxOperations(state: OutboxState): OutboxOperation[] {
  return [...state.ops];
}

/** Dead letters à superviser : jamais perdues, jamais supprimées. */
export function deadLetterOperations(state: OutboxState): OutboxOperation[] {
  return state.ops.filter((op) => op.dead);
}

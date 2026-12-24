/**
 * Planification quotidienne (sync + sauvegarde) dans le processus du service
 * local. Pas de chevauchement, erreurs journalisées par l'appelant, heure
 * locale de l'école. Le directeur peut toujours lancer manuellement.
 */
export function nextDailyRun(now: Date, hour: number, minute = 0): Date {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error("schedule_hour_invalid");
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) throw new Error("schedule_minute_invalid");
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

export class DailyScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private readonly job: () => Promise<void>;
  private readonly options: {
    hour?: number;
    minute?: number;
    onError?: (error: unknown) => void;
    now?: () => Date;
  };

  constructor(
    job: () => Promise<void>,
    options: {
      hour?: number;
      minute?: number;
      onError?: (error: unknown) => void;
      now?: () => Date;
    } = {}
  ) {
    this.job = job;
    this.options = options;
  }

  get isRunning() {
    return this.running;
  }

  nextRunAt(from = this.options.now?.() ?? new Date()): Date {
    return nextDailyRun(from, this.options.hour ?? 18, this.options.minute ?? 0);
  }

  async runNow(): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    try {
      await this.job();
      return true;
    } catch (error) {
      this.options.onError?.(error);
      return false;
    } finally {
      this.running = false;
    }
  }

  start() {
    this.stop();
    const schedule = () => {
      const delay = Math.max(1_000, this.nextRunAt().getTime() - Date.now());
      this.timer = setTimeout(() => {
        void this.runNow().finally(schedule);
      }, Math.min(delay, 2_147_483_647));
      this.timer.unref?.();
    };
    schedule();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

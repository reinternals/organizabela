import { combine, timeToMinutes, toDateKey } from '@/core/dates';
import type { LocalNotificationRequest, NotificationPermission, NotificationProvider, TimerNotificationContent } from '@/domain/providers';
import { isOpen, OPEN_STATUSES } from '@/domain/tasks/taskRules';
import type { NotificationKind, NotificationRecord, Task, User } from '@/domain/types';

import { nowIso, type AppContext } from '../context';
import type { PomodoroNotifier, PomodoroState } from '../timer/pomodoroService';
import type { TaskChangeListener } from '../tasks/taskService';
import { planPomodoroNotifications, POMODORO_ALERT_ID, POMODORO_ONGOING_ID } from './pomodoroNotification';

export interface NotificationSyncResult {
  scheduled: number;
  skippedReason: string | null;
}

/**
 * Avisos de tarefas são agendados somente para os próximos dias: o Android limita a
 * quantidade de alarmes por app (~500). A manutenção diária completa a janela.
 */
export const NOTIFY_HORIZON_DAYS = 7;
/** Teto de avisos de tarefas agendados ao mesmo tempo (folga para revisões e Pomodoro). */
export const MAX_SCHEDULED_TASK_NOTIFICATIONS = 400;

interface SyncContext {
  user: User | null;
  blocked: string | null;
}

/**
 * Notificações locais (spec §6.10).
 * - A falta de permissão NUNCA impede o uso: os métodos não lançam erros.
 * - Cada aviso agendado é registrado na tabela `notifications` (rastreável e cancelável).
 */
export class NotificationService implements TaskChangeListener, PomodoroNotifier {
  private resyncRunning: Promise<void> | null = null;
  private resyncAgain = false;
  /** Assinatura do que está na barra (evita reexibir a mesma notificação do cronômetro). */
  private timerSignature: string | null = null;

  /** Há notificação do Pomodoro exibida por este processo? */
  hasActiveTimerNotification(): boolean {
    return this.timerSignature !== null;
  }

  constructor(
    private readonly ctx: AppContext,
    private readonly provider: NotificationProvider,
  ) {}

  async permission(): Promise<NotificationPermission> {
    try {
      return await this.provider.getPermission();
    } catch (error) {
      this.ctx.logger.warn('Não foi possível verificar a permissão de notificações', { error: String(error) });
      return 'unsupported';
    }
  }

  async requestPermission(): Promise<NotificationPermission> {
    try {
      return await this.provider.requestPermission();
    } catch (error) {
      this.ctx.logger.warn('Pedido de permissão de notificações falhou', { error: String(error) });
      return 'unsupported';
    }
  }

  private async canNotify(user: User | null): Promise<string | null> {
    if (!user) return 'Perfil não configurado.';
    if (!user.preferences.notifications.enabled) return 'Notificações desativadas nas preferências.';
    const permission = await this.permission();
    if (permission !== 'granted') return 'Sem permissão de notificações no aparelho.';
    return null;
  }

  /** Usuária e permissão consultadas UMA vez por lote (evita centenas de chamadas nativas). */
  private async syncContext(): Promise<SyncContext> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    return { user, blocked: await this.canNotify(user) };
  }

  private async scheduleOne(
    user: User,
    kind: NotificationKind,
    request: LocalNotificationRequest,
    taskId: string | null,
    scheduledAt: Date,
  ): Promise<boolean> {
    const now = nowIso(this.ctx);
    const record: NotificationRecord = {
      id: this.ctx.ids(),
      userId: user.id,
      taskId,
      kind,
      channel: 'local',
      scheduledAt: scheduledAt.toISOString(),
      sentAt: null,
      status: 'scheduled',
      message: `${request.title} — ${request.body}`.slice(0, 500),
      externalId: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    try {
      record.externalId = await this.provider.schedule({ ...request, data: { ...request.data, kind } });
    } catch (error) {
      record.status = 'failed';
      record.error = String(error).slice(0, 300);
      this.ctx.logger.warn('Falha ao agendar notificação', { kind, error: String(error) });
    }
    await this.ctx.uow.repos.notifications.insert(record);
    return record.status === 'scheduled';
  }

  private async cancelRecords(records: NotificationRecord[]) {
    for (const r of records) {
      if (r.externalId) {
        try {
          await this.provider.cancel(r.externalId);
        } catch (error) {
          this.ctx.logger.warn('Falha ao cancelar notificação', { error: String(error) });
        }
      }
      await this.ctx.uow.repos.notifications.update({ ...r, status: 'cancelled', updatedAt: nowIso(this.ctx) });
    }
  }

  private horizonEnd(): Date {
    return new Date(this.ctx.clock.now().getTime() + NOTIFY_HORIZON_DAYS * 86_400_000);
  }

  /** Cancela os avisos da tarefa e agenda de novo conforme o estado atual. */
  async syncTask(task: Task, context?: SyncContext): Promise<NotificationSyncResult> {
    try {
      await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledForTask(task.id));
      if (!isOpen(task)) return { scheduled: 0, skippedReason: null };
      const { user, blocked } = context ?? (await this.syncContext());
      if (blocked || !user) return { scheduled: 0, skippedReason: blocked };

      const prefs = user.preferences.notifications;
      const now = this.ctx.clock.now();
      const horizon = this.horizonEnd();
      let count = 0;
      const data = { taskId: task.id };

      if (task.scheduledStart) {
        const start = new Date(task.scheduledStart);
        if (start > horizon) return { scheduled: 0, skippedReason: null }; // entra na janela depois
        const reminderAt = new Date(start.getTime() - prefs.taskReminderMinutesBefore * 60_000);
        if (prefs.taskReminderMinutesBefore > 0 && reminderAt > now) {
          count += Number(
            await this.scheduleOne(user, task.isHabit ? 'habit_reminder' : 'task_reminder', {
              title: task.isHabit ? '🌸 Hora do seu hábito' : '🎀 Lembrete',
              body: `"${task.title}" começa em ${prefs.taskReminderMinutesBefore} min.`,
              trigger: { type: 'date', date: reminderAt },
              data,
            }, task.id, reminderAt),
          );
        }
        if (prefs.taskStart && start > now) {
          count += Number(
            await this.scheduleOne(user, 'task_start', {
              title: '✨ Hora de começar',
              body: `"${task.title}" está marcada para agora.`,
              trigger: { type: 'date', date: start },
              data,
            }, task.id, start),
          );
        }
        if (prefs.taskOverdue && task.scheduledEnd) {
          const end = new Date(task.scheduledEnd);
          if (end > now) {
            count += Number(
              await this.scheduleOne(user, 'task_overdue', {
                title: '💭 Sem pressa',
                body: `"${task.title}" passou do horário. Quer reorganizar?`,
                trigger: { type: 'date', date: end },
                data,
              }, task.id, end),
            );
          }
        }
      } else if (task.isHabit && prefs.habitReminders && task.plannedDate && task.plannedDate >= toDateKey(now)) {
        // Hábito sem horário: lembrete uma hora depois de acordar.
        const at = new Date(combine(task.plannedDate, user.wakeTime).getTime() + 60 * 60_000);
        if (at > now && at <= horizon) {
          count += Number(
            await this.scheduleOne(user, 'habit_reminder', {
              title: '🌸 Seu hábito de hoje',
              body: `Não esqueça: "${task.title}".`,
              trigger: { type: 'date', date: at },
              data,
            }, task.id, at),
          );
        }
      }
      return { scheduled: count, skippedReason: null };
    } catch (error) {
      this.ctx.logger.error('Erro ao sincronizar avisos da tarefa', error);
      return { scheduled: 0, skippedReason: 'Erro ao agendar avisos.' };
    }
  }

  async cancelTask(taskId: string): Promise<void> {
    try {
      await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledForTask(taskId));
    } catch (error) {
      this.ctx.logger.warn('Falha ao cancelar avisos da tarefa', { error: String(error) });
    }
  }

  // TaskChangeListener
  async taskChanged(task: Task) {
    await this.syncTask(task);
  }

  async tasksChanged(tasks: Task[]) {
    const context = await this.syncContext();
    for (const t of tasks) await this.syncTask(t, context);
  }

  async taskRemoved(taskId: string) {
    // Os registros já foram removidos em cascata; cancela no aparelho pelo que ainda estiver agendado.
    await this.cancelTask(taskId);
  }

  /** Revisões diária e semanal recorrentes, conforme preferências. */
  async syncReviews(context?: SyncContext): Promise<NotificationSyncResult> {
    try {
      const { user, blocked } = context ?? (await this.syncContext());
      if (!user) return { scheduled: 0, skippedReason: 'Perfil não configurado.' };
      for (const kind of ['daily_review', 'weekly_review'] as const) {
        await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledByKind(user.id, kind));
      }
      if (blocked) return { scheduled: 0, skippedReason: blocked };
      const prefs = user.preferences.notifications;
      let count = 0;
      const now = this.ctx.clock.now();
      if (prefs.dailyReview.enabled) {
        const m = timeToMinutes(prefs.dailyReview.time);
        const morning = Math.floor(m / 60) < 12;
        count += Number(
          await this.scheduleOne(user, 'daily_review', {
            title: morning ? '🌸 Bom dia!' : '🌙 Revisão do dia',
            body: morning
              ? 'Dê uma olhada no seu dia e comece com calma.'
              : 'Que tal olhar o que você conquistou hoje e preparar amanhã?',
            trigger: { type: 'daily', hour: Math.floor(m / 60), minute: m % 60 },
          }, null, now),
        );
      }
      if (prefs.weeklyReview.enabled) {
        const m = timeToMinutes(prefs.weeklyReview.time);
        count += Number(
          await this.scheduleOne(user, 'weekly_review', {
            title: '📒 Revisão da semana',
            body: 'Hora de celebrar a semana e planejar a próxima com calma.',
            trigger: { type: 'weekly', weekday: prefs.weeklyReview.weekday, hour: Math.floor(m / 60), minute: m % 60 },
          }, null, now),
        );
      }
      return { scheduled: count, skippedReason: null };
    } catch (error) {
      this.ctx.logger.error('Erro ao agendar revisões', error);
      return { scheduled: 0, skippedReason: 'Erro ao agendar revisões.' };
    }
  }

  /** Reagenda tudo (após mudar preferências, conceder permissão ou restaurar backup). */
  async resyncAll(openTasks?: Task[]): Promise<void> {
    const context = await this.syncContext();
    await this.syncReviews(context);
    const tasks = openTasks ?? (await this.openTasks(context.user));
    for (const t of this.withinHorizon(tasks)) await this.syncTask(t, context);
    // Fora da janela: garante que não sobrou nada agendado de antes.
    for (const t of tasks) if (!this.withinHorizon([t]).length) await this.cancelTask(t.id);
  }

  /**
   * Pede um reagendamento completo em segundo plano. Pedidos seguidos são agrupados
   * (no máximo um em execução + um pendente), sem travar a interface.
   */
  requestResync(): Promise<void> {
    if (this.resyncRunning) {
      this.resyncAgain = true;
      return this.resyncRunning;
    }
    const loop = async () => {
      do {
        this.resyncAgain = false;
        try {
          await this.resyncAll();
        } catch (error) {
          this.ctx.logger.warn('Falha ao reagendar avisos', { error: String(error) });
        }
      } while (this.resyncAgain);
    };
    this.resyncRunning = loop().finally(() => {
      this.resyncRunning = null;
    });
    return this.resyncRunning;
  }

  /** Completa a janela de avisos (tarefas que entraram nos próximos dias e ainda não têm aviso). */
  async topUp(): Promise<number> {
    try {
      const context = await this.syncContext();
      if (context.blocked || !context.user) return 0;
      const tasks = this.withinHorizon(await this.openTasks(context.user));
      let count = 0;
      for (const t of tasks) {
        const existing = await this.ctx.uow.repos.notifications.listScheduledForTask(t.id);
        if (existing.length > 0) continue;
        count += (await this.syncTask(t, context)).scheduled;
      }
      return count;
    } catch (error) {
      this.ctx.logger.warn('Falha ao completar avisos', { error: String(error) });
      return 0;
    }
  }

  private async openTasks(user: User | null): Promise<Task[]> {
    if (!user) return [];
    return this.ctx.uow.repos.tasks.find({ userId: user.id, statuses: OPEN_STATUSES });
  }

  /** Tarefas cujo aviso cai na janela, das mais próximas para as mais distantes, até o teto. */
  private withinHorizon(tasks: Task[]): Task[] {
    const now = this.ctx.clock.now();
    const horizon = this.horizonEnd();
    const today = toDateKey(now);
    return tasks
      .filter((t) => {
        if (!isOpen(t)) return false;
        if (t.scheduledStart) {
          const end = new Date(t.scheduledEnd ?? t.scheduledStart);
          return end > now && new Date(t.scheduledStart) <= horizon;
        }
        return t.isHabit && !!t.plannedDate && t.plannedDate >= today && t.plannedDate <= toDateKey(horizon);
      })
      .sort((a, b) => ((a.scheduledStart ?? a.plannedDate ?? '') < (b.scheduledStart ?? b.plannedDate ?? '') ? -1 : 1))
      .slice(0, Math.floor(MAX_SCHEDULED_TASK_NOTIFICATIONS / 3));
  }

  // ------------------------------------------------------------------ Pomodoro

  private async presentTimer(id: string, content: TimerNotificationContent) {
    if (!this.provider.present) return;
    await this.provider.present(id, content);
  }

  private async dismissTimer(id: string) {
    try {
      await this.provider.dismiss?.(id);
    } catch (error) {
      this.ctx.logger.warn('Falha ao remover notificação do Pomodoro', { error: String(error) });
    }
  }

  /**
   * Mantém a notificação do Pomodoro igual ao estado persistido (mesma fonte usada pelo app):
   * cria/atualiza ao iniciar, pausar, retomar e pular; agenda a troca no fim da fase; remove ao
   * encerrar. Identificadores fixos impedem duplicatas. Só depende da permissão do aparelho.
   */
  async pomodoroChanged(state: PomodoroState): Promise<void> {
    try {
      const user = await this.ctx.uow.repos.users.getCurrent();
      if (user) await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledByKind(user.id, 'pomodoro_phase'));
      await this.dismissTimer(POMODORO_ALERT_ID);
      const plan = planPomodoroNotifications(state, this.ctx.clock.now());
      if (!plan.now) {
        await this.dismissTimer(POMODORO_ONGOING_ID);
        this.timerSignature = null;
        return;
      }
      if (!user || (await this.permission()) !== 'granted') return;
      this.timerSignature = JSON.stringify([plan.now, plan.atPhaseEnd?.at, plan.breakEndAlert?.at]);

      await this.presentTimer(POMODORO_ONGOING_ID, plan.now);
      const scheduled: { id: string; content: TimerNotificationContent; at: Date }[] = [];
      if (plan.atPhaseEnd) scheduled.push({ id: POMODORO_ONGOING_ID, ...plan.atPhaseEnd });
      if (plan.breakEndAlert) scheduled.push({ id: POMODORO_ALERT_ID, ...plan.breakEndAlert });
      for (const s of scheduled) {
        if (!this.provider.scheduleAt) {
          // Provider sem notificações substituíveis: ao menos o aviso de fim de fase.
          await this.scheduleOne(user, 'pomodoro_phase', { title: s.content.title, body: s.content.body, trigger: { type: 'date', date: s.at } }, null, s.at);
          continue;
        }
        const now = nowIso(this.ctx);
        const record: NotificationRecord = {
          id: this.ctx.ids(), userId: user.id, taskId: null, kind: 'pomodoro_phase', channel: 'local',
          scheduledAt: s.at.toISOString(), sentAt: null, status: 'scheduled',
          message: `${s.content.title} — ${s.content.body}`.slice(0, 500), externalId: s.id, error: null, createdAt: now, updatedAt: now,
        };
        try {
          await this.provider.scheduleAt(s.id, s.content, s.at);
        } catch (error) {
          record.status = 'failed';
          record.error = String(error).slice(0, 300);
        }
        await this.ctx.uow.repos.notifications.insert(record);
      }
    } catch (error) {
      this.ctx.logger.warn('Falha ao atualizar a notificação do Pomodoro', { error: String(error) });
    }
  }

  /** Cancela todos os avisos agendados no aparelho (ex.: antes de apagar os dados). */
  async cancelAll(): Promise<void> {
    try {
      await this.provider.cancelAll();
      await this.dismissTimer(POMODORO_ONGOING_ID);
      await this.dismissTimer(POMODORO_ALERT_ID);
    } catch (error) {
      this.ctx.logger.warn('Falha ao cancelar notificações', { error: String(error) });
    }
  }

  async recent(limit = 30): Promise<NotificationRecord[]> {
    const user = await this.ctx.uow.repos.users.getCurrent();
    if (!user) return [];
    return this.ctx.uow.repos.notifications.listRecent(user.id, limit);
  }
}

import { combine, timeToMinutes, toDateKey } from '@/core/dates';
import type { PomodoroPhase } from '@/domain/timer/pomodoro';
import { PHASE_LABEL } from '@/domain/timer/pomodoro';
import type { LocalNotificationRequest, NotificationPermission, NotificationProvider } from '@/domain/providers';
import { isOpen } from '@/domain/tasks/taskRules';
import type { NotificationKind, NotificationRecord, Task, User } from '@/domain/types';

import { nowIso, type AppContext } from '../context';
import type { PomodoroPhaseNotifier } from '../timer/pomodoroService';
import type { TaskChangeListener } from '../tasks/taskService';

export interface NotificationSyncResult {
  scheduled: number;
  skippedReason: string | null;
}

/**
 * Notificações locais (spec §6.10).
 * - A falta de permissão NUNCA impede o uso: os métodos não lançam erros.
 * - Cada aviso agendado é registrado na tabela `notifications` (rastreável e cancelável).
 */
export class NotificationService implements TaskChangeListener, PomodoroPhaseNotifier {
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

  /** Cancela os avisos da tarefa e agenda de novo conforme o estado atual. */
  async syncTask(task: Task): Promise<NotificationSyncResult> {
    try {
      await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledForTask(task.id));
      if (!isOpen(task)) return { scheduled: 0, skippedReason: null };
      const user = await this.ctx.uow.repos.users.getCurrent();
      const blocked = await this.canNotify(user);
      if (blocked || !user) return { scheduled: 0, skippedReason: blocked };

      const prefs = user.preferences.notifications;
      const now = this.ctx.clock.now();
      let count = 0;
      const data = { taskId: task.id };

      if (task.scheduledStart) {
        const start = new Date(task.scheduledStart);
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
        if (at > now) {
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

  async taskRemoved(taskId: string) {
    // Os registros já foram removidos em cascata; cancela no aparelho pelo que ainda estiver agendado.
    await this.cancelTask(taskId);
  }

  /** Revisões diária e semanal recorrentes, conforme preferências. */
  async syncReviews(): Promise<NotificationSyncResult> {
    try {
      const user = await this.ctx.uow.repos.users.getCurrent();
      if (!user) return { scheduled: 0, skippedReason: 'Perfil não configurado.' };
      for (const kind of ['daily_review', 'weekly_review'] as const) {
        await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledByKind(user.id, kind));
      }
      const blocked = await this.canNotify(user);
      if (blocked) return { scheduled: 0, skippedReason: blocked };
      const prefs = user.preferences.notifications;
      let count = 0;
      const now = this.ctx.clock.now();
      if (prefs.dailyReview.enabled) {
        const m = timeToMinutes(prefs.dailyReview.time);
        count += Number(
          await this.scheduleOne(user, 'daily_review', {
            title: '🌙 Revisão do dia',
            body: 'Que tal olhar o que você conquistou hoje e preparar amanhã?',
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

  /** Reagenda tudo (após mudar preferências ou conceder permissão). */
  async resyncAll(openTasks: Task[]): Promise<void> {
    await this.syncReviews();
    for (const t of openTasks) await this.syncTask(t);
  }

  // PomodoroPhaseNotifier — o aviso fica registrado no banco para poder ser cancelado mesmo após reiniciar o app.
  async phaseStarted(phase: PomodoroPhase, endsAt: Date, taskTitle: string | null) {
    try {
      await this.phaseCancelled();
      const user = await this.ctx.uow.repos.users.getCurrent();
      if ((await this.canNotify(user)) || !user) return;
      const body =
        phase === 'pomodoro_focus'
          ? `Foco concluído${taskTitle ? ` em "${taskTitle}"` : ''}. Hora de uma pausa!`
          : `${PHASE_LABEL[phase]} terminou. Pronta para o próximo foco?`;
      await this.scheduleOne(user, 'pomodoro_phase', {
        title: '🍅 Pomodoro',
        body,
        trigger: { type: 'date', date: endsAt },
      }, null, endsAt);
    } catch (error) {
      this.ctx.logger.warn('Falha ao agendar aviso do Pomodoro', { error: String(error) });
    }
  }

  async phaseCancelled() {
    try {
      const user = await this.ctx.uow.repos.users.getCurrent();
      if (!user) return;
      await this.cancelRecords(await this.ctx.uow.repos.notifications.listScheduledByKind(user.id, 'pomodoro_phase'));
    } catch (error) {
      this.ctx.logger.warn('Falha ao cancelar aviso do Pomodoro', { error: String(error) });
    }
  }

  /** Cancela todos os avisos agendados no aparelho (ex.: antes de apagar os dados). */
  async cancelAll(): Promise<void> {
    try {
      await this.provider.cancelAll();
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

import type { AppConfig } from '@/core/config/appConfig';
import type { SqlDatabase } from '@/infrastructure/database/SqlDatabase';
import { BackupService } from '@/infrastructure/backup/backupService';
import { SQLiteUnitOfWork } from '@/infrastructure/repositories';
import type { AIProvider, FileTransferProvider, MessagingProvider, NotificationProvider, SyncProvider } from '@/domain/providers';
import type { Clock } from '@/core/clock';
import type { IdGenerator } from '@/core/ids';
import type { Logger } from '@/core/logger';

import { AssistantService } from '@/application/assistant/assistantService';
import type { AppContext } from '@/application/context';
import { DashboardService } from '@/application/dashboard/dashboardService';
import { DataService } from '@/application/data/dataService';
import { DemoDataService } from '@/application/demo/demoDataService';
import { GoalService } from '@/application/goals/goalService';
import { IntegrationService } from '@/application/integrations/integrationService';
import { NotificationService } from '@/application/notifications/notificationService';
import { ProfileService } from '@/application/profile/profileService';
import { DailyReviewService, ReportService } from '@/application/reports/reportService';
import { RoutineService } from '@/application/routines/routineService';
import { TaskService } from '@/application/tasks/taskService';
import { PomodoroService } from '@/application/timer/pomodoroService';
import { TimerService } from '@/application/timer/timerService';

export interface ServiceDeps {
  db: SqlDatabase;
  config: AppConfig;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  notificationProvider: NotificationProvider;
  /** IA externa opcional; null quando desativada. */
  externalAI: AIProvider | null;
  messaging: MessagingProvider;
  /** Fábrica, pois o provider de sync padrão depende dos repositórios. */
  sync: (ctx: AppContext) => SyncProvider;
  /** Exportar/importar arquivos; null em ambientes sem suporte (testes, web). */
  files?: FileTransferProvider | null;
}

export interface Services {
  ctx: AppContext;
  config: AppConfig;
  profile: ProfileService;
  tasks: TaskService;
  timer: TimerService;
  pomodoro: PomodoroService;
  routines: RoutineService;
  goals: GoalService;
  reports: ReportService;
  reviews: DailyReviewService;
  assistant: AssistantService;
  notifications: NotificationService;
  dashboard: DashboardService;
  integrations: IntegrationService;
  backup: BackupService;
  demo: DemoDataService;
  data: DataService;
  /** Provider de notificações ativo (para ouvir ações tocadas na notificação do Pomodoro). */
  notificationProvider: NotificationProvider;
}

/** Raiz de composição (injeção de dependências). Sem efeitos colaterais além de construir objetos. */
export function createServices(deps: ServiceDeps): Services {
  const ctx: AppContext = { uow: new SQLiteUnitOfWork(deps.db), clock: deps.clock, ids: deps.ids, logger: deps.logger };

  const notifications = new NotificationService(ctx, deps.notificationProvider);
  const tasks = new TaskService(ctx);
  tasks.addListener(notifications);
  const timer = new TimerService(ctx);
  const pomodoro = new PomodoroService(ctx, notifications);
  // Concluir/cancelar/arquivar/excluir uma tarefa ou iniciar o cronômetro manual pode encerrar o
  // Pomodoro: a notificação do cronômetro acompanha.
  timer.onPomodoroInterrupted(() => pomodoro.refreshNotification());
  const refreshPomodoro = async () => {
    if (notifications.hasActiveTimerNotification()) await pomodoro.refreshNotification();
  };
  tasks.addListener({ taskChanged: refreshPomodoro, taskRemoved: refreshPomodoro });
  const routines = new RoutineService(ctx, tasks);
  const goals = new GoalService(ctx, tasks);
  const assistant = new AssistantService(ctx, goals, deps.externalAI);
  assistant.setTaskListener(notifications);
  const backup = new BackupService(deps.db);

  return {
    ctx,
    config: deps.config,
    profile: new ProfileService(ctx),
    tasks,
    timer,
    pomodoro,
    routines,
    goals,
    reports: new ReportService(ctx, goals, tasks),
    reviews: new DailyReviewService(ctx),
    assistant,
    notifications,
    dashboard: new DashboardService(ctx, tasks, routines, timer, assistant),
    integrations: new IntegrationService(ctx, deps.config, deps.sync(ctx), deps.messaging, () => assistant.externalStatus()),
    backup,
    demo: new DemoDataService(ctx, tasks, routines, goals),
    data: new DataService(ctx, backup, deps.files ?? null),
    notificationProvider: deps.notificationProvider,
  };
}

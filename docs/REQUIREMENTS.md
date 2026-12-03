# Requisitos — rastreabilidade

Especificação completa: [claude.md](../claude.md). Esta tabela liga cada requisito à implementação
e à evidência (teste). Status: ✅ implementado e testado · 🟡 parcial · ⏳ pendente.

## §3 Funcionamento independente de integrações

| Requisito | Status | Onde | Evidência |
|---|---|---|---|
| Executar sem credenciais/internet | ✅ | `core/config/appConfig.ts`, `bootstrap/providerFactory.ts` | `resilience.test.ts` (1–5, 10), `domain-rules.test.ts` (configuração) |
| Modos local / hybrid / production | ✅ | `appConfig.ts` | `domain-rules.test.ts` |
| Config centralizada e validada + `.env.example` | ✅ | `appConfig.ts`, `.env.example` | idem |
| Contratos (repositórios e providers) | ✅ | `domain/ports.ts`, `domain/providers.ts` | todos os testes de integração |
| Falha do Supabase/IA/Telegram não derruba o app | ✅ | `AssistantService` (timeout + fallback), `IntegrationService` | `resilience.test.ts`, `assistant.test.ts` |
| Sem internet: tudo local; sincronização pendente | ✅ | `sync_outbox` + gatilhos | `resilience.test.ts` (11) |

## §6 Funcionais

| Requisito | Status | Onde | Evidência |
|---|---|---|---|
| 6.1 Perfil local, horários, dias, categorias, horários fixos, lembretes | ✅ | `ProfileService`, `app/onboarding.tsx`, `app/settings/*` | `tasks-routines-goals.test.ts` (Perfil), `screens.test.tsx` |
| 6.2 Dashboard (saudação, progresso, pendentes, próximos, ativa, tempo, sugestões, atalho) | ✅ | `DashboardService`, `app/(tabs)/index.tsx` | `screens.test.tsx` |
| 6.3 Rotina diária/semanal, recorrência, fixos, agenda dia/semana, conflitos, descanso/refeições | ✅ | `RoutineService`, `domain/schedule`, `app/(tabs)/rotina.tsx`, `app/routine/*` | `tasks-routines-goals.test.ts` (Rotina) |
| 6.3 Fixos não alterados por sugestões | ✅ | `validator.ts`, `planner.ts` | `assistant.test.ts` |
| 6.4 Tarefa com todos os campos e 5 status | ✅ | `domain/types.ts`, `taskRules.ts`, `TaskService` | `domain-rules.test.ts`, `tasks-routines-goals.test.ts` |
| 6.4 Não concluídas: **arquivadas ao fim do dia** (pedido v1.2, substitui o carry-over); sem conclusão automática; histórico preservado; restauração manual | ✅ | `TaskService.archiveExpired`, `restoreArchived`, `task/archived` | `improvements.test.ts` |
| v1.2 Navegação livre para semanas futuras (sem depender de concluir) | ✅ | `TaskService.ensureOccurrencesThrough`, `task_series` | `improvements.test.ts` |
| v1.2 Metas: pesquisa e lista completa ao vincular; numeração "k/N" das ocorrências | ✅ | `GoalService.listLinkCandidates`, `occurrencePosition`, `LinkTaskPicker` | `improvements.test.ts`, `ui/improvements.test.tsx` |
| v1.2 Relatórios: cards de concluídas/pendentes abrem a lista exata | ✅ | `Report.completedTasks/pendingTasks`, `report/tasks` | ambos |
| v1.2 Pomodoro na barra de notificações com pausar/retomar | ✅ (ver limitação D17) | `pomodoroNotification.ts`, `backgroundActions.ts` | `improvements.test.ts` |
| v1.2 Personalização de cores com prévia, contraste e restauração | ✅ | `settings/appearance`, `useColors` | ambos |
| v1.2 Barra inferior acima da navegação do Android; toggle de lembretes imediato; rótulos sem corte | ✅ | `tabBarMetrics`, `settings/index`, `Button` | `ui/improvements.test.tsx` |
| 6.4 Recorrência | ✅ | `recurrence.ts`, `TaskService.createNextOccurrence` | `dates-recurrence.test.ts`, `tasks-routines-goals.test.ts` |
| 6.5 Cronômetro: iniciar/pausar/retomar/encerrar/histórico/acumulado | ✅ | `TimerService`, `sessionOps.ts` | `timer.test.ts` |
| 6.5 Planejado, sessão atual, total, restante | ✅ | `timeMath.ts`, `app/task/[id].tsx`, `app/(tabs)/foco.tsx` | `timer.test.ts`, `domain-rules.test.ts` |
| 6.5 Uma sessão ativa; trocar pausa a anterior | ✅ | índice único + `TimerService.start` | `migrations.test.ts`, `timer.test.ts` |
| 6.5 Tempo por timestamps; sobrevive a fechamento/reinício | ✅ | `time_session_segments` | `resilience.test.ts` (8–9) |
| 6.6 Pomodoro 25/5/15, personalizável, pausas não contam | ✅ | `pomodoro.ts`, `PomodoroService` | `pomodoro.test.ts` |
| 6.7 Motor local: atrasos, conflitos, excesso, subestimadas, períodos livres, reagendamento, redistribuição, fixos, objetivos parados | ✅ | `planner.ts` | `assistant.test.ts` |
| 6.7 Sugestão com título, explicação, motivo, afetadas, horários, impacto | ✅ | `Suggestion`, `SuggestionCard` | `assistant.test.ts` |
| 6.7 Aceitar / rejeitar / editar / adiar | ✅ | `AssistantService`, `app/assistant.tsx` | `assistant.test.ts` |
| 6.7 IA nunca altera sem aprovação; não inventa horários; validação determinística | ✅ | `validator.ts` | `assistant.test.ts` (IA externa) |
| 6.8 Objetivos, categorias, prazo, etapas, vínculo de tarefas, progresso | ✅ | `GoalService`, `goalProgress.ts`, `app/goal/*` | `tasks-routines-goals.test.ts`, `domain-rules.test.ts`, `screens.test.tsx` |
| 6.9 Relatórios diário/semanal/mensal, planejado x realizado, por categoria, objetivos, hábitos | ✅ | `reports.ts`, `ReportService`, `app/(tabs)/relatorios.tsx` | `domain-rules.test.ts`, `tasks-routines-goals.test.ts` |
| 6.10 Notificações locais (lembrete, início, atraso, hábito, revisão diária/semanal) | ✅ | `NotificationService`, `ExpoNotificationProvider` | `resilience.test.ts` |
| 6.10 Sem permissão não impede o uso | ✅ | idem | `resilience.test.ts` (6) |
| 6.10 Push opcional | ⏳ | — | requer development build + backend |
| 6.11 Telegram opcional, mock quando sem token | 🟡 | `TelegramMessagingProvider`, `MockMessagingProvider` | `resilience.test.ts`; proxy de backend e envio agendado de resumo pendentes |
| 6.12 WhatsApp: arquitetura preparada, sem simulação | ✅ | `WhatsAppMessagingProvider` | `resilience.test.ts` |

## §7 Visual · §8 Banco · §9 Segurança

| Requisito | Status | Onde |
|---|---|---|
| Identidade pastel/kawaii, tokens, componentes reutilizáveis | ✅ | `presentation/theme/tokens.ts`, `presentation/components/ui` ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)) |
| Barra inferior com 5 áreas + telas adicionais | ✅ | `app/(tabs)`, `app/*` |
| Estados de carregamento, vazio, erro e sucesso | ✅ | `components/ui/states.tsx` (testado em `screens.test.tsx`) |
| Ilustrações próprias | 🟡 | ícones e ornamentos discretos; ilustrações autorais pendentes |
| 14 tabelas, UUIDs, FKs, índices, constraints, migrations, versionamento | ✅ | [DATABASE.md](DATABASE.md), `migrations.test.ts` |
| Separação por usuária, validação de entrada, logs sem dados sensíveis | ✅ | `user_id` em todas as tabelas, Zod, `core/logger.ts` (`redact`) |
| RLS no Supabase | ✅ (preparado) | `supabase/migrations/*.sql` |
| Backup, restauração, exportação, exclusão | ✅ | `BackupService`, `DataService`, Configurações (`resilience.test.ts`) |
| Armazenamento seguro de tokens | 🟡 | `expo-secure-store` instalado; sem tokens no modo local |
| Enviar à IA apenas o contexto necessário | ✅ | `buildPlanningContext` (`assistant.test.ts`) |

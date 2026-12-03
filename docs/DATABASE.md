# Banco de dados

SQLite local é o banco principal (spec §8). Esquema em
`src/infrastructure/database/migrations/001_initial.ts`; espelho remoto opcional em
`supabase/migrations/20261201000000_initial_schema.sql` (PostgreSQL com RLS).

## Convenções

| Tipo | Formato |
|---|---|
| IDs | UUID v4 (`TEXT`) — `expo-crypto` no app, `node:crypto` nos testes |
| Instantes | ISO-8601 UTC (`TEXT`, `Date#toISOString`) — ordenáveis como texto |
| Dias | `YYYY-MM-DD` (dia civil local) |
| Horários | `HH:mm` |
| Booleanos | `INTEGER` 0/1 com `CHECK` |
| JSON | `TEXT` (`preferences`, `recurrence_rule`, `configuration`, `proposed_changes`…) |

Cada conexão roda `PRAGMA foreign_keys = ON` e `PRAGMA journal_mode = WAL`.

## Tabelas (14 da spec + 4 de suporte)

`users`, `categories`, `routines`, `routine_items`, `tasks`, `time_sessions`, `task_history`, `goals`,
`goal_steps`, `goal_step_tasks`, `notifications`, `integrations`, `ai_suggestions`, `daily_reviews`
+ `time_session_segments`, `task_series`, `sync_outbox`, `schema_migrations`.

### Extensões em relação à spec (e por quê)

| Tabela | Campo / tabela | Motivo |
|---|---|---|
| `users` | `onboarding_completed`, `updated_at` | controlar o fluxo inicial; auditoria |
| `tasks` | `planned_date` | a spec pede "data planejada" independente de horário |
| `tasks` | `series_id`, `is_habit` | agrupar ocorrências recorrentes; relatório de hábitos |
| `tasks` | `archived_at` (v2) | arquivamento automático quando o dia termina sem conclusão (status preservado) |
| `tasks` | `occurrence_date`, `occurrence_index` (v2) | dia original e posição da ocorrência na série ("k/N"), estáveis ao reagendar |
| `task_series` | nova (v2) | âncora da regra e "gerado até" de cada série: gera sem duplicar e sem recriar excluídas |
| `routine_items` | `title`, `kind`, `category_id`, `created_at`, `updated_at` | itens como "Almoço" não são tarefas; `task_id` continua opcional |
| `time_sessions` | `user_id`, `status`, `planned_seconds`, `pomodoro_cycle`, `created_at`, `updated_at` | regra de sessão única por usuária; Pomodoro persistido |
| `time_session_segments` | nova | trechos contínuos: tempo exato e relatórios por dia sem contar pausas |
| `notifications` | `kind`, `external_id`, `error`, `updated_at` | tipo do aviso; cancelar no aparelho; diagnóstico |
| `ai_suggestions` | `reason`, `impact`, `affected_task_ids`, `source`, `fingerprint`, `snoozed_until`, `decided_at` | requisitos de §6.7 (motivo, impacto, adiar, sem duplicatas) |
| `goals`, `goal_steps` | `completed_at`, `created_at`, `updated_at` | evolução e "objetivo sem progresso" |
| `daily_reviews` | `updated_at` | revisão editável |
| `sync_outbox` | nova | fila de sincronização alimentada por gatilhos |

## Integridade

- Chaves estrangeiras com `ON DELETE CASCADE` (filhos) ou `SET NULL` (referências opcionais, ex.:
  categoria de uma tarefa).
- `CHECK`s de domínio: enums de status/prioridade, limites de texto, `completed_at` coerente com o
  status, `scheduled_end > scheduled_start`, `end_time > start_time`, humor 1–5.
- `ux_time_sessions_one_running`: no máximo uma sessão em execução por usuária.
- `ux_time_sessions_one_open_per_task`: no máximo uma sessão aberta por tarefa.
- `ux_segments_one_open`: no máximo um trecho aberto por sessão.
- Validação de entrada (Zod) acontece antes, no domínio; o banco é a última barreira.

## Migrations e versionamento

- `runMigrations` cria `schema_migrations`, aplica pendentes em ordem, **cada uma em sua transação**
  (falhou → nada fica pela metade). Versões duplicadas são rejeitadas.
- Nunca altere uma migration publicada: crie `002_...ts` e registre em `migrations/index.ts`.
- Backups guardam `schemaVersion`; restaurar backup de versão mais nova é recusado.
- **002_archive_series** (v2): só `ALTER TABLE ... ADD COLUMN`, nova tabela e índices; preenche
  `occurrence_date`/`occurrence_index` e cria `task_series` para as séries existentes
  (`repairSeriesData`). A mesma reparação roda ao restaurar backups da v1.

## Histórico preservado

Reagendar, editar, mudar status, registrar tempo e aplicar sugestões geram eventos em
`task_history` com valor antigo/novo. Excluir uma tarefa é a única ação que remove histórico
(confirmada na interface, que sugere "Cancelar" como alternativa).

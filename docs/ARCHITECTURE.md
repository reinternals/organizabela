# Arquitetura

## Visão geral

Arquitetura em camadas, **standalone-first** (spec §3 e §5): toda capacidade essencial tem
implementação local; integrações externas entram como adaptadores opcionais atrás de interfaces.

```
src/
  app/              Presentation — rotas do Expo Router (telas finas)
  presentation/     Presentation — design system, componentes, hooks, AppProvider
  application/      Application — casos de uso / serviços (orquestração, transações)
  domain/           Domain — entidades, regras puras, contratos (ports/providers)
  infrastructure/   Infrastructure — SQLite, repositórios, providers concretos
  bootstrap/        Raiz de composição (injeção de dependências)
  core/             Utilitários transversais: datas, relógio, erros, logger, config
supabase/           Esquema remoto opcional (PostgreSQL + RLS)
tests/              unit · integration · resilience · ui
```

### Regras de dependência

- `domain` não importa nada de outras camadas (nem React, nem Expo).
- `application` depende de `domain` (interfaces) e `core`; nunca de bibliotecas de infraestrutura.
- `infrastructure` implementa as interfaces de `domain`.
- `bootstrap/services.ts` é o **único** lugar que junta tudo (`createServices`). É usado pelo app
  (`presentation/AppProvider.tsx`) **e** pelos testes (`tests/support/fakes.ts`), garantindo que os
  testes exercitem a mesma composição do aparelho.
- Telas acessam dados apenas via `useQuery`/`useMutation` → serviços. Nenhuma tela importa
  `expo-sqlite`, Supabase, IA ou bibliotecas de arquivo (spec §3.4/§5).

## Fluxo de dados

```
Tela ──useQuery/useMutation──▶ Serviço (application) ──UnitOfWork──▶ Repositórios SQLite ──▶ SQLite
  ▲                                   │
  └──── bump(dataVersion) ◀───────────┘  (toda escrita bem-sucedida invalida as telas visíveis)
```

- **Fonte da verdade**: o SQLite. Não há cache paralelo; `useDataVersion` (Zustand) só sinaliza
  "recarregue". Telas recarregam ao ganhar foco e quando o app volta ao primeiro plano.
- **Transações**: `UnitOfWork.run(fn)` executa `fn` com repositórios ligados à transação.
  `SerializedDatabase` serializa o acesso com um mutex e usa `BEGIN IMMEDIATE` na **mesma**
  conexão (o `withExclusiveTransactionAsync` do expo-sqlite abre outra conexão e perderia
  `PRAGMA foreign_keys`). **Dentro de `run`, use somente os repositórios recebidos** — usar
  `uow.repos` ou aninhar `run` causa deadlock.

## Banco: dois drivers, um código

`SqlDriver` tem duas implementações: `expoSqliteDriver` (aparelho) e `tests/support/nodeSqliteDatabase`
(`node:sqlite`, mesmo motor SQLite). Migrations, constraints, gatilhos e repositórios são testados
com SQL real, não com mocks.

## Tempo: timestamps persistidos

O cronômetro nunca depende de `setInterval` (spec §6.5):

- `time_sessions` guarda o estado da sessão (`running` / `paused` / `ended`) e o total já fechado.
- `time_session_segments` guarda cada trecho contínuo (`started_at`, `ended_at`). Pausar fecha o
  trecho; retomar abre outro.
- Tempo atual = soma dos trechos fechados + (agora − início do trecho aberto). Funciona com app
  fechado, tela bloqueada, reinício do aparelho e sem internet.
- Índice único parcial garante **uma sessão em execução por usuária** no próprio banco.
- O Pomodoro usa as mesmas sessões (`pomodoro_focus` / `*_break`). Ao ler o estado, `settle()`
  encerra fases vencidas no **instante exato** do término e encadeia foco → pausa, mesmo que o
  app estivesse fechado. Pausas não contam como trabalho.

## Assistente

1. `AssistantService` monta um `PlannerInput` (tarefas abertas e do horizonte de 7 dias, rotina,
   histórico de estimativas, objetivos).
2. `LocalPlanner` (domínio, determinístico) gera rascunhos: conflitos, atrasos, tarefas importantes
   sem dia, sobrecarga/redistribuição semanal, estimativas subestimadas, objetivos parados.
3. Se a IA externa estiver habilitada, recebe um **contexto mínimo** (`buildPlanningContext`: sem
   nome, descrições ou histórico) e devolve rascunhos — com timeout e fallback silencioso.
4. **Todo** rascunho passa por `validateChanges` (sem tarefas fixas, sem passado, dentro da janela do
   dia, sem sobreposição com rotina/tarefas/outras mudanças). Inválidos são descartados.
5. Nada é aplicado sem aceitar/editar. Ao aceitar, as mudanças são revalidadas contra o estado atual
   e aplicadas em uma transação, com `suggestion_applied` no histórico de cada tarefa.

## Integrações e modos

`core/config/appConfig.ts` valida `EXPO_PUBLIC_*` (modo `local` | `hybrid` | `production` + flags).
Configuração inválida cai para o modo local com avisos — nunca impede a inicialização.
`bootstrap/providerFactory.ts` escolhe implementações: `ExternalAIProvider` ou nenhum,
`TelegramMessagingProvider` ou `MockMessagingProvider`, `NoopSyncProvider`. Segredos ficam no backend.

## Notificações

`NotificationService` (application) usa a porta `NotificationProvider`
(`ExpoNotificationProvider` no aparelho, `NoopNotificationProvider` na web). Ele escuta mudanças de
tarefas (`TaskChangeListener`) e reagenda avisos; registra cada aviso na tabela `notifications`.
Sem permissão ou com falha, apenas registra e segue — nunca lança erro para a tela.

- **Janela de avisos:** só tarefas dos próximos 7 dias recebem avisos (o Android limita os alarmes por
  app); a manutenção diária (`topUp`) completa a janela. Reagendamentos completos rodam em segundo
  plano e são agrupados (`requestResync`): a interface nunca espera por eles.
- **Pomodoro:** `PomodoroService` avisa `NotificationService.pomodoroChanged(state)` após cada
  mudança; o plano (`planPomodoroNotifications`) é puro e testado. Ações da notificação chegam pelo
  listener (app aberto) ou pela tarefa em segundo plano `organizabela-pomodoro-action`
  (`src/infrastructure/notifications/backgroundActions.ts`, carregada por `index.ts`), que usa a
  mesma instância de serviços (`getAppServices`).

## Manutenção diária de tarefas

`TaskService.runMaintenance()` arquiva o que venceu e gera ocorrências até 28 dias à frente. Roda ao
abrir o app, ao voltar ao primeiro plano e a cada minuto com o app aberto (`AppProvider`). Agenda,
relatórios e listas também geram sob demanda (`OccurrenceProvider`) o período que exibem.

## Sincronização (preparada)

Gatilhos SQLite gravam cada insert/update/delete das tabelas sincronizáveis em `sync_outbox`.
Assim, alterações feitas offline já ficam enfileiradas para um `SyncProvider` futuro (Supabase).

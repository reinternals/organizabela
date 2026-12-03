# Testes

**Princípio:** regras de negócio e persistência são testadas com **SQLite real** (`node:sqlite`, o
mesmo motor do aparelho) e com a **mesma composição de serviços** do app (`createServices`). Mocks de
tela não substituem testes de persistência (spec §12).

## Projetos Jest (`jest.config.js`)

| Projeto | Ambiente | Pastas | Comando |
|---|---|---|---|
| `unit` | Node puro + Babel do Expo | `tests/unit`, `tests/integration`, `tests/resilience` | `npm run test:unit` |
| `ui` | preset `jest-expo` + Testing Library v14 + `expo-router/testing-library` | `tests/ui` | `npm run test:ui` |

Fuso fixo dos testes: `America/Sao_Paulo` (`tests/support/setupEnv.js`). O relógio é um
`ManualClock` (`core/clock.ts`) controlado pelos testes — avançar 25 minutos é instantâneo.

```bash
npm test                                   # tudo
npx jest tests/integration/pomodoro.test.ts
npx jest -t "pausas não contam"            # por nome
npx jest --selectProjects unit --watch
```

## Suítes

| Arquivo | Cobre |
|---|---|
| `unit/dates-recurrence.test.ts` | datas locais, formatação, recorrência diária/semanal/quinzenal/mensal, data final |
| `unit/domain-rules.test.ts` | validação de tarefas, transições, atraso, cálculo de tempo, Pomodoro, progresso de objetivos, agenda/intervalos livres, relatórios, configuração/modos, preferências |
| `integration/migrations.test.ts` | esquema, FKs, CHECKs, sessão única, gatilhos de outbox, rollback de migration |
| `integration/timer.test.ts` | cronômetro: pausas não contam, troca de tarefa, idempotência, encerrar ≠ concluir, relógio retrocedido |
| `integration/pomodoro.test.ts` | foco→pausa automática com app fechado, ciclos, pausa longa, pausar/retomar, pular/parar, aviso de fase, convivência com cronômetro |
| `integration/tasks-routines-goals.test.ts` | CRUD, histórico, carry-over, sem conclusão automática, recorrência, agenda/conflitos, objetivos, relatórios, revisão, onboarding, preferências |
| `integration/assistant.test.ts` | atrasos, fixos intocados, conflitos, sobrecarga, estimativas, objetivos parados, rejeitar/adiar, editar com revalidação, IA externa inválida descartada, contexto mínimo, falha da IA |
| `resilience/resilience.test.ts` | cenários 1–12 da spec: sem internet/Supabase/IA/Telegram/WhatsApp, integrações inalcançáveis, sem permissão, falha do provider, banco vazio, app fechado/reinício (arquivo SQLite real), persistência, outbox offline, backup/restauração |
| `integration/improvements.test.ts` | v1.2: arquivamento (fim do dia, após meia-noite, cronômetro rodando, idempotência, histórico, restauração), recorrência após arquivar, semanas futuras com pendências, sem duplicar/recriar, editar "às próximas", busca e vínculo nas metas, numeração k/N (inclusive após reiniciar), relatórios = listas, notificação do Pomodoro (criar, pausar/retomar pela ação, segundo plano, remover), aparência (persistência, contraste), lembretes (gravação imediata, reagendamento agrupado, janela de 7 dias), migração v1→v2, backup v1 |
| `ui/improvements.test.tsx` | barra inferior com insets, cards de relatório clicáveis, busca/numeração ao vincular, título longo sem estourar, toggle imediato e persistente, rótulos de "Seus dados" com quebra, aparência aplicada/restaurada/bloqueada por contraste |
| `ui/screens.test.tsx` | Início (saudação, vazio, concluir persiste), Onboarding (validação/navegação), formulário de tarefa (erro do domínio + criação), Metas (vazio e progresso), estado de erro amigável |

## Verificações além dos testes

- `npm run typecheck` e `npm run lint` (0 erros; 1 aviso conhecido do React Compiler com `react-hook-form`).
- `npx expo export --platform android` — garante que o bundle Hermes é gerado.
- `npx expo-doctor` — compatibilidade de dependências com o SDK 58.

## Ainda não coberto automaticamente

- Teste em aparelho/emulador real (exige Expo Go ou Android SDK): checklist manual em
  [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md#checklist-de-teste-no-aparelho).
- Disparo efetivo de notificações pelo sistema operacional (o provider Expo é fino; a lógica de
  agendamento/cancelamento é testada com um provider em memória).
- Sincronização com Supabase (ainda não implementada).

## Gotchas

- No Windows, o Jest precisa do **Visual C++ Redistributable** (o `unrs-resolver` é nativo). Sem ele,
  o erro aparece como "Module ... in the testRunner option was not found".
- Testing Library v14: `fireEvent` e `render` são assíncronos — sempre `await`.
- Feche bancos de arquivo antes de apagar pastas temporárias no Windows (`closeTestDatabases`).

# Plano de desenvolvimento

Status em 2026-12-01. Evidências: `npm run check` → typecheck ok, lint 0 erros, **92 testes passando**
(9 suítes), bundle Android gerado com `npx expo export --platform android`.

| Fase | Status | Critério de aceitação | Evidência |
|---|---|---|---|
| 0 — Auditoria e planejamento | ✅ | ambiente verificado, arquitetura e riscos definidos | [DECISIONS.md](DECISIONS.md), [ARCHITECTURE.md](ARCHITECTURE.md) |
| 1 — Fundação | ✅ | app inicia sem integração externa | `AppProvider` + config local; `resilience.test.ts` |
| 2 — Interface | ✅ | navegação funcional, telas com dados reais | 5 abas + 11 telas; `screens.test.tsx` |
| 3 — Rotina e tarefas | ✅ | tarefas sobrevivem ao encerramento | `resilience.test.ts` (persistência em arquivo) |
| 4 — Cronômetro | ✅ | tempo correto após suspensão/encerramento | `timer.test.ts`, `pomodoro.test.ts`, `resilience.test.ts` (8–9) |
| 5 — Objetivos e relatórios | ✅ | indicadores com dados reais | `tasks-routines-goals.test.ts` |
| 6 — Notificações | ✅ | funciona sem permissão | `resilience.test.ts` (6) |
| 7 — Assistente | ✅ | sugestões úteis sem API externa | `assistant.test.ts` |
| 8 — Integrações | 🟡 | remover credenciais não quebra o app | ✅ critério atendido; implementações remotas pendentes (abaixo) |
| 9 — Qualidade e lançamento | 🟡 | testes, docs, build | ✅ testes/docs/bundle; ⏳ teste em aparelho e APK |

## Pendências (próximos passos, em ordem sugerida)

1. **Testar no aparelho** (Expo Go, Android) com o checklist abaixo e gerar o APK
   (`npx eas-cli@latest build -p android --profile preview`). Este ambiente não tem Android SDK nem
   aparelho conectado, então a validação foi feita por testes e pela geração do bundle.
2. **Supabase (Fase 8):** `SupabaseSyncProvider` (push da `sync_outbox`, pull, conflitos por
   `updated_at`), autenticação remota opcional e vínculo do perfil local à conta.
3. **Edge Functions:** `assistant` (proxy de IA, provedor a definir) e `telegram` (Bot API) com
   secrets no Supabase; resumo diário agendado pelo Telegram.
4. **Push e monitoramento de erros** para o modo `production` (development build).
5. **Ilustrações autorais** pequenas (estrelas, laços, corações) e microanimações.
6. Melhorias de UX: arrastar para reordenar etapas, busca de tarefas na interface, gráfico de
   tendência mensal.

## Checklist de teste no aparelho

- [ ] Primeiro uso: onboarding completo, pedido de permissão de notificação (aceitar e negar).
- [ ] Criar tarefa com horário daqui a 15 min → lembrete chega 10 min antes e no início.
- [ ] Iniciar cronômetro, bloquear a tela 5 min, desbloquear → tempo correto.
- [ ] Fechar o app à força com cronômetro rodando, reabrir → tempo correto, sessão continua.
- [ ] Reiniciar o aparelho com cronômetro rodando → tempo correto.
- [ ] Pomodoro: notificação ao fim do foco com o app em segundo plano; pausa começa sozinha.
- [ ] Pomodoro (APK, não Expo Go): notificação fixa na barra; "Pausar" e "Retomar" com o app fechado
      e conferir que o app abre no mesmo estado; "Encerrar" remove a notificação.
- [ ] Barra inferior acima dos botões do Android (navegação por 3 botões e por gestos).
- [ ] Arquivamento: deixar uma tarefa pendente, esperar o fim do dia (horário de encerramento) e
      conferir em Rotina › Arquivadas; restaurar para hoje.
- [ ] Aparência: trocar cores, fechar e abrir o app, restaurar a paleta original.
- [ ] Modo avião: todas as abas funcionam; nenhuma tela de erro.
- [ ] Assistente: com tarefas atrasadas, gerar → aceitar → agenda atualizada; editar horário para um
      ocupado → mensagem de conflito.
- [ ] Exportar backup (compartilhar), apagar tudo, restaurar → dados de volta.
- [ ] Fonte do sistema ampliada e TalkBack: rótulos legíveis e navegação possível.

# Integrações opcionais

Nenhuma integração é necessária para usar o app. Cada uma tem uma implementação local/noop e só é
ativada quando **(1)** o modo não é `local`, **(2)** a flag está ligada e **(3)** os parâmetros
públicos são válidos (`src/core/config/appConfig.ts`). Problemas de configuração viram avisos em
Configurações → Integrações — o app nunca deixa de iniciar.

## Segredos: regra de ouro

Variáveis `EXPO_PUBLIC_*` são **embutidas no APK** e podem ser lidas por qualquer pessoa. Por isso o
app só conhece **URLs de proxy** e a **anon key** do Supabase (pública por design, protegida por RLS).
Chaves de IA, token do bot do Telegram e `service_role` ficam **somente** no backend (secrets das
Edge Functions do Supabase).

## Variáveis (`.env`, a partir de `.env.example`)

| Variável | Valores | Efeito |
|---|---|---|
| `EXPO_PUBLIC_APP_MODE` | `local` (padrão) · `hybrid` · `production` | `local` ignora todas as flags |
| `EXPO_PUBLIC_ENABLE_SUPABASE` + `EXPO_PUBLIC_SUPABASE_URL` + `EXPO_PUBLIC_SUPABASE_ANON_KEY` | | sincronização (planejada) |
| `EXPO_PUBLIC_ENABLE_EXTERNAL_AI` + `EXPO_PUBLIC_AI_PROXY_URL` | | IA externa complementar |
| `EXPO_PUBLIC_ENABLE_TELEGRAM` + `EXPO_PUBLIC_TELEGRAM_PROXY_URL` | | mensagens via Telegram |
| `EXPO_PUBLIC_ENABLE_WHATSAPP` | | ignorada (não implementada) |

O Expo só carrega `.env`, `.env.local`, `.env.development(.local)` e `.env.production(.local)`.
Reinicie com `npx expo start --clear` após mudar variáveis.

## IA externa

- Provider: `ExternalAIProvider` (`src/infrastructure/ai/externalAIProvider.ts`).
- Contrato do proxy: `POST { context: PlanningContext }` → `{ suggestions: SuggestionDraft[] }`.
- O contexto é mínimo (`buildPlanningContext`): ids, títulos, prioridades, datas/horários,
  estimativas, prazos, blocos ocupados e intervalos livres. **Sem** nome, e-mail, descrições ou
  histórico.
- Resposta tratada como não confiável: validação de formato (Zod) + validador determinístico do
  domínio. Timeout de 15 s; em falha, o motor local continua e a tela mostra um aviso gentil.
- **Pendente:** a Edge Function `assistant` (backend) ainda não foi escrita — ver
  [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md).

## Telegram

- Provider: `TelegramMessagingProvider` (proxy no backend); sem configuração usa
  `MockMessagingProvider`, que **não finge** conexão (status "desativado").
- Contrato: `POST { text, kind }` → 2xx. Botão "Enviar mensagem de teste" em Integrações.
- **Pendente:** Edge Function `telegram`, vínculo do chat e envio agendado do resumo diário.

## Supabase

- Esquema remoto com RLS pronto: `supabase/migrations/20261201000000_initial_schema.sql`.
- Alterações locais já são enfileiradas em `sync_outbox` por gatilhos SQLite.
- **Pendente:** `SupabaseSyncProvider` (push da outbox, pull, resolução de conflitos) e autenticação
  remota. Hoje, com a flag ligada, o app informa "ainda não disponível" e segue local.

## WhatsApp

`WhatsAppMessagingProvider` só define o contrato para a **WhatsApp Business Cloud API** oficial.
Não simula conexão, não exige credenciais e não usa APIs não oficiais.

## Notificações push

Não implementadas (exigem development build e backend). As notificações **locais** cobrem lembretes,
início, atraso, hábitos, revisões e Pomodoro — inclusive no Expo Go.

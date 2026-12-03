# Organizabela — assistente pessoal de rotina e produtividade

App mobile (Android primeiro, compatível com iOS) para organizar rotinas, tarefas, hábitos,
tempo de foco (cronômetro e Pomodoro), objetivos e relatórios, com um assistente que sugere
reorganizações realistas. **Tudo funciona no aparelho, sem conta, sem internet e sem nenhuma
credencial externa.**

> Princípio central: o app se adapta à rotina da usuária, e não o contrário.

## Requisitos

| Ferramenta | Versão testada | Observação |
|---|---|---|
| Node.js | 26.14 (LTS) | `winget install OpenJS.NodeJS.LTS` no Windows |
| npm | 11.x | vem com o Node |
| Visual C++ Redistributable (Windows) | 14.x | necessário para o resolvedor nativo do Jest (`unrs-resolver`) |
| Expo Go (celular Android) | compatível com SDK 58 | para rodar sem compilar |

Stack: Expo SDK 58 · React Native 0.88 · React 19.3 · TypeScript 6 · Expo Router · expo-sqlite ·
expo-notifications · Zod · Zustand · react-hook-form.

## Rodar sem nenhuma integração (modo local)

```bash
npm install
npx expo start          # abra no Expo Go (Android) lendo o QR code
```

Não é preciso criar `.env`. Sem variáveis, o app inicia em **modo local**: SQLite no aparelho,
assistente local determinístico, notificações locais (se permitidas) e todas as integrações
desligadas. Para habilitar integrações opcionais veja [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md).

## Comandos

```bash
npm test                    # todos os testes (unidade, integração, resiliência e interface)
npm run test:unit           # domínio/aplicação/infra em Node com SQLite real (rápido)
npm run test:ui             # telas com jest-expo + Testing Library
npx jest tests/integration/timer.test.ts      # um arquivo
npx jest -t "pausa longa após 4 focos"         # um teste pelo nome
npm run typecheck           # tsc --noEmit
npm run lint                # expo lint
npm run check               # typecheck + lint + testes
npx expo-doctor             # diagnóstico de dependências
npx expo export --platform android   # gera o bundle (valida imports/Metro)
```

## Build Android (APK instalável)

Build local assinado (JDK 17 + Android SDK já configurados nesta máquina) — passo a passo em
[docs/RELEASE.md](docs/RELEASE.md):

```bash
npx expo prebuild -p android --clean --no-install
cd android && ./gradlew assembleRelease
```

Alternativa na nuvem: `npx eas-cli@latest build -p android --profile preview` (exige conta Expo).

## O que funciona offline

| Recurso | Offline / sem credenciais | Depende de serviço externo |
|---|---|---|
| Perfil, categorias, rotina, agenda | ✅ | — |
| Tarefas, hábitos, recorrências, histórico | ✅ | — |
| Cronômetro e Pomodoro (sobrevivem a app fechado/reinício) | ✅ | — |
| Objetivos, etapas e progresso | ✅ | — |
| Relatórios diário/semanal/mensal, revisão do dia | ✅ | — |
| Assistente (motor local de regras) | ✅ | — |
| Notificações locais | ✅ (com permissão do aparelho) | — |
| Backup/restauração em arquivo JSON | ✅ | — |
| Arquivamento automático e restauração de tarefas | ✅ | — |
| Personalização de cores (Configurações › Aparência) | ✅ | — |
| Pomodoro na barra de notificações com Pausar/Retomar | ✅ (APK; no Expo Go os botões só funcionam com o app aberto) | — |
| IA externa (complemento do assistente) | — | proxy no backend (opcional) |
| Telegram | — | proxy no backend (opcional) |
| Sincronização Supabase | — | planejada (Fase 8); alterações ficam na fila local |
| WhatsApp | — | apenas arquitetura preparada |

## Documentação

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — camadas, fluxo de dados, decisões estruturais
- [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) — rastreabilidade dos requisitos da especificação
- [docs/DATABASE.md](docs/DATABASE.md) — esquema, migrations, integridade
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) — tokens, componentes, acessibilidade
- [docs/DEVELOPMENT_PLAN.md](docs/DEVELOPMENT_PLAN.md) — fases, status e pendências
- [docs/TESTING.md](docs/TESTING.md) — estratégia e cobertura de testes
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) — integrações opcionais e segredos
- [docs/DECISIONS.md](docs/DECISIONS.md) — registro de decisões técnicas
- [claude.md](claude.md) — especificação mestre do produto

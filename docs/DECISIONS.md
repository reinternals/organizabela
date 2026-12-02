# Registro de decisões técnicas

Formato: contexto → decisão → consequências. Data: 2026-12-01.

## D1. Expo SDK 58 + React Native + TypeScript + Expo Router
Stack recomendada pela spec (§4), na versão mais recente estável. `create-expo-app` com template
`blank-typescript` e Expo Router instalado manualmente (controle total, sem telas de exemplo).
Rotas em `src/app/` (convenção do SDK 58), em vez de `app/` na raiz sugerida pela spec §10.

## D2. Node.js 26 LTS + Visual C++ Redistributable no Windows
O ambiente não tinha Node; instalado via winget. O Jest 30 usa `unrs-resolver` (nativo), que exige o
runtime do Visual C++ — também instalado. Documentado em README/TESTING.

## D3. SQLite com camada própria `SqlDatabase` e dois drivers
`expo-sqlite` não roda em Node. Uma interface mínima (`exec/run/get/all/transaction`) com drivers
expo-sqlite (app) e `node:sqlite` (testes) permite testar migrations e repositórios com o mesmo SQL.
Alternativa rejeitada: mocks de repositório (não testariam constraints, gatilhos e transações).

## D4. Transações serializadas na mesma conexão
`withExclusiveTransactionAsync` abre outra conexão, onde `PRAGMA foreign_keys` não vale;
`withTransactionAsync` permite intercalação. Solução: mutex + `BEGIN IMMEDIATE` na conexão principal
(`SerializedDatabase`) e Unit of Work que entrega repositórios ligados à transação.

## D5. Tempo em segmentos persistidos
`time_sessions` + `time_session_segments` (extensão da spec). Permite tempo exato após fechar o app
ou reiniciar, relatórios por dia sem contar pausas e Pomodoro consolidado no instante exato do fim
de cada fase. Índices únicos parciais garantem a sessão única no banco.

## D6. Pomodoro: pausa automática, foco seguinte manual
Ao fim do foco a pausa começa sozinha (no timestamp exato); ao fim da pausa o app aguarda a usuária
iniciar o próximo foco. Coerente com o princípio de flexibilidade (não forçar ritmo). O ciclo
continua se o próximo foco começar até 60 min após a pausa.

## D7. Recorrência: próxima ocorrência criada ao concluir/cancelar
Cada ocorrência é uma tarefa real (com histórico e tempo próprios), ligada por `series_id`. Evita
gerar ocorrências futuras em massa e nunca marca nada como "perdido". Hábitos = tarefas recorrentes
com `is_habit`.

## D8. Assistente: motor local determinístico + validador único
Toda sugestão (local ou IA) passa pelo mesmo `validateChanges`. Horários propostos vêm de
intervalos livres calculados; tarefas/itens fixos nunca entram. Sugestões têm `fingerprint` para
não reaparecer logo após rejeitadas (7 dias) ou enquanto adiadas.

## D9. IA externa e Telegram somente via proxy de backend
Nada sensível no app (`EXPO_PUBLIC_*` é público). O app conhece apenas URLs de proxy. A escolha do
provedor de IA fica no backend (não acoplado ao app).

## D10. Invalidação simples em vez de biblioteca de cache
`useQuery`/`useMutation` próprios + contador de versão (Zustand). O SQLite é a fonte da verdade;
sem TanStack Query (dependência desnecessária para um app local).

## D11. Fonte do sistema e ícones Ionicons
Evita download de fontes e dependências extras; legibilidade garantida. Ilustrações autorais ficam
como evolução (identidade kawaii sem usar ativos protegidos).

## D12. Contraste WCAG AA verificado por cálculo
Os tons de texto/ação foram escurecidos dentro da mesma família até ≥ 4,5:1 em todas as superfícies
pastel usadas.

## D13. Data/hora com `@react-native-community/datetimepicker`
Incluído no Expo Go; usa `onValueChange`/`onDismiss` (API nova; `onChange` está obsoleta).

## D14. Telas como "loader + formulário com key"
Para formulários de edição, o componente externo carrega os dados e o interno inicializa o estado
pelas props (`key` = `updatedAt`), em vez de copiar com `useEffect` (regra do React Compiler).

## D15. `claude.md` mantido como especificação mestre
O arquivo `claude.md` (lido automaticamente pelo Claude Code) contém a especificação do produto e
não foi alterado. Os documentos em `docs/` registram implementação e rastreabilidade.

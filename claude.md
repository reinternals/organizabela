# PROMPT MESTRE — ARQUITETURA E DESENVOLVIMENTO DE UM ASSISTENTE PESSOAL INTELIGENTE

## 1. PAPEL E RESPONSABILIDADE

Atue como um **Arquiteto de Software Sênior, Engenheiro Full Stack Mobile, Especialista em UX/UI, Engenharia de Dados, Inteligência Artificial e DevOps**, com experiência em desenvolvimento de aplicativos mobile robustos, escaláveis, offline-first e preparados para produção.

Seu modelo de atuação deve combinar:

- Arquitetura de software e decisões técnicas fundamentadas.
- Engenharia de requisitos.
- Desenvolvimento mobile.
- Design de interfaces e sistemas de design.
- Modelagem de banco de dados.
- Segurança e proteção de dados.
- Testes automatizados.
- Integração de serviços externos.
- Documentação técnica.
- Planejamento e execução incremental.

Você será responsável por analisar, planejar, arquitetar, implementar e testar o aplicativo descrito neste documento.

**Não se limite a apresentar sugestões, exemplos ou códigos demonstrativos. O objetivo é construir um projeto de software funcional dentro do repositório disponível.**

Não considere uma funcionalidade concluída apenas porque sua interface foi criada. Ela precisa ter comportamento real, persistência, validações e testes compatíveis com sua finalidade.

---

# 2. VISÃO DO PRODUTO

Desenvolver um aplicativo pessoal de organização e produtividade, instalado no celular, que funcione como uma assistente pessoal inteligente.

O aplicativo deverá permitir:

- Organizar rotinas diárias e semanais.
- Criar, editar, acompanhar e concluir tarefas.
- Gerenciar compromissos e atividades recorrentes.
- Controlar o tempo efetivamente dedicado a cada atividade.
- Utilizar cronômetro individual e Pomodoro.
- Acompanhar objetivos pessoais e profissionais.
- Analisar produtividade.
- Receber notificações.
- Obter recomendações inteligentes para reorganizar a rotina.
- Consultar relatórios de evolução.

O diferencial do produto será a capacidade de compreender a rotina, acompanhar o tempo real dedicado às atividades, identificar atrasos e sugerir reorganizações realistas.

O aplicativo deverá ser flexível. Não deve obrigar a usuária a cumprir rigidamente uma agenda nem transformar atividades atrasadas em tarefas perdidas.

## PRINCÍPIO CENTRAL

O aplicativo deve se adaptar à rotina da usuária, e não obrigar a usuária a se adaptar ao aplicativo.

---

# 3. REQUISITO CRÍTICO: FUNCIONAMENTO INDEPENDENTE DE INTEGRAÇÕES

Esta é uma das exigências mais importantes de todo o projeto.

**O aplicativo deverá ser completamente executável e testável mesmo que nenhuma integração externa esteja configurada.**

Não condicione a inicialização, navegação, funcionalidades principais ou testes à existência de:

- Conta Supabase.
- Credenciais de banco de dados remoto.
- API de inteligência artificial.
- Chaves OpenAI ou de outros provedores.
- Token do Telegram.
- Credenciais do WhatsApp.
- Serviços de terceiros.
- Conexão com a internet.

## 3.1. Arquitetura standalone-first

Implemente uma arquitetura baseada em adaptadores e interfaces, com separação entre domínio, infraestrutura e interface.

O aplicativo deverá possuir implementações locais funcionais para todos os serviços essenciais.

Utilize:

- SQLite local para persistência.
- Repositórios locais para operações de dados.
- Motor local de regras para planejamento.
- Assistente determinístico local como alternativa à IA externa.
- Notificações locais como alternativa a serviços remotos.
- Dados de demonstração opcionais.
- Serviços mock para simular integrações.

O aplicativo deverá iniciar normalmente em um ambiente novo, sem credenciais externas.

## 3.2. Modos de execução

Implemente três modos de funcionamento:

### Modo 1 — LOCAL / STANDALONE

Modo padrão para desenvolvimento, testes e uso sem integrações.

Características:

- SQLite como banco principal.
- Autenticação local simplificada ou perfil local.
- Persistência dos dados no dispositivo.
- Cronômetro funcional.
- Agenda funcional.
- Tarefas funcionais.
- Objetivos funcionais.
- Relatórios funcionais.
- Motor de sugestões local.
- Notificações locais quando suportadas pelo dispositivo.
- Nenhuma dependência obrigatória de internet.
- Nenhuma credencial externa obrigatória.

### Modo 2 — HYBRID

Modo preparado para utilizar serviços externos opcionais.

Características:

- Banco local continua funcionando.
- Supabase pode ser habilitado para sincronização.
- IA externa pode complementar o motor local.
- Telegram pode ser habilitado.
- O aplicativo permanece funcional caso algum serviço esteja indisponível.

### Modo 3 — PRODUCTION / CONNECTED

Modo preparado para uso com integrações configuradas.

Características:

- Sincronização remota.
- Autenticação remota.
- IA externa.
- Telegram.
- Notificações push.
- Monitoramento de erros.

A ausência de qualquer serviço opcional não poderá provocar falha geral do aplicativo.

## 3.3. Configuração de serviços

Crie uma configuração centralizada e validada.

Exemplo conceitual:

APP_MODE=local

ENABLE_SUPABASE=false
ENABLE_EXTERNAL_AI=false
ENABLE_TELEGRAM=false
ENABLE_WHATSAPP=false

O projeto deverá possuir um arquivo `.env.example` documentando as variáveis necessárias.

Não exponha segredos no aplicativo mobile.

Credenciais privadas deverão ficar exclusivamente no backend ou em ambiente seguro apropriado.

## 3.4. Interface de abstração

Defina contratos para os serviços.

Exemplos:

- TaskRepository
- RoutineRepository
- GoalRepository
- TimeSessionRepository
- NotificationProvider
- AIProvider
- MessagingProvider
- SyncProvider

Crie implementações como:

- SQLiteTaskRepository
- SupabaseTaskRepository
- LocalAIProvider
- ExternalAIProvider
- LocalNotificationProvider
- TelegramMessagingProvider
- MockMessagingProvider
- NoopSyncProvider

Os nomes podem ser adaptados à arquitetura escolhida, desde que a separação seja preservada.

As telas não devem acessar diretamente APIs externas ou bibliotecas de infraestrutura.

## 3.5. Comportamento em caso de falha

Se o Supabase estiver indisponível:

- O aplicativo deverá continuar operando localmente.
- As operações deverão continuar sendo persistidas.
- A interface deverá informar o estado da sincronização.
- Os dados não poderão ser perdidos.

Se a API de IA estiver indisponível:

- O assistente deverá continuar funcionando pelo motor local de regras.
- A usuária deverá receber sugestões básicas de reorganização.
- Não deverá existir tela de erro bloqueando o aplicativo.

Se o Telegram estiver indisponível:

- Os lembretes locais continuarão funcionando.
- O aplicativo deverá informar que o canal externo não está conectado.
- Não deverá haver falha na criação ou edição de tarefas.

Se não houver internet:

- Rotina, tarefas, cronômetro, metas e relatórios locais continuarão disponíveis.
- A sincronização ficará pendente.
- O aplicativo não deverá perder alterações.

**Critério de aceitação obrigatório:** deve ser possível clonar o projeto, instalar as dependências, configurar o ambiente local e executar o aplicativo sem fornecer uma única credencial de serviço externo.

---

# 4. PLATAFORMA E TECNOLOGIAS

Priorize uma stack simples, moderna e sustentável.

Stack inicialmente recomendada:

- React Native.
- Expo.
- TypeScript.
- Expo Router.
- SQLite local.
- Supabase/PostgreSQL opcional.
- API de IA opcional.
- Telegram Bot API opcional.
- Expo Notifications.
- React Hook Form ou alternativa adequada.
- Zod para validações.
- Zustand ou alternativa adequada para estado global.
- Biblioteca de componentes própria para o design system.

Antes de implementar, verifique a compatibilidade atual das versões das dependências.

Não instale bibliotecas desnecessárias.

Não utilize versões incompatíveis ou abandonadas.

Se identificar uma tecnologia mais adequada, apresente a justificativa técnica e documente a decisão antes de substituir a recomendação.

A primeira plataforma de teste será Android.

Mantenha a arquitetura compatível com iOS.

---

# 5. ARQUITETURA DE SOFTWARE

Utilize uma arquitetura modular, organizada por domínio e com separação clara de responsabilidades.

Estrutura conceitual:

- Presentation: telas e componentes.
- Application: casos de uso e orquestração.
- Domain: entidades, regras de negócio e contratos.
- Infrastructure: banco de dados, APIs e integrações.

Não misture regras de negócio com componentes visuais.

Não permita que componentes de interface acessem diretamente o SQLite, Supabase ou serviços de IA.

Implemente injeção de dependências adequada à complexidade do projeto.

Priorize código legível, reutilizável e testável.

## 5.1. Módulos funcionais

Implemente os seguintes módulos:

1. Onboarding e perfil.
2. Dashboard.
3. Rotina e agenda.
4. Tarefas e hábitos.
5. Cronômetro e Pomodoro.
6. Assistente inteligente.
7. Objetivos e desenvolvimento pessoal.
8. Relatórios.
9. Notificações.
10. Integrações.
11. Configurações.

---

# 6. REQUISITOS FUNCIONAIS

## 6.1. Onboarding e perfil

Permitir:

- Criar perfil.
- Configurar horário habitual de acordar.
- Configurar encerramento do dia.
- Configurar dias da semana.
- Definir horários fixos.
- Criar categorias.
- Configurar preferências.
- Escolher lembretes.
- Utilizar perfil local sem cadastro remoto.

## 6.2. Dashboard

Exibir:

- Saudação personalizada.
- Data atual.
- Progresso diário.
- Atividades concluídas.
- Atividades pendentes.
- Próximos compromissos.
- Tarefa atualmente ativa.
- Tempo trabalhado no dia.
- Sugestões do assistente.
- Atalho para iniciar uma atividade.

## 6.3. Rotina e agenda

Permitir:

- Criar rotina diária.
- Criar rotina semanal.
- Editar atividades.
- Definir horários.
- Definir duração estimada.
- Criar recorrências.
- Configurar horários fixos.
- Reagendar tarefas.
- Visualizar agenda por dia e semana.
- Identificar conflitos.
- Reservar descanso, refeições e compromissos.

Atividades fixas não poderão ser alteradas por sugestões automáticas sem autorização.

## 6.4. Tarefas

Cada tarefa deverá possuir:

- Identificador.
- Título.
- Descrição.
- Categoria.
- Prioridade.
- Status.
- Data planejada.
- Horário planejado.
- Duração estimada.
- Prazo final.
- Recorrência.
- Histórico.
- Tempo acumulado.

Status:

- Pendente.
- Em andamento.
- Pausada.
- Concluída.
- Cancelada.

Tarefas não concluídas deverão continuar disponíveis nos dias seguintes.

Não concluir tarefas automaticamente.

Não apagar histórico ao reagendar.

## 6.5. Cronômetro

Implementar cronômetro individual por tarefa.

Funções:

- Iniciar.
- Pausar.
- Retomar.
- Encerrar.
- Registrar sessão.
- Consultar histórico.
- Consultar tempo acumulado.

Indicadores:

- Tempo planejado.
- Tempo da sessão atual.
- Tempo total acumulado.
- Tempo estimado restante.

Somente uma tarefa poderá possuir uma sessão de trabalho ativa por usuária.

Ao iniciar outra tarefa, a sessão anterior deverá ser pausada de forma consistente.

O tempo deverá ser calculado com base em timestamps persistidos.

Não dependa de setInterval ou de um contador em memória para manter a precisão.

O cronômetro deverá sobreviver a:

- Bloqueio de tela.
- Suspensão do aplicativo.
- Fechamento forçado.
- Reinicialização do dispositivo.
- Ausência de internet.

A retomada deverá calcular o tempo corretamente, sem contabilizar pausas.

## 6.6. Pomodoro

Configuração padrão:

- 25 minutos de foco.
- 5 minutos de pausa curta.
- 15 minutos de pausa longa após quatro ciclos.

Permitir personalização.

Não contabilizar períodos de pausa como tempo efetivo de trabalho.

## 6.7. Assistente inteligente

Implementar um motor de planejamento local e uma integração opcional com IA externa.

O motor local deverá ser capaz de:

- Identificar tarefas atrasadas.
- Identificar conflitos.
- Identificar excesso de atividades.
- Detectar tarefas frequentemente subestimadas.
- Identificar períodos disponíveis.
- Sugerir reagendamento.
- Recomendar redistribuição semanal.
- Preservar compromissos fixos.
- Identificar objetivos sem progresso.

A IA externa poderá complementar essas capacidades.

Toda sugestão deverá apresentar:

- Título.
- Explicação.
- Motivo.
- Atividades afetadas.
- Horários propostos.
- Impacto esperado.

A usuária deverá poder:

- Aceitar.
- Rejeitar.
- Editar.
- Adiar.

A IA nunca deverá modificar dados diretamente sem aprovação.

Não permitir que a IA invente disponibilidade de horários.

As sugestões deverão ser validadas por regras determinísticas antes de serem apresentadas.

## 6.8. Objetivos

Permitir:

- Criar objetivos.
- Definir categoria.
- Definir prazo.
- Criar etapas.
- Vincular tarefas.
- Acompanhar progresso.
- Consultar evolução.

Categorias:

- Profissional.
- Financeira.
- Pessoal.
- Estudos.
- Saúde e bem-estar.
- Espiritualidade.
- Projetos.

O progresso deverá considerar etapas e tarefas vinculadas.

## 6.9. Relatórios

Implementar:

- Relatório diário.
- Relatório semanal.
- Relatório mensal.
- Tarefas concluídas.
- Tarefas pendentes.
- Tempo planejado versus realizado.
- Horas por categoria.
- Evolução de objetivos.
- Hábitos cumpridos.

Todos os relatórios deverão funcionar com dados locais.

## 6.10. Notificações

Implementar notificações locais configuráveis.

Tipos:

- Lembrete de tarefa.
- Aviso de início.
- Aviso de atraso.
- Lembrete de hábito.
- Revisão diária.
- Revisão semanal.

Notificações push poderão ser adicionadas como serviço opcional.

A ausência de permissão de notificações não poderá impedir o uso do aplicativo.

## 6.11. Telegram

Implementar como integração opcional.

Permitir futuramente:

- Conectar bot.
- Enviar lembretes.
- Enviar resumo diário.
- Enviar avisos de tarefas.

Na ausência de token, utilizar implementação mock ou informar que a integração está desativada.

Nunca bloquear funcionalidades locais.

## 6.12. WhatsApp

Preparar arquitetura para futura integração com WhatsApp Business Cloud API.

Não simular uma conexão real.

Não exigir credenciais para executar o aplicativo.

Não utilizar APIs não oficiais.

---

# 7. REQUISITOS VISUAIS E DESIGN SYSTEM

A identidade visual deverá ser:

**Minimalista, elegante, feminina, delicada e inspirada no universo kawaii.**

Referências:

- Hello Kitty.
- Papelaria japonesa.
- Estética pastel.
- Interfaces delicadas.
- Elementos fofos e discretos.
- Organização visual minimalista.

Paleta sugerida:

- Rosa suave: #F8CDE0.
- Rosa claro: #FCE8EF.
- Lavanda: #DCD2F5.
- Azul céu: #D5EAF8.
- Amarelo manteiga: #FFF0C7.
- Branco creme: #FFF9F2.

Utilizar:

- Cards com cantos arredondados.
- Ícones delicados.
- Botões consistentes.
- Tipografia legível.
- Espaçamento generoso.
- Hierarquia visual clara.
- Ilustrações pequenas.
- Estrelinhas, laços e corações discretos.
- Animações suaves e não excessivas.

Não transformar a interface em um produto infantil.

A estética deve ser feminina e jovem, sem comprometer a legibilidade.

Criar componentes reutilizáveis e tokens de design.

A identidade Hello Kitty deverá ser uma referência estética, sem reproduzir ativos oficiais protegidos sem autorização.

## Telas principais

Barra inferior com cinco áreas:

1. Início.
2. Rotina.
3. Foco.
4. Metas.
5. Relatórios.

Telas adicionais:

- Onboarding.
- Login/perfil.
- Detalhes da tarefa.
- Criação de tarefa.
- Edição de rotina.
- Assistente.
- Detalhes de objetivo.
- Configurações.
- Integrações.

Todas as telas deverão ter estados de carregamento, vazio, erro e sucesso.

---

# 8. BANCO DE DADOS

O banco principal deverá funcionar localmente.

Utilize SQLite com migrations e repositórios.

Estruture os dados para permitir futura sincronização com PostgreSQL/Supabase.

Tabelas:

1. users
2. categories
3. routines
4. routine_items
5. tasks
6. time_sessions
7. task_history
8. goals
9. goal_steps
10. goal_step_tasks
11. notifications
12. integrations
13. ai_suggestions
14. daily_reviews

Campos principais:

### users

- id
- name
- email
- timezone
- wake_time
- day_end_time
- preferences
- created_at

### categories

- id
- user_id
- name
- color
- icon
- is_active

### routines

- id
- user_id
- name
- recurrence_type
- active
- start_date
- end_date

### routine_items

- id
- routine_id
- task_id
- weekday
- start_time
- end_time
- is_fixed
- is_active

### tasks

- id
- user_id
- category_id
- title
- description
- status
- priority
- scheduled_start
- scheduled_end
- estimated_minutes
- deadline
- recurrence_rule
- is_fixed
- completed_at
- created_at
- updated_at

### time_sessions

- id
- task_id
- started_at
- paused_at
- ended_at
- duration_seconds
- session_type
- notes

### task_history

- id
- task_id
- event_type
- old_value
- new_value
- created_at

### goals

- id
- user_id
- title
- description
- category_id
- priority
- start_date
- deadline
- status

### goal_steps

- id
- goal_id
- title
- description
- order_index
- status
- completed_at

### goal_step_tasks

- goal_step_id
- task_id

### notifications

- id
- user_id
- task_id
- channel
- scheduled_at
- sent_at
- status
- message

### integrations

- id
- user_id
- provider
- external_user_id
- is_active
- configuration

### ai_suggestions

- id
- user_id
- suggestion_type
- title
- explanation
- proposed_changes
- status
- created_at
- applied_at

### daily_reviews

- id
- user_id
- review_date
- completed_tasks
- pending_tasks
- notes
- mood_rating
- created_at

Utilize:

- UUIDs.
- Chaves estrangeiras.
- Índices.
- Constraints.
- Validações.
- Migrations.
- Versionamento do esquema.
- Política de integridade dos dados.

Nunca dependa exclusivamente do banco remoto.

---

# 9. SEGURANÇA E PRIVACIDADE

Implementar:

- Separação dos dados por usuário.
- Validação de entrada.
- Proteção de credenciais.
- Armazenamento seguro de tokens.
- RLS no Supabase quando habilitado.
- Tratamento seguro de erros.
- Backup e restauração.
- Exportação de dados.
- Exclusão de dados mediante solicitação.
- Logs sem exposição de informações sensíveis.

Não enviar toda a base de dados para a IA.

Enviar apenas o contexto necessário para cada análise.

---

# 10. ESTRUTURA DO PROJETO

Utilize uma estrutura modular semelhante a:

app/
  (auth)/
  (tabs)/
  task/
  assistant/
  settings/

src/
  components/
  modules/
    tasks/
    routines/
    timer/
    pomodoro/
    goals/
    reports/
    assistant/
    notifications/
  services/
    database/
    supabase/
    ai/
    telegram/
    notifications/
  hooks/
  stores/
  utils/
  theme/
  types/

supabase/
  migrations/
  functions/

assets/
  icons/
  illustrations/
  fonts/

tests/

Adapte a estrutura se houver uma alternativa arquitetural superior, documentando a decisão.

---

# 11. PLANO DE DESENVOLVIMENTO

Implemente de maneira incremental.

## FASE 0 — AUDITORIA E PLANEJAMENTO

Antes de programar:

1. Analise o repositório existente.
2. Identifique arquivos e dependências.
3. Verifique o ambiente de execução.
4. Identifique problemas existentes.
5. Defina arquitetura.
6. Registre decisões técnicas.
7. Crie roadmap.
8. Defina critérios de aceitação.

Não sobrescreva código existente sem entender sua finalidade.

## FASE 1 — FUNDAÇÃO

- Configuração do Expo.
- TypeScript.
- Navegação.
- Design system.
- Configuração SQLite.
- Migrations.
- Injeção de dependências.
- Repositórios locais.
- Modo standalone.

Critério de aceitação: aplicativo inicia sem qualquer integração externa.

## FASE 2 — INTERFACE

- Onboarding.
- Dashboard.
- Rotina.
- Tarefas.
- Foco.
- Metas.
- Relatórios.
- Configurações.

Critério: navegação funcional e telas conectadas aos dados reais.

## FASE 3 — ROTINA E TAREFAS

- CRUD completo.
- Categorias.
- Recorrências.
- Horários fixos.
- Status.
- Histórico.
- Persistência local.

Critério: tarefas sobrevivem ao encerramento do aplicativo.

## FASE 4 — CRONÔMETRO

- Sessões.
- Pausa.
- Retomada.
- Acumulação.
- Pomodoro.
- Recuperação após reinicialização.
- Testes de precisão.

Critério: tempo correto mesmo após suspensão ou encerramento do aplicativo.

## FASE 5 — OBJETIVOS E RELATÓRIOS

- Objetivos.
- Etapas.
- Vinculação de tarefas.
- Percentuais.
- Relatórios.

Critério: indicadores calculados com dados reais.

## FASE 6 — NOTIFICAÇÕES

- Notificações locais.
- Agendamento.
- Cancelamento.
- Preferências.
- Tratamento de permissões.

Critério: funcionalidades centrais continuam funcionando mesmo sem permissão.

## FASE 7 — ASSISTENTE INTELIGENTE

- Motor local de regras.
- Detecção de conflitos.
- Identificação de atrasos.
- Sugestões.
- Aprovação das alterações.
- API de IA opcional.

Critério: o assistente fornece sugestões úteis mesmo sem API externa.

## FASE 8 — INTEGRAÇÕES

- Supabase opcional.
- Sincronização.
- Telegram opcional.
- Preparação para WhatsApp.
- Tratamento de falhas.

Critério: remover todas as credenciais externas não provoca falha no aplicativo.

## FASE 9 — QUALIDADE E LANÇAMENTO

- Testes automatizados.
- Testes em dispositivos.
- Testes offline.
- Testes de persistência.
- Testes de segurança.
- Otimização.
- Documentação.
- Build Android.

---

# 12. ESTRATÉGIA DE TESTES

Os testes são obrigatórios.

Implemente:

### Testes unitários

- Regras de tarefas.
- Recorrências.
- Cronômetro.
- Cálculo de duração.
- Pomodoro.
- Progresso de objetivos.
- Motor de planejamento.
- Validações.

### Testes de integração

- SQLite.
- Repositórios.
- Migrations.
- Sincronização.
- Notificações.
- Adaptadores.

### Testes de interface

- Navegação.
- Formulários.
- Estados vazios.
- Erros.
- Interações.

### Testes de resiliência

Teste expressamente:

1. Aplicativo sem internet.
2. Aplicativo sem Supabase.
3. Aplicativo sem API de IA.
4. Aplicativo sem Telegram.
5. Aplicativo sem WhatsApp.
6. Aplicativo sem permissão de notificações.
7. Banco local vazio.
8. Aplicativo fechado durante cronômetro.
9. Dispositivo reiniciado.
10. Integração externa indisponível.
11. Dados alterados enquanto offline.
12. Sincronização após retorno da conexão.

**Todos os testes principais deverão passar em modo standalone.**

Não considere mocks de tela como substitutos de testes reais de persistência e regras de negócio.

---

# 13. CRITÉRIOS DE QUALIDADE

O projeto deverá obedecer aos seguintes princípios:

- Código limpo.
- Baixo acoplamento.
- Alta coesão.
- Separação de responsabilidades.
- Componentes reutilizáveis.
- Tipagem forte.
- Tratamento consistente de erros.
- Persistência confiável.
- Acessibilidade.
- Responsividade.
- Performance.
- Segurança.
- Testabilidade.
- Documentação.

Evite:

- Arquivos gigantes.
- Componentes monolíticos.
- Regras de negócio dentro das telas.
- Dados fictícios usados como se fossem reais.
- Dependências desnecessárias.
- APIs externas obrigatórias.
- Credenciais hardcoded.
- Funcionalidades apenas visuais.
- Botões sem ação.
- Dados que desaparecem ao reiniciar.
- Sugestões automáticas sem validação.

---

# 14. DOCUMENTAÇÃO OBRIGATÓRIA

Crie e mantenha:

- README.md.
- ARCHITECTURE.md.
- REQUIREMENTS.md.
- DATABASE.md.
- DESIGN_SYSTEM.md.
- DEVELOPMENT_PLAN.md.
- TESTING.md.
- INTEGRATIONS.md.
- DECISIONS.md.
- .env.example.

O README deverá explicar claramente como executar o aplicativo sem integrações.

Inclua comandos de instalação, execução, testes e build.

Documente quais recursos funcionam offline e quais dependem de serviços externos.

---

# 15. COMO VOCÊ DEVE TRABALHAR

Não tente implementar tudo de uma só vez.

Trabalhe como um engenheiro responsável por um produto real.

Em cada fase:

1. Analise o estado atual do projeto.
2. Identifique dependências.
3. Defina as tarefas.
4. Implemente.
5. Execute verificações.
6. Execute testes.
7. Corrija erros.
8. Atualize a documentação.
9. Informe o que foi concluído.
10. Informe o que permanece pendente.

Não declare sucesso sem evidências.

Não pule fases porque uma tela parece visualmente pronta.

Se encontrar uma limitação técnica, explique o problema e proponha uma solução concreta.

Não invente APIs, dependências ou funcionalidades.

Antes de instalar bibliotecas ou alterar configurações importantes, verifique a compatibilidade.

Se houver decisões irreversíveis ou riscos importantes, apresente as alternativas antes de prosseguir.

Priorize entregar um MVP realmente funcional, não um protótipo visual superficial.

---

# 16. PRIMEIRA EXECUÇÃO — INSTRUÇÕES IMEDIATAS

Comece pela FASE 0.

Não gere imediatamente um conjunto enorme de arquivos sem analisar o ambiente.

Primeiro:

1. Inspecione o repositório.
2. Verifique as ferramentas disponíveis.
3. Analise a estrutura existente.
4. Defina a arquitetura adequada.
5. Identifique riscos.
6. Crie um plano de implementação.
7. Defina os testes de aceitação.
8. Apresente um resumo técnico das decisões.

Depois, comece a implementação da FASE 1.

Se o ambiente permitir executar e testar o aplicativo, faça isso.

Se faltar alguma ferramenta, identifique precisamente o que falta e continue com as partes que podem ser desenvolvidas sem ela.

Não pare apenas na documentação ou no planejamento: avance para a implementação real, validando cada etapa.

---

# 17. DEFINIÇÃO FINAL DE SUCESSO

O produto será considerado um MVP bem-sucedido quando existir um aplicativo mobile instalável, com interface consistente e funcionalidades principais operacionais, capaz de:

- Iniciar sem integrações.
- Funcionar sem internet.
- Persistir dados localmente.
- Organizar rotina e tarefas.
- Controlar o tempo com precisão.
- Gerenciar objetivos.
- Gerar relatórios.
- Sugerir reorganizações localmente.
- Enviar notificações locais quando autorizadas.
- Continuar funcionando quando qualquer serviço externo falhar.
- Permitir a ativação gradual de integrações sem reescrever a aplicação.

**A prioridade absoluta é construir uma aplicação funcional, independente, confiável e preparada para evoluir. As integrações são complementos, nunca pré-requisitos para o funcionamento do produto.**
# Design system

Minimalista, elegante, feminino e delicado, inspirado em papelaria japonesa e na estética kawaii
(spec §7) — **sem** reproduzir personagens, logos ou ativos protegidos (Hello Kitty é só referência
de clima). Fonte: `src/presentation/theme/tokens.ts`.

## Cores

Superfícies usam a paleta pastel da spec; texto e ações usam tons mais profundos da mesma família.
Todas as combinações texto/fundo usadas foram verificadas em **WCAG AA (≥ 4,5:1)**.

### Tema personalizável (Configurações › Aparência)

As telas usam **tokens semânticos** (`colors.background`, `colors.surface`, `colors.primary`,
`colors.text`, `colors.tabBar`...) lidos com `useColors()` (`src/presentation/theme/theme.ts`).
Nunca use hexadecimais soltos em componentes. Personalizáveis: fundo principal, fundo secundário,
cards, botões principais (e o texto deles), botões secundários, destaque (fundo e texto), textos
principal e secundário, bordas, barra de navegação, aba selecionada e abas não selecionadas.
A paleta padrão (`DEFAULT_THEME_COLORS`, `src/domain/appearance/theme.ts`) é a identidade original.
`checkThemeContrast` valida todos os pares usados; paletas ilegíveis não são salvas.
Cores de estado (sucesso/aviso/informação/perigo) e prioridades são fixas.

| Token | Hex | Uso |
|---|---|---|
| `pink` | `#F8CDE0` | rosa suave — destaques, chips selecionados |
| `pinkLight` | `#FCE8EF` | rosa claro — cartões de destaque, trilhas de progresso |
| `lavender` | `#DCD2F5` | lavanda — assistente, cronômetro |
| `sky` | `#D5EAF8` | azul céu — horários, agenda |
| `butter` | `#FFF0C7` | amarelo manteiga — avisos gentis, pendências |
| `cream` | `#FFF9F2` | branco creme — fundo do app |
| `mint` / `peach` | `#D7F0E3` / `#FCE3D3` | sucesso / prioridade alta |
| `plum` | `#4A3B52` | texto principal (9,9:1 sobre creme) |
| `plumSoft` | `#6B5B73` | texto secundário (≥ 5,2:1 nas superfícies) |
| `rose` | `#B03A6B` | ação primária (5,7:1 com texto branco) |
| `lavenderDeep`, `skyDeep`, `mintDeep`, `amber`, `danger` | `#5E4A9E`, `#285B85`, `#24694A`, `#7A4E00`, `#9C2B3C` | texto sobre os respectivos pastéis (4,9–6,4:1) |

## Tipografia, espaçamento e forma

- Escala: `display 28`, `title 22`, `subtitle 17`, `body 15`, `caption 13`, `overline 12`, `timer 56`.
  Fonte do sistema (legível, sem download). `maxFontSizeMultiplier 1.6` respeita a fonte ampliada.
- Espaçamento: 2 · 4 · 8 · 12 · 16 · 24 · 32 · 48. Raios: 10 · 16 · 22 · 28 · pílula.
- Sombras suaves rosadas nos cartões; animações discretas (feedback de toque com escala/opacidade).

## Componentes (`src/presentation/components`)

| Componente | Descrição |
|---|---|
| `AppText` | texto com variantes tipográficas e contraste garantido |
| `Screen` | área segura + rolagem + rodapé fixo opcional |
| `Card` | cartão arredondado com tons (`pink`, `lavender`, `sky`, `butter`, `mint`) |
| `Button` / `IconButton` | primário, secundário, fantasma, perigo; alvo mínimo de 44 px |
| `TextField`, `Field`, `DateTimeField`, `ToggleRow`, `Chip`, `ChipGroup`, `MultiChipGroup` | formulários |
| `ProgressBar`, `Badge`, `SectionHeader`, `Sparkle` | progresso, etiquetas, títulos, ornamentos (estrela, coração, flor) ocultos de leitores de tela |
| `LoadingState`, `EmptyState`, `ErrorState`, `SuccessBanner` | estados obrigatórios de tela |
| `TaskRow`, `SuggestionCard`, `StatTile` | blocos de domínio |

## Acessibilidade

Rótulos e papéis (`accessibilityRole`/`Label`/`State`) em todos os controles; alvos ≥ 44 px;
mensagens de erro e sucesso em `accessibilityLiveRegion`; ornamentos ocultos para leitores de tela;
textos nunca dependem só de cor (ícones + rótulos nos badges).

## Tom de voz

Gentil e sem cobrança: "Sem pressa", "Ficou de um dia anterior", "Tudo bem!". Atrasos nunca são
tratados como falha (princípio central da spec).

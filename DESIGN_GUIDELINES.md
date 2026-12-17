# DESIGN_GUIDELINES.md — Contrato de Qualidade Visual, UX e Engenharia Frontend do Rhescala

> **Princípio Central:** Não desenvolver telas isoladas. Construir uma experiência visual consistente, com hierarquia clara, acessibilidade WCAG 2.2 AA e comportamento previsível — sempre com mudanças cirúrgicas que preservam a integridade das regras de negócio do **Rhescala**.

---

## 0. Regras Inegociáveis (Guardrails)

Estas regras têm precedência sobre qualquer melhoria visual:

- **Regra A — Não alterar regra de negócio em refatoração visual**: ajustes de UI/UX não podem mudar cálculos, chaves internas (`EmployeeRole = 'Vendas'`, códigos de turno `T/F/FF/LF/DO`), persistência ou validações em `src/engine/`. Quando houver mudança de rótulo na interface (ex.: exibir `Atendente` para a chave interna `Vendas`), a lógica deve continuar operando sobre o identificador interno.
- **Regra B — Não inventar dados**: nunca criar métricas fictícias, contadores estimados, textos de preenchimento ou dados sintéticos para "enfeitar" uma tela. Exibir apenas dados reais do estado da aplicação.
- **Regra C — Preservar o que já existe e funciona**: evoluir incrementalmente com diffs cirúrgicos. Não reescrever fluxos, componentes ou estilos estáveis sem necessidade real.
- **Regra D — Regressão obrigatória (`npm run check`)**: qualquer mudança que toque `src/engine/` exige testes automatizados cobrindo o comportamento alterado e aprovação completa de `npm run check` (`tsc --noEmit` + suíte Vitest + `vite build`).

---

## 1. Leis Fundamentais de UX & Percepção (Aplicadas ao Rhescala)

| Lei / Princípio | Aplicação Prática no Projeto |
| :--- | :--- |
| **Proximidade (Gestalt)** | Agrupe controles relacionados no mesmo bloco (ex.: navegação semanal Seg–Dom junta; ações de edição separadas de exportação). Separe ações destrutivas de ações frequentes. |
| **Similaridade (Gestalt)** | Botões com a mesma finalidade devem compartilhar o mesmo padrão. Ações primárias (`orange-500`), secundárias (`zinc-100/800`) e destrutivas (`rose-600`) devem ser visualmente distintas. |
| **Continuidade (Gestalt)** | Alinhamento estrito em colunas, grades (`Seg–Dom`) e cabeçalhos; usar `tabular-nums` em datas, horários e contadores. |
| **Figura-Fundo (Gestalt)** | Contraste limpo entre canvas (`zinc-50/950`), superfícies (`white/zinc-900`) e bordas (`zinc-200/800`). Destaque a semana vigente 5x2 sem poluir as demais células. |
| **Hick-Hyman & Pareto** | Reduza escolhas simultâneas: priorize ações frequentes, elimine filtros redundantes e permita minimizar barras secundárias. |
| **Fitts** | Alvos clicáveis confortáveis: mínimo `44×44px` no mobile e `36–38px` no desktop. |
| **Jakob** | Respeite convenções conhecidas: semanas de **Segunda a Domingo**, calendários padronizados, modais fecháveis por `Esc` ou botão explícito. |
| **Chunking** | Organize informações densas em blocos objetivos (turnos Abertura/Fechamento, 4 funções operacionais, resumos enxutos). |
| **Feedback & Prevenção** | Toda mutação dá resposta imediata e impede violações CLT/5x2 com alertas objetivos. |

---

## 2. Sistema Visual, Tokens e Migração Incremental

Os tokens semânticos vivem em `:root` / `.dark` no [index.html](index.html) e em [src/utils/design-system.ts](src/utils/design-system.ts).

> **Política de migração gradual:** os componentes existentes ainda usam classes Tailwind diretas. **Não** migre tudo de uma vez. Adote os tokens progressivamente: comece por primitivos compartilhados (`Button`, `Badge`) e pelos componentes que forem criados ou modificados em tarefas reais.

### 2.1 Paleta Funcional (60 / 30 / 10 como referência estética)
A proporção **60/30/10** é uma **referência visual** para evitar poluição cromática — não uma regra matemática rígida:
- **Base neutra (~60% — `Zinc`)**: `--color-background` (`#fafafa`/`#09090b`), `--color-surface` (`#ffffff`/`#18181b`), `--color-text`, `--color-muted`, `--color-border`.
- **Estados e apoio (~30%)**: `--color-success` (`emerald-600`), `--color-error` (`rose-600`), `--color-warning` (`amber-500`), destaque semanal (`purple-600`).
- **Ação primária (~10% — Marca)**: `--color-primary` (`#f97316` / `orange-500`).

### 2.2 Espaçamento (múltiplos de 4px / 8px)
Use `--space-1` (`4px`), `--space-2` (`8px`), `--space-3` (`12px`), `--space-4` (`16px`), `--space-6` (`24px`), `--space-8` (`32px`) e seus equivalentes Tailwind (`1, 2, 3, 4, 6, 8`). Evite valores arbitrários (`13px`, `19px`, `27px`).

### 2.3 Tipografia (`Plus Jakarta Sans`)
- Família única com `tabular-nums` para números.
- Títulos de página/modal: `20–24px` (`font-black`); subtítulos: `14–16px` (`font-bold`); corpo: `14px`; metadados/badges: mínimo `11–12px`.

### 2.4 Bordas, Sombras e Movimento
- Raios: `--radius-sm` (`6px`), `--radius-md` (`10px`), `--radius-lg` (`16px`).
- Transições funcionais entre `150ms–250ms` (`--dur-fast`, `--dur-ui`, `--dur-enter`), sempre respeitando `@media (prefers-reduced-motion: reduce)`. Animação deve comunicar estado, nunca apenas decorar.

---

## 3. Padrões de Domínio do Rhescala

- **Regime 5x2 nativo**: semanas sempre de **Segunda a Domingo**; folgas especiais (`FF`, `DO`, `LF`) **não** entram na contagem das 2 folgas regulares semanais (apenas zeram a sequência consecutiva).
- **Cargo vs. Função**:
  - **Cargo** (cadastro em *Equipe*): `Caixa`, `Atendente` *(chave interna `'Vendas'`)*, `Pacote`, `Apoio`, `Fiscal`, `Estoque`, `Aprendiz`.
  - **Função diária** (escala e WhatsApp): apenas 4 — `Caixa`, `Atendente`, `Pacote`, `Apoio` (`Aprendiz`, `Estoquista` e `Fiscal` sempre alocados em `Apoio`).
- **Coluna Colaborador da Grade**: exibir apenas o nome.
- **Sem textos de transição obsoletos**: tratar o 5x2 como o padrão normal da operação.

---

## 4. Arquitetura Frontend, Estados Pertinentes e Acessibilidade

1. **Separação de responsabilidades**:
   - Regras matemáticas/CLT/alocação: `src/engine/` (funções puras e testáveis).
   - Serviços e integrações: `src/services/` e `src/gas-api.ts`.
   - Estado e persistência: `hooks/`.
   - Apresentação: `components/`.
2. **Estados pertinentes ao componente**: trate os estados que fazem sentido para cada componente (ex.: `loading`, `empty` e `error` em listas/dados assíncronos; `disabled`, `hover` e `:focus-visible` em controles interativos). Não force estados artificiais em blocos estáticos.
3. **Acessibilidade (WCAG 2.2 Nível AA)**:
   - Contraste mínimo `4.5:1` em texto comum e `3:1` em texto grande.
   - Foco visível por teclado (`:focus-visible` com `2px solid #f97316`) e atributos ARIA semânticos (`aria-label`, `aria-pressed`, `aria-expanded`).

---

## 5. Guia Rápido de Revisão (aplicar o que for pertinente à mudança)

- **Regras A/B/C/D**: nenhuma regra de negócio alterada sem pedido; zero dados inventados; comportamento existente preservado; `npm run check` verde (com novos testes se `src/engine/` foi tocado).
- **Visual & UX**: hierarquia clara, espaçamento 4/8px, contraste AA, sem filtros/textos redundantes, estados pertinentes tratados.
- **Código**: responsabilidade separada, sem duplicação desnecessária, evolução incremental de tokens/componentes compartilhados (`Button`/`Badge`).

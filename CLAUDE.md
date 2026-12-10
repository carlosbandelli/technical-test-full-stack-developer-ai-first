# CLAUDE.md

Guia para o Claude Code neste repositório.

## Projeto

**Technical Test — Full Stack Developer AI-First**: repositório de teste técnico; o contexto do código vem do code-review-graph e do CodeGraph. Repositório `carlosbandelli/technical-test-full-stack-developer-ai-first` (público).

Escopo, stack e arquitetura: definidos no brainstorming e registrados em `docs/superpowers/specs/`; plano em
`Plans.md`. (Atualize esta seção e a "Codebase Overview" quando o design for aprovado.)

## Codebase Overview

A definir. Quando houver código, rodar o cartographer e manter o resumo aqui; detalhes em
[docs/CODEBASE_MAP.md](docs/CODEBASE_MAP.md).

## Como trabalhamos

- **Plano primeiro**: brainstorming (`superpowers:brainstorming`) → design aprovado em
  `docs/superpowers/specs/` → plano escrito junto (`/harness:harness-plan`, em `Plans.md`) → execução.
  Até o design e o plano estarem aprovados, propor e esperar o "pode".
- **No brainstorming, sempre discutir a arquitetura de escala** antes de fechar o design: o sistema roda em uma
  instância ou em réplicas (escala horizontal ou vertical)? Precisa ser stateless? Persistência (Postgres?),
  cache (Redis? cache-aside?), contêineres (Docker), orquestração (Kubernetes)? Registrar a decisão e o porquê.
- **Autonomia depois do plano aprovado**: seguir task após task sem pedir "pode" a cada uma. O que precisar de
  autorização (ações irreversíveis ou externas, publicação, decisões de produto) vai para
  `docs/superpowers/pendencias-autorizacao.md` e o trabalho segue no que não depende disso.
- **Board no GitHub**: cada etapa do plano vira uma issue (Epic > Story > Task, via sub-issues e labels) num
  GitHub Project com colunas **Todo / In Progress / Done**. Ao começar uma task, mover para In Progress; ao
  fechar (testes verdes + revisão + commit), mover para Done. Story e Epic acompanham a primeira e a última task.
- **Uma task por vez**, executada por **subagente especialista** (ferramenta Agent). O Claude orquestra:
  passa o contexto, escolhe o subagente, verifica a entrega (testes, lint, typecheck, build), manda para o
  `code-reviewer`, aplica as correções, commita, faz push e move o card.
- **TDD**: teste antes, visto falhando, depois verde. Gates de qualidade precisam falhar sob defeito
  deliberado (skill `quality-gates`).
- **Comentários**: explicam as decisões (o porquê), não o óbvio.
- **Git**: commit e push por task, sem pedir; histórico incremental real, nunca squash nem force-push.
  Commits com o e-mail noreply do GitHub.
- Segredos ficam em `.env` (gitignored). Nunca imprimir, copiar ou commitar.

## Arquitetura padrão

- **Backend**: POO + SOLID + DDD tático (entidade/aggregate root, value objects, erros de domínio, portas no
  domínio, application service, DTO + mapper, composition root com injeção de dependência), organizado como
  **monólito modular**: `src/modules/<modulo>/{domain,application,infrastructure,interface,ui}`, cada módulo com
  API pública (`index.ts` e `ui/index.ts`). Regra de dependência `interface → application → domain ←
  infrastructure`, garantida pelo linter e por um teste de arquitetura.
- **Frontend**: organizado por feature dentro do módulo, Container/Presentational (hooks de dados × componentes
  de apresentação), SOLID nos componentes; memoização onde fizer diferença, com teste quando for requisito.
- Desvios dessa base são decididos no brainstorming e registrados no design.

## Contexto para os subagentes

- Antes de cada task: consultar o **code-review-graph** (contexto mínimo + raio de impacto dos arquivos-alvo) e
  passar o resultado + `docs/CODEBASE_MAP.md` no prompt do subagente (subagentes não têm o MCP).
- Depois de cada task: atualizar o grafo (`build_or_update_graph_tool`).
- Ao fechar cada Story: atualizar o mapa do **cartographer** (`docs/CODEBASE_MAP.md`).

## Subagentes especialistas (globais, em `~/.claude/agents`)

| Tarefa | Subagente |
|---|---|
| Código Python / CLI | `python-pro`, `cli-developer` |
| TypeScript / Node | `typescript-pro`, `node-specialist` |
| API | `fastapi-developer`, `api-designer`, `backend-developer` |
| Banco de dados | `postgres-pro`, `sql-pro`, `database-optimizer` |
| Frontend | `frontend-developer`, `react-specialist`, `nextjs-developer` |
| Testes | `test-automator`, `qa-expert` |
| Revisão | `code-reviewer`, `architect-reviewer`, `security-auditor` |
| Infra / CI | `docker-expert`, `kubernetes-specialist`, `devops-engineer`, `deployment-engineer` |
| Docs | `documentation-engineer`, `technical-writer`, `readme-generator` |
| Bugs | `debugger` |

## Ferramentas

- **code-review-graph** (MCP em `.mcp.json`, grafo próprio deste repositório): toda análise de código começa pelo
  grafo; ler arquivos só onde ele aponta.
- **cartographer**: mapa em `docs/CODEBASE_MAP.md` (primeira indexação quando houver código).
- **archify**: diagramas de arquitetura/sequência/ERD em `docs/diagramas/`.
- **headroom**: compressão de saídas grandes (MCP global). **token-optimizer**: economia de contexto.
- **harness** e **superpowers**: plano, execução e revisão. **caveman**: respostas curtas. Texto para o usuário
  sempre em **português do Brasil**.

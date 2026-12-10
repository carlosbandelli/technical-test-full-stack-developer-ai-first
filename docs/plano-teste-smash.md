# Plano de ação — Teste Full Stack Developer AI-First (Smash)

Enunciado: https://github.com/smash-gift/fullstack-dev-test

> **Para o Claude Code (leia primeiro):**
> 1. Comece pelo **brainstorm** usando a seção **2 (Decisões em aberto)**: me faça
>    as perguntas, uma de cada vez, com a sua recomendação. **Não comece a codar
>    antes de eu fechar essas decisões.**
> 2. A seção **1 (Decisões fixas)** já está decidida: não reabra sem me perguntar.
> 3. Depois do brainstorm, atualize este plano com as minhas respostas e siga as
>    fases da seção 11, **uma fase por vez**, usando o **agente especialista** indicado.
> 4. Ao fim de cada fase: rode lint, typecheck e testes, mostre o resumo e faça
>    **um commit por fase**. Não avance com teste quebrado.
> 5. Código, comentários, README e commits em **inglês**.
> 6. Segredos (chave do Gemini, senhas de seed, credenciais de nuvem) ficam
>    **só** em arquivos `.env` / `terraform.tfvars` (no `.gitignore`). Nunca em
>    código, log, teste, seed versionado ou README.

---

## 0. Resumo do que pedem (e o que estamos acrescentando)

| Item | Pedido no teste? |
|---|---|
| Backend Node/TS **separado** do Next.js | ✅ |
| `occasion` + `relationship` → 2–3 sugestões curtas via LLM | ✅ |
| LLM OpenAI **ou Google AI** → **Gemini** | ✅ |
| Chave do LLM **nunca** no navegador | ✅ |
| Falha do LLM → **fallback seguro** | ✅ |
| Front Next.js App Router: loading / sucesso / erro, mobile, URL configurável | ✅ |
| README com execução, arquitetura, trade-offs e **uso de IA** | ✅ |
| Rate limit, cache, testes | Opcional / valorizado |
| **Firebase (Firestore + Auth)** — stack da Smash | ➕ Nosso acréscimo |
| **Multi-tenant compartilhado** (mesmo banco, dados separados por tenant) | ➕ Nosso acréscimo |
| **API stateless rodando em réplicas** | ➕ Nosso acréscimo |
| **Resiliência completa** (backoff exponencial + jitter, circuit breaker, bulkhead) | ➕ Nosso acréscimo (o teste pede só o fallback) |
| **Terraform** (infra como código para a nuvem, sem aplicar no teste) | ➕ Nosso acréscimo |

⚠️ **Escopo:** o teste estima 4–6 h. Com os acréscimos, a estimativa fica em
**~11–13 h**. O risco é o avaliador ver exagero. Como mitigar: o fluxo
obrigatório funciona **primeiro**, o código continua fácil de ler e o README
explica **por que** cada acréscimo existe (cenário real da Smash: várias
empresas parceiras, cada uma com sua voz de marca e sua cota).

---

## 1. Decisões fixas

| Tema | Decisão |
|---|---|
| LLM | **Gemini**, SDK oficial **`@google/genai`**, modelo **Flash** (confirmar o estável atual; nome em `GEMINI_MODEL`) |
| Saída do LLM | `responseMimeType: "application/json"` + `responseSchema`, validada de novo com **zod** |
| Banco | **Firestore**, rodando no **Firebase Emulator Suite** com projeto **`demo-smash`** (sem conta e sem login) |
| Autenticação | **Firebase Auth** (emulador), com **custom claim `tenantId`** |
| Autorização | **Sem RBAC** (ver seção 7): todo usuário autenticado do tenant pode gerar sugestões; isolamento por tenant obrigatório |
| Multi-tenant | **Compartilhado**: mesmo banco, dados sob o caminho `tenants/{tenantId}/...` (seção 5) |
| Acesso ao Firestore | **Só pelo backend** (Admin SDK). Security Rules negam qualquer acesso direto do navegador |
| Stateless | Nada que precise ser compartilhado fica na memória do processo; estado em **Firestore** e **Redis** (seção 6) |
| Réplicas | `docker compose` com **2+ réplicas da API** atrás do **Traefik** |
| Arquitetura do backend | **Monolito modular** + **DDD** + **SOLID** + **hexagonal por módulo** (seção 4) |
| Resiliência | Timeout por tentativa + prazo total, retry com **backoff exponencial + full jitter**, **circuit breaker**, **bulkhead**, fallback (seção 8) |
| Infra como código | **Terraform** em `infra/` para um ambiente real no Google Cloud; **não é aplicado no teste** (seção 9) |
| Validação | **zod** na entrada HTTP, saída do LLM e contrato do front |
| Front | Next.js App Router + TS, UI / API client / estado separados |
| Testes | Vitest, Testing Library, Playwright; Gemini sempre mockado; Firestore e Auth **nos emuladores**; Redis real (Docker/Testcontainers) |
| Logs | **pino** com `requestId`, `tenantId`, `replicaId`, `latencyMs`, `source`, `promptVersion` |
| Trabalho | Um **agente especialista por fase** (seção 10) |

### Particularidades do Gemini

| Situação | Tratamento |
|---|---|
| `429 RESOURCE_EXHAUSTED` | Retry com backoff + jitter → fallback |
| `500` / `503 UNAVAILABLE` | Retry → fallback |
| `400` / `401` / `403` | Sem retry → fallback + log `error` |
| `finishReason: SAFETY` | Sem retry → fallback |
| JSON fora do schema / < 2 itens / texto longo | Sem retry → fallback |
| Timeout | Retry → fallback |

A cota do Gemini é **uma só para todos os tenants**: por isso existe cota por
tenant, para um tenant não consumir tudo (*noisy neighbor*).

---

## 2. Decisões em aberto (fechar no brainstorm)

| # | Pergunta | Opções | Recomendação |
|---|---|---|---|
| 1 | Framework do backend | Fastify em container / Cloud Functions | **Fastify em container** (controle das réplicas, testes com `inject()`); no Terraform, roda no **Cloud Run** |
| 2 | Front → backend | Navegador direto / **Route Handler (BFF)** / Server Action | Route Handler |
| 3 | Resposta quando o LLM falha | 200 + `source: "fallback"` / 503 | 200 + `source` |
| 4 | Timeout / retry / circuit breaker | ver seção 8 | Valores da seção 8 |
| 5 | Rate limit | por tenant, por usuário, por IP | 60/min por tenant + 10/min por usuário, no Redis |
| 6 | Cache | TTL e "Regenerate" | Redis, TTL 1 h, Regenerate ignora o cache |
| 7 | Entrada | listas / listas + texto livre | Listas + texto livre |
| 8 | Parâmetros extras | `tone`, `locale` | `locale` sim; `tone` vem da config do tenant |
| 9 | Como o tenant é identificado | só pelo claim / claim + subdomínio | **Claim `tenantId` no token** é a fonte da verdade; subdomínio só escolhe a tela de login, e se não bater com o claim → 403 |
| 10 | Token no front | SDK do Firebase no navegador / **session cookie `httpOnly` via BFF** | Session cookie (`createSessionCookie` do Admin SDK), o JavaScript do navegador nunca guarda o token |
| 11 | O que é persistido por tenant | config, templates, histórico, uso | Config (voz da marca, tom, idioma), templates de fallback, histórico de sugestões com tokens |
| 12 | Load balancer | Nginx / Traefik / Caddy | Traefik |
| 13 | Circuit breaker | por réplica / compartilhado | Por réplica |
| 14 | Réplicas e tenants de demo | — | 2 réplicas; tenants `acme` e `globex` com vozes diferentes |
| 15 | Limites de arquitetura no CI | dependency-cruiser / eslint-plugin-boundaries | dependency-cruiser |
| 16 | Biblioteca de resiliência | nossa / `cockatiel` | **Nossa** (~150 linhas, testada com relógio falso) |
| 17 | Escopo do Terraform | só Firebase/Firestore / + Cloud Run, Secret Manager, Artifact Registry | Completo, mas **só `fmt` + `validate` no CI** |
| 18 | Tela de admin | nenhuma / mínima | Nenhuma (sem RBAC); config dos tenants via script de seed |

---

## 3. Visão geral

```text
Navegador (acme.localhost:3000)
   │  login com Firebase Auth (emulador) → BFF troca o ID token por session cookie httpOnly
   ▼
Next.js (Route Handler / BFF) ── repassa o session cookie para a API
   ▼
Traefik (load balancer)
   ├──► API réplica 1 ─┐
   └──► API réplica 2 ─┤   (stateless, idênticas)
                       ├──► Firebase Auth (verifica o cookie e lê o claim tenantId)
                       ├──► Firestore: tenants/{tenantId}/...
                       ├──► Redis: cache, rate limit, cota
                       └──► Gemini (timeout, retry, breaker, bulkhead) ──► fallback do tenant
```

---

## 4. Onde fica a arquitetura hexagonal

### A regra

- O **centro** (domínio + aplicação) não conhece Fastify, Gemini, Firestore, Firebase Auth nem Redis.
- O **centro define as portas** (interfaces) do que precisa.
- **Adaptadores** ficam na borda.
- **Cada módulo tem o seu próprio hexágono.**

### Os dois lados

| Lado | O que é | Adaptadores neste projeto |
|---|---|---|
| **Entrada (driving)** | Quem **chama** o centro | Rotas Fastify, middleware de autenticação, scripts de seed/provisionamento, testes |
| **Saída (driven)** | O que o centro **usa** | Gemini, repositórios Firestore, Firebase Auth (verificação de token), Redis, relógio, gerador de ID |

### Mapa por módulo

| Módulo | Portas de entrada | Portas de saída | Adaptadores de saída |
|---|---|---|---|
| `tenancy` | `GetTenant`, `ProvisionTenant` | `TenantRepository`, `UserProvisioner` | `FirestoreTenantRepository`, `FirebaseAuthUserProvisioner` (cria usuário e grava o claim `tenantId`) |
| `identity` | `AuthenticateRequest` | `TokenVerifier` | `FirebaseSessionCookieVerifier` |
| `suggestions` | `SuggestMessages` | `MessageGenerator`, `SuggestionCache`, `SuggestionHistoryRepository`, `UsageQuota` | `GeminiMessageGenerator` (+ decorators), `RedisSuggestionCache`, `FirestoreSuggestionHistoryRepository`, `RedisUsageQuota` |
| `fallback-catalog` | `GetFallbackMessages` | `FallbackTemplateRepository` | `FirestoreFallbackTemplateRepository` + templates padrão em código |
| `shared` | — | `Clock`, `IdGenerator`, `Logger` | implementações simples |

### Regras

- Um módulo só usa outro pela **API pública** (`index.ts`); verificado no CI.
- O tenant é descoberto **na borda** e chega ao use case como `TenantContext`
  explícito (`tenantId`, `settings`, `userId`). **Sem variável global.**
- **Trocar Firestore por Postgres ou MongoDB = trocar adaptadores.** Domínio e use cases não mudam.
- **Frontend não usa hexagonal**: componentes, hooks e `lib/api-client` bastam.

### Estrutura de pastas

```text
/
├─ backend/src/
│  ├─ main.ts                      # composition root
│  ├─ modules/
│  │  ├─ tenancy/{domain,application,adapters/{in,out},index.ts}
│  │  ├─ identity/...
│  │  ├─ suggestions/
│  │  │  ├─ domain/                # Occasion, Relationship, GiftMessage, SuggestionSet, BrandVoice
│  │  │  ├─ application/           # SuggestMessages + ports/
│  │  │  ├─ adapters/in/http/      # rotas, schemas zod, mappers
│  │  │  ├─ adapters/out/{gemini,redis,firestore}/
│  │  │  └─ index.ts
│  │  ├─ fallback-catalog/...
│  │  └─ shared/                   # resilience, logger, config, errors, firestore client, redis client
│  └─ scripts/seed.ts              # cria tenants e usuários no emulador
├─ web/
├─ firebase/
│  ├─ firebase.json                # emuladores (Firestore, Auth) e portas
│  ├─ firestore.rules              # nega tudo para o navegador
│  └─ firestore.indexes.json
├─ infra/terraform/                # seção 9
├─ docker-compose.yml
└─ README.md
```

### SOLID (resumo)

| Princípio | Onde |
|---|---|
| S | Cada adaptador faz uma coisa |
| O | Novo LLM ou novo banco = novo adaptador |
| L | **Testes de contrato** por porta (adaptador real × fake) |
| I | Portas pequenas |
| D | Use cases dependem de portas; `main.ts` injeta |

---

## 5. Multi-tenant compartilhado no Firestore

### Modelo de dados

```text
tenants/{tenantId}                          ← nome, status, brandVoice, defaultTone, defaultLocale, monthlyQuota
tenants/{tenantId}/fallbackTemplates/{id}   ← occasion, relationship, locale, text
tenants/{tenantId}/suggestionRequests/{id}  ← occasion, relationship, source, suggestions, inputTokens,
                                               outputTokens, latencyMs, promptVersion, userId, createdAt
```

Escolhemos **caminho por tenant** (`tenants/{tenantId}/...`) em vez de um campo
`tenantId` em documentos soltos: é mais difícil esquecer o filtro e fica fácil
exportar ou apagar um tenant.

### Isolamento

| Risco | Defesa |
|---|---|
| **Admin SDK ignora Security Rules** | O isolamento é **do nosso código**: uma classe base `TenantScopedRepository` só expõe `collection(tenantContext, nome)` e sempre monta `tenants/{tenantId}/...`. Nenhum adaptador acessa `db.collection()` direto (regra de lint) |
| Navegador acessando o Firestore direto | `firestore.rules` com `allow read, write: if false` em tudo |
| `tenantId` vindo do usuário | `tenantId` vem **só do claim verificado** do token, nunca do corpo, query ou header |
| Subdomínio diferente do claim | 403 |
| Cache misturado | Chave do cache inclui `tenantId` |
| Um tenant esgotar o Gemini | Cota e rate limit **por tenant** no Redis |

### Cuidados do Firestore

- **Índices compostos** versionados em `firestore.indexes.json` (e no Terraform).
- **Cobrança por leitura**: histórico paginado; config do tenant com cache curto no Redis.
- **Sem contador em documento único** (limite de escrita por documento): contadores no Redis.
- Documento até 1 MiB: histórico em subcoleção, nunca array crescendo.

### Comparação para o README

| | **Compartilhado (escolhido)** | Schema/banco por tenant |
|---|---|---|
| Custo e operação | **Menor** | Maior |
| Isolamento | Lógico, garantido no código + testes | Mais forte |
| No Firestore | **Natural** (caminho por tenant) | Não existe schema; só projeto por tenant |
| Por que escolhemos | Volume de dados pequeno, mesma estrutura para todos, stack da Smash | — |

---

## 6. Stateless e réplicas

| Estado | Onde fica |
|---|---|
| Cache de sugestões | **Redis** (`sugg:{tenantId}:{hash}`) |
| Rate limit (tenant e usuário) | **Redis** (`@fastify/rate-limit` com store Redis) |
| Cota mensal por tenant | **Redis** (contador) + total no histórico do Firestore |
| Config do tenant | Firestore + cache curto no Redis |
| Sessão do usuário | **Nenhuma no servidor**: session cookie assinado, verificado em cada requisição por qualquer réplica |
| Circuit breaker e bulkhead | **Por réplica** (de propósito) |

Requisitos de cada réplica:
- Configuração só por variáveis de ambiente (`FIRESTORE_EMULATOR_HOST`,
  `FIREBASE_AUTH_EMULATOR_HOST`, `REDIS_URL`, `GEMINI_API_KEY`...).
- `GET /health/live` e `GET /health/ready` (Firestore e Redis respondendo).
- **Graceful shutdown** no `SIGTERM`.
- Log com `replicaId` para provar o balanceamento.

Docker Compose: `firebase-emulators` (imagem com Java + firebase-tools),
`redis`, `api` (`deploy.replicas: 2`), `traefik`, `web`. Dockerfiles **multi-stage**.
Demonstração: derrubar uma réplica e o app continua respondendo.

---

## 7. Autenticação com Firebase Auth — e por que **não** RBAC

### Como funciona

1. O script de seed cria os tenants `acme` e `globex` e um usuário em cada um
   no **emulador do Auth**, gravando o **custom claim `tenantId`**.
2. O usuário faz login na tela (SDK do Firebase no navegador, contra o emulador).
3. O BFF recebe o ID token, chama a API, que cria um **session cookie** (`createSessionCookie`)
   e o BFF guarda em cookie `httpOnly`, `Secure`, `SameSite=Lax`.
4. Em cada requisição, a réplica verifica o cookie (`verifySessionCookie`), lê o
   `tenantId` do claim e monta o `TenantContext`.

| Status | Quando |
|---|---|
| 401 | Sem cookie, cookie inválido ou expirado |
| 403 | Tenant inativo ou subdomínio diferente do claim |

### Por que não RBAC (texto para o README)

> Atenção ao escrever: **Firebase Auth não substitui RBAC.** Firebase Auth é
> **autenticação** (quem é você); RBAC é **autorização** (o que você pode
> fazer). A autorização que existe aqui é **por tenant** (só acessa os dados
> do próprio tenant), não por papel. Não usamos RBAC porque não há papéis
> diferentes a separar — não porque o Firebase Auth faça esse papel.

- **O teste tem uma única ação de usuário:** gerar sugestões. Não há
  funcionalidades com níveis de acesso diferentes (admin, leitor etc.).
  RBAC aqui seria complexidade sem regra de negócio que a justifique.
- **O que importa é o isolamento entre tenants**, e isso está garantido: o
  `tenantId` vem de um claim verificado e todo acesso a dados passa pelo
  repositório escopado por tenant, com testes provando o isolamento.
- **Firebase Auth cuida da parte difícil** de autenticação (senhas, proteção
  contra força bruta, tokens), em vez de implementarmos isso à mão.
- **Está pronto para evoluir:** quando surgirem papéis (ex.: admin do tenant
  editando a voz da marca), basta adicionar um claim `role` e uma porta
  `AuthorizationPolicy` na camada de aplicação, **sem mudar a arquitetura**.

### Outras camadas de segurança

| Camada | O que fazer |
|---|---|
| Cabeçalhos | `@fastify/helmet`; CSP no Next |
| CORS | Só a origem do front |
| Entrada | zod + limite de tamanho do corpo |
| Prompt injection | Campos delimitados como dados; voz da marca também tratada como dado |
| Saída do LLM | `safetySettings` do Gemini + validação de formato |
| Logs | Sem token, cookie, senha nem texto livre do usuário |
| CI | `npm audit` + **gitleaks**; Trivy na imagem Docker |

---

## 8. Resiliência

### Retry com backoff exponencial + full jitter

```text
espera = aleatório(0, min(teto, base × 2^tentativa))
base = 200 ms, teto = 2 s, até 2 retries, prazo total 10 s
```

- **Jitter** evita que todas as réplicas tentem de novo no mesmo instante (*thundering herd*).
- Retry só em erro **transitório** (timeout, 429, 500, 503); respeita `Retry-After`; para no prazo total.
- `random` e `sleep` injetados → testes determinísticos.

### Circuit breaker

```text
FECHADO ──(≥ 50% falhas nas últimas 20, mín. 10 / ou 5 seguidas)──► ABERTO
ABERTO ──(30 s)──► MEIO-ABERTO ──(1 chamada de teste ok)──► FECHADO
                               └─(falhou)──► ABERTO
```

- Aberto → fallback na hora, sem chamar o Gemini.
- Mudança de estado → log `warn` com `replicaId`.

### Bulkhead

No máximo **10 chamadas simultâneas ao Gemini por réplica**, fila de 20, depois fallback.

### Ordem dos decorators

```text
SuggestMessages ─► CircuitBreaker ─► Bulkhead ─► Retrying ─► Timeout ─► GeminiMessageGenerator
```

Breaker por fora (aberto = nem tenta); retry por dentro do breaker (a operação
inteira conta como 1 sucesso ou 1 falha); timeout por dentro do retry (cada
tentativa tem seu prazo).

### Quando cai uma dependência

| Cai | Comportamento |
|---|---|
| Gemini | Retry → breaker → fallback do tenant |
| Redis | Segue sem cache; rate limit **fail-open** com limite local conservador; log `error` |
| Firestore | `/health/ready` falha e o Traefik tira a réplica; se só o histórico falhar, a sugestão é entregue e a perda é logada |
| Firebase Auth | Sem verificação não há acesso: 503 com mensagem amigável (falha **fechada**) |
| Backend inteiro (visto pelo BFF) | Timeout no BFF e mensagem amigável com "Try again" |

### Observabilidade

`retries_total`, `fallback_total{reason}`, `circuit_state`,
`bulkhead_rejected_total`, latência P50/P95 do Gemini (logs; `/metrics` se sobrar tempo).

---

## 9. Terraform (infra como código)

**Objetivo:** mostrar como o projeto iria para um ambiente real. **Não é
aplicado no teste** (precisa de conta no Google Cloud e do plano pago
Blaze); no CI roda só `terraform fmt -check` e `terraform validate`, que
**não precisam de credenciais**.

```text
infra/terraform/
├─ main.tf, variables.tf, outputs.tf, versions.tf (versões fixas dos providers)
├─ modules/
│  ├─ firebase/       # google_firebase_project, google_firestore_database,
│  │                  # google_firestore_index (índices), regras do Firestore
│  │                  # (google_firebaserules_ruleset + release), config do Auth
│  ├─ api/            # Cloud Run: imagem, min/max instâncias (= réplicas),
│  │                  # variáveis, conta de serviço com menor privilégio
│  ├─ web/            # Cloud Run do Next.js
│  ├─ secrets/        # Secret Manager para GEMINI_API_KEY
│  ├─ registry/       # Artifact Registry para as imagens
│  └─ redis/          # Memorystore (Redis gerenciado)
└─ environments/staging.tfvars.example
```

| O que é Terraform | O que **não** é |
|---|---|
| Projeto, Firestore, índices, regras, Auth, Cloud Run, segredos, registry, Redis | O código (vai na imagem pelo Dockerfile), os dados (seed), o deploy da versão (pipeline) |

- State remoto num bucket GCS (documentado; não criado no teste).
- **O Terraform não participa da execução local.** Nenhum arquivo do
  `docker-compose.yml`, `.env` local ou script de seed depende de `infra/`.
  Quem roda com Docker nunca precisa abrir essa pasta.
- `infra/terraform/README.md` próprio, com os passos da "Option B".
- O README explica o fluxo: `terraform plan` → revisão → **aprovação manual (gate)** → `apply`.

---

## 10. Agentes especialistas por fase

A sessão principal orquestra, passa a cada agente só o trecho do plano que
importa, revisa e roda os testes. Dois agentes **nunca** editam os mesmos arquivos.

| Fase | Agente |
|---|---|
| Revisão do desenho antes de codar | `architect-reviewer` |
| Setup do monorepo | `typescript-pro` |
| Firebase (emuladores, regras, índices, seed, Admin SDK, Auth) | `backend-developer` |
| Domínio + aplicação | `typescript-pro` |
| Adaptador Gemini + prompt | `llm-architect` |
| Resiliência + Redis + HTTP | `backend-developer`, revisado por `sre-engineer` |
| Autenticação e isolamento por tenant | `security-engineer` |
| Docker multi-stage, Compose, Traefik, réplicas | `docker-expert` |
| Terraform | `terraform-engineer` |
| Testes do backend | `test-automator` |
| Frontend | `nextjs-developer` (+ `react-specialist`) |
| Testes do front + E2E | `test-automator` |
| Acessibilidade e mobile | `accessibility-tester` |
| CI (GitHub Actions) | `devops-engineer` |
| Revisão final | `code-reviewer` + `security-auditor` |
| README | `technical-writer` (menos "How I used AI") |

Se um agente não existir, usar `general-purpose` com o papel no prompt.

---

## 11. Fases de execução (~11–13 h)

| Fase | O que | Pronto quando |
|---|---|---|
| 0 | Brainstorm (seção 2) + atualizar o plano | 18 decisões fechadas |
| 1 | Fork, branch `solution/fullstack-test`, monorepo, lint/typecheck/test, dependency-cruiser | Comandos rodam na raiz |
| 2 | Firebase: emuladores (`demo-smash`), regras, índices, seed com `acme` e `globex` | Emuladores sobem; seed cria tenants e usuários com claim |
| 3 | Módulos `tenancy` e `identity` (session cookie, `TenantContext`, 401/403) | Testes verdes |
| 4 | Domínio + aplicação de `suggestions` e `fallback-catalog` | Testes de domínio verdes |
| 5 | Adaptador Gemini + prompt com voz da marca | Chamada autenticada no `acme` traz sugestões no tom do `acme` |
| 6 | Resiliência + Redis (cache, rate limit, cota) + histórico + logs | Sem chave do Gemini → fallback do tenant |
| 7 | Dockerfiles multi-stage, Compose, Traefik, **2 réplicas**, health, shutdown | Requisições alternam entre réplicas; derrubar uma não quebra |
| 8 | Testes do backend (seção 12) | Verdes |
| 9 | Frontend: login, tela principal | `acme` e `globex` funcionam ponta a ponta, inclusive em 375 px |
| 10 | Testes do front + E2E | Verdes |
| 11 | Terraform (`fmt` + `validate`) | Validado no CI |
| 12 | CI + revisão final | CI verde, nada crítico |
| 13 | README + PR | README seguido do zero funciona; PR aberto |

**Ordem de segurança:** se o tempo apertar, as fases 1, 4, 5, 6 (sem Redis) e
9 (sem login) já entregam tudo o que o teste **exige**. Firebase, réplicas e
Terraform vêm em seguida.

---

## 12. Testes obrigatórios do backend

**Fluxo e fallback**
- Caminho feliz → `source: "llm"`, 2–3 itens.
- Timeout, 429, 503 → retry → fallback; JSON inválido, SAFETY, 400/401/403 do Gemini → fallback sem retry.
- Cache → `source: "cache"`; chave separada por tenant.
- Erro nunca contém stack nem mensagem do provedor.

**Isolamento e autenticação** (emuladores do Firestore e do Auth)
- Usuário do `acme` nunca lê histórico, config ou templates do `globex`.
- `tenantId` enviado no corpo/header é ignorado; vale só o claim.
- Sem cookie / cookie inválido → 401; subdomínio diferente do claim → 403; tenant inativo → 403.
- `firestore.rules`: acesso direto do navegador negado (`@firebase/rules-unit-testing`).
- Nenhum adaptador acessa coleção fora de `tenants/{tenantId}` (teste + regra de lint).

**Stateless / réplicas**
- Rate limit e cota compartilhados entre 2 instâncias da API (mesmo Redis).
- Sessão criada numa instância é aceita na outra.

**Resiliência** (relógio e `random` falsos)
- Esperas do backoff entre 0 e `min(teto, base × 2^n)`; para no prazo total; respeita `Retry-After`.
- Breaker: fechado → aberto → meio-aberto → fechado / aberto.
- Bulkhead: 11ª chamada espera; acima da fila → fallback.
- Redis fora → sugestões continuam sem cache.

**Domínio e contratos**
- Value Objects rejeitam valores inválidos; testes de contrato das portas.

---

## 13. Roteiro do README (em inglês)

1. Overview (print ou GIF com os dois tenants).
2. How to run — **duas formas, independentes uma da outra**, deixando claro
   que a forma local **não precisa** de Terraform nem de conta:

   **Option A — Run locally with Docker (recommended for reviewers)**
   - Pré-requisitos: Node 20+, Java (para os emuladores), Docker, chave do
     Gemini. **Nenhuma conta Firebase ou Google Cloud.**
   - Passos: copiar `.env.example` → `docker compose up` → seed → abrir
     `acme.localhost:3000` / `globex.localhost:3000` com os usuários de demo.
   - Rodar sem chave do Gemini para ver o fallback; `npm test`, `npm run test:e2e`.

   **Option B — Deploy to Google Cloud with Terraform (optional)**
   - Pré-requisitos: conta no Google Cloud com plano **Blaze**, `gcloud`
     autenticado, Terraform, bucket para o state remoto.
   - Passos: copiar `staging.tfvars.example` → `terraform init` →
     `terraform plan` → revisão e **aprovação manual (gate)** → `terraform apply`
     → publicar as imagens no Artifact Registry → acessar a URL do Cloud Run.
   - Aviso: cria recursos **pagos**; incluir `terraform destroy` para remover.
   - Sem conta, só `terraform fmt`, `init` e `validate` funcionam (é o que o CI roda).
3. Architecture: diagrama Mermaid (seção 3), monolito modular, hexagonal por módulo, DDD e SOLID com o porquê.
4. Multi-tenancy: caminho por tenant, isolamento no código (Admin SDK ignora regras), comparação com schema/banco por tenant.
5. Stateless & scaling: o que foi para o Redis, réplicas, health, shutdown.
6. Authentication & **why not RBAC** (seção 7).
7. Resilience: fórmula do backoff com full jitter, breaker, bulkhead, ordem dos decorators, o que acontece quando cada dependência cai.
8. Infrastructure as Code: o que o Terraform cria, por que não foi aplicado, fluxo plan → gate → apply.
9. API contract.
10. Decisions & trade-offs: BFF, falha do LLM e resposta escolhida, Firestore × Postgres, prompt injection, **escopo maior que o pedido e por quê**.
11. Cost & caching: cache por tenant, cota, tokens no histórico (custo por tenant), modelo Flash, `maxOutputTokens`, context caching do Gemini, cobrança por leitura do Firestore.
12. Testing.
13. What I'd do next: aplicar o Terraform, RBAC com claim `role`, OpenTelemetry, avaliação de qualidade das mensagens.
14. **How I used AI** — escrito por você.

---

## 14. Contrato da API

`POST /v1/suggestions` — autenticado pelo session cookie (via BFF)

```json
{ "occasion": "birthday", "relationship": "friend", "locale": "en", "regenerate": false }
```

Resposta **200**:

```json
{
  "requestId": "b1f3...",
  "tenant": "acme",
  "source": "llm",
  "suggestions": [
    { "id": "1", "text": "Happy birthday! Here's to another year of adventures together." },
    { "id": "2", "text": "..." }
  ]
}
```

| Status | Quando |
|---|---|
| 400 `VALIDATION_ERROR` | Entrada inválida |
| 401 `UNAUTHORIZED` | Sem sessão válida |
| 403 `FORBIDDEN` / `TENANT_INACTIVE` | Tenant diferente do claim ou inativo |
| 429 `RATE_LIMITED` / `QUOTA_EXCEEDED` | Limite ou cota (header `Retry-After`) |
| 500 `INTERNAL_ERROR` | Erro inesperado nosso |
| 503 `AUTH_UNAVAILABLE` | Firebase Auth fora |
| — | Falha do **Gemini** vira **fallback** (decisão 3) |

Outros: `POST /v1/auth/session` (troca ID token por session cookie), `POST /v1/auth/logout`,
`GET /health/live`, `GET /health/ready`.

Formato de erro: `{ "requestId", "error": { "code", "message" } }`.

---

## 15. Transparência no uso de IA

Escreva você, com a verdade:
- Defini o plano, a arquitetura e as decisões antes de gerar código.
- Usei o Claude Code como orquestrador, com agentes especialistas por fase.
- **Decisões minhas:** [as do brainstorm, incluindo Firebase e não usar RBAC].
- **O que revisei ou corrigi:** [preencher].

Esteja pronto para explicar qualquer linha, principalmente o isolamento por
tenant com Admin SDK, as réplicas e os decorators de resiliência.

---

## 16. Checklist final antes do PR

- [ ] Fluxo obrigatório (Birthday + Friend) funciona ponta a ponta
- [ ] `acme` e `globex` isolados, com vozes diferentes
- [ ] Gemini fora → fallback do tenant, sem stack trace
- [ ] 2 réplicas atendendo; derrubar uma não quebra
- [ ] Rate limit, cota e sessão funcionam com as 2 réplicas
- [ ] Backoff com jitter e circuit breaker testados com relógio falso
- [ ] Terraform passa em `fmt` e `validate`
- [ ] Nenhum segredo no código, histórico do Git, log ou bundle do front
- [ ] Limites entre módulos verificados no CI
- [ ] Mobile ok (375 px)
- [ ] `lint`, `typecheck`, `test` e CI verdes
- [ ] README seguido do zero funciona, **sem conta Firebase**
- [ ] README separa "Option A — local com Docker" e "Option B — nuvem com Terraform"; a A não depende de nada da B
- [ ] "How I used AI" escrito por você

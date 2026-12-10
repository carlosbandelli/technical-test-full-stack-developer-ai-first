# Pendências de autorização

Itens que precisam da confirmação do usuário. O orquestrador anota aqui e **segue com o que não depende
deles**; revisamos juntos depois. (Pasta `docs/superpowers/` é interna: sai no filtro se o repositório for
publicado.)

Formato: `- [ ] AAAA-MM-DD · Task · o que precisa ser autorizado · por quê · o que fica bloqueado`

## Abertas

- [ ] 2026-12-10 · 1.3 · Criar o `.env` na raiz com `GEMINI_API_KEY` e `GEMINI_MODEL` · as regras de permissão impedem o Claude de ler/escrever `.env` · só a demonstração com LLM real (sem chave, a API usa o fallback; testes usam Gemini mockado)
- [ ] 2026-12-10 · — · Gerar chave nova do Gemini e revogar a colada no chat · a chave ficou no histórico da conversa · nada
- [ ] 2026-12-10 · 13.3 · Fork de `smash-gift/fullstack-dev-test` + PR · publicação externa · task 13.3
- [ ] 2026-12-10 · 13.2 · Escrever "How I used AI" no README · o plano pede que seja do dono · fica um marcador na 13.2

## Resolvidas

(nenhuma)

# AfterPlay — Back-end (`backend/`)

Complementa o `CLAUDE.md` da raiz, que continua valendo (regras de trabalho, negócio e segurança). Responda em português do Brasil.

## Tecnologias

Node.js, Express e TypeScript, com Supabase (Auth, PostgreSQL, RLS) como autenticação e banco.

## Estrutura

```text
backend/
├── src/
│   ├── config/
│   ├── controllers/
│   ├── middlewares/
│   ├── routes/
│   ├── services/
│   ├── repositories/
│   ├── validators/
│   ├── types/
│   ├── utils/
│   └── app.ts
└── package.json
```

Controllers só tratam HTTP; regras ficam em `services/`; acesso a dados em `repositories/`, que deve ser fina (o Supabase já cobre a maior parte do CRUD). Validação de entrada em `validators/`.

## Papel do Express

O Express **não** repete o que o Supabase já faz. Fica com:
- integração com a API do IGDB (credenciais só aqui);
- exclusão de conta (usa a Service Role e as regras de retenção);
- cache, agregações e rate limiting de operações sensíveis;
- moderação ou rotinas administrativas, se existirem.

## Autenticação e autorização

- Validar o JWT do Supabase em um middleware e rejeitar requisições sem identidade válida.
- Para operações em nome do usuário, criar o cliente Supabase com o token dele, para a RLS continuar valendo.
- Usar a Service Role apenas onde for indispensável (por exemplo, exclusão de conta), isolada em módulo próprio, sem nunca devolvê-la ou logá-la.
- Autorizar cada operação protegida; princípio do menor privilégio.
- Não confiar em nada vindo do cliente (IDs, papéis, notas): validar tudo no backend.

## Integração com o IGDB

- Autenticação via Twitch OAuth (client credentials) com Client ID e Client Secret em variáveis de ambiente. Guardar o token em cache e renová-lo antes de expirar ou ao receber 401.
- Limite de 4 requisições por segundo por Client ID: throttling no servidor e backoff em 429. Máximo de 500 resultados por requisição; paginar com `offset`.
- Pedir só os campos necessários nas consultas.
- Endpoints: `GET /api/v1/games/search?q=&page=`, `GET /api/v1/games/:source/:externalId` e `GET /api/v1/games/trending` (destaque + "Em alta agora": popularidade "Visits" da IGDB, `popularity_type = 1`, filtrada para lançamentos dos últimos 12 meses ou próximos 30 dias, `hypes >= 10` ou `total_rating_count >= 20`, sem tema adulto (42); cache de 30 min) e `GET /api/v1/games/top-rated` ("Mais bem avaliados": `total_rating` desc, só `game_type = 0`, `version_parent = null` e `total_rating_count >= 500`, cache de 12 h). O ranking por nota externa é só ordenação; a nota externa nunca entra na média do AfterPlay.
- Dados a usar: nome, `summary` (sinopse, provavelmente em inglês), capa (`image_id`), data de lançamento, gêneros, plataformas, empresas, nota de usuários, nota de crítica, média e contagem de votos (escala 0–100) e dados de popularidade para "em alta". Confirmar na documentação oficial (https://api-docs.igdb.com) o endpoint de popularidade e os campos antes de implementar.
- Nota externa: `total_rating` + `total_rating_count`, mantida na escala original 0–100 e sempre separada da nota AfterPlay (`ratings.community` × `ratings.external`).
- Cachear respostas e dados de referência (gêneros, plataformas) por um tempo definido.
- Termos: atribuir o IGDB quando exigido e não republicar o dataset em massa. A busca consulta a IGDB (com cache) e não grava nada; o jogo é gravado com os metadados completos quando alguém abre os detalhes, e ressincronizado quando os dados passam de 7 dias. Não espelhar o catálogo inteiro. Se o app for monetizado, revisar os termos comerciais.

## Segurança na API

- Variáveis de ambiente para toda configuração sensível; nunca versionar `.env`.
- Validar e sanitizar entradas; consultas parametrizadas.
- Rate limiting nas rotas sensíveis (login, escrita, exclusão de conta).
- CORS restrito às origens do app; HTTPS em produção; cabeçalhos de segurança (por exemplo, `helmet`).
- Nunca retornar dados sensíveis nem detalhes internos de erro nas respostas.
- Erros padronizados, com um formato único de resposta e sem vazar stack trace.

## Exclusão de conta

Fluxo ainda a definir: o que apagar, anonimizar ou reter (por exemplo, reviews) conforme as regras de retenção. Não implementar antes de o responsável decidir.

## Testes

- Testes unitários das regras de negócio dos `services/`.
- Testar autenticação, permissões (acesso de outro usuário deve falhar) e validação de entrada.
- Testar a integração com o IGDB com respostas simuladas (sem chamar a API real), incluindo 401, 429 e falhas de rede.
- Verificar falhas de segurança antes de considerar uma funcionalidade concluída.

## Fontes externas (IGDB + RAWG)

- IGDB é a fonte principal; RAWG (`RAWG_API_KEY`, opcional) complementa. Sem a chave, tudo funciona só com a IGDB.
- Busca consulta as fontes em paralelo (`Promise.allSettled`); uma fonte fora do ar não derruba a outra (`unavailableSources` na resposta).
- Duplicidade: `services/catalog-merge.ts` — título normalizado idêntico + ano/plataformas/desenvolvedora sem contradição. Na dúvida, resultados ficam separados.
- Complementação: IGDB vence campo a campo; RAWG só preenche o que falta. Sinopse única (IGDB se tiver ≥ 100 caracteres, senão a mais completa). Origem por campo em `games.field_sources`.
- Notas: uma entrada por fonte (IGDB 0–100, RAWG 0–5, Metacritic 0–100), em `game_external_sources`. Nunca somar, converter ou misturar com a nota do AfterPlay.
- Atribuição: link ativo para a RAWG (e IGDB) onde os dados aparecem (`SourceAttribution` no front). Plano gratuito da RAWG: 20 mil requisições/mês e uso não comercial (os termos citam exceção até 100 mil MAU — confirmar com a RAWG antes de monetizar).
- Busca só de jogos oficiais. IGDB (`OFFICIAL_SEARCH_FILTER`): sem mods/forks/packs/updates (`game_type 5,12,13,14`), sem cancelados/rumores (`game_status 6,7`), com distribuidora cadastrada e sem as palavras-chave de fã (unofficial, homebrew, fangame, rom hack, fanmade, unofficial port). RAWG: `search_precise`, `exclude_additions` e só resultados com algum sinal de jogo publicado (nota, Metacritic ou `added >= 10`).
- `/games/trending` e `/games/top-rated` aceitam `?page=` (18 jogos por página). "Em alta" vai até 4 páginas (limitado pelo filtro de lançamentos recentes, até 2.000 candidatos do ranking de visitas); "Mais bem avaliados" pagina por `offset`. No front, "Ver todos" abre uma grade com rolagem própria que carrega as próximas páginas (`ExpandedGameGrid`).
- `GET /api/v1/games/recent?page=` ("Lançamentos recentes"): ranking de visitas da IGDB filtrado para jogos já lançados nos últimos 90 dias (`version_parent = null`, `game_type 0,8,9`, `hypes >= 5` ou `total_rating_count >= 5`), sem os jogos da primeira página de "Em alta" (destaque incluso). Até 3 páginas; o ranking de visitas fica em cache no provider e é compartilhado com o "Em alta".
- Destaques: os 5 primeiros do "Em alta" formam o carrossel (`featured[]`); a lista "Em alta agora" começa no 6º. Imagem do banner escolhida por `pickHeroImageId` entre artes e capturas (sem verticais/quadradas/pequenas, formato mais próximo do alvo, maior resolução): `heroImageUrl` panorâmica (~2,8:1, desktop) e `heroImageMobileUrl` 16:9 (celular).

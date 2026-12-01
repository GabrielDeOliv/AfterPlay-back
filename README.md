# AfterPlay — Backend 🎮

O AfterPlay é uma plataforma de descoberta, avaliação e catalogação de videogames, inspirada no Letterboxd.

Este repositório contém o backend responsável por gerenciar as regras de negócio, autenticação, comunicação com o banco de dados e disponibilização dos recursos utilizados pelo AfterPlay.

A API foi projetada para atender tanto à aplicação web quanto ao aplicativo Android, permitindo que ambas as plataformas compartilhem os mesmos dados e funcionalidades.

---

## 🎯 Objetivo

O backend do AfterPlay tem como objetivo fornecer uma API segura, organizada e escalável para suportar as funcionalidades da plataforma.

Entre suas principais responsabilidades estão:

- Gerenciamento de usuários e perfis.
- Autenticação e autorização.
- Consulta e gerenciamento do catálogo de jogos.
- Criação e gerenciamento de avaliações.
- Publicação e gerenciamento de reviews.
- Gerenciamento da biblioteca pessoal dos usuários.
- Cálculo das notas gerais dos jogos.
- Consulta de avaliações e reviews da comunidade.

## 🛠️ Tecnologias

O projeto utiliza tecnologias do ecossistema JavaScript e TypeScript, priorizando organização, segurança e facilidade de manutenção.

### Core

| Tecnologia | Finalidade |
|---|---|
| Node.js | Ambiente de execução do servidor |
| Express | Framework para construção da API REST |
| TypeScript | Tipagem estática e segurança do código |
| Supabase | Serviços de backend e integração com o banco |
| PostgreSQL | Banco de dados relacional |

### Segurança e validação

| Tecnologia | Finalidade |
|---|---|
| Supabase Auth | Autenticação de usuários |
| Zod | Validação e tipagem de dados |
| Helmet | Proteção de cabeçalhos HTTP |
| CORS | Controle de acesso entre origens |
| express-rate-limit | Controle de requisições |
| dotenv | Gerenciamento de variáveis de ambiente |

### Qualidade e testes

| Tecnologia | Finalidade |
|---|---|
| Vitest | Testes automatizados |
| Supertest | Testes de endpoints HTTP |
| ESLint | Análise estática do código |
| Prettier | Padronização de formatação |
| Git | Controle de versão |

## 🏗️ Arquitetura

O backend utiliza uma arquitetura em camadas, separando as responsabilidades da aplicação.

### Fluxo de requisição

```text
Client (Web / Android)
        |
        v
    Express API
        |
        v
     Routes
        |
        v
    Middlewares
        |
        v
   Controllers
        |
        v
     Services
        |
        v
   Repositories
        |
        v
     Supabase
        |
        v
    PostgreSQL
```

### Responsabilidades das camadas

- **Routes:** definição dos endpoints e associação dos middlewares.
- **Middlewares:** autenticação, autorização, validação e tratamento de requisições.
- **Controllers:** recebimento das requisições e construção das respostas HTTP.
- **Services:** implementação das regras de negócio.
- **Repositories:** comunicação com o banco de dados.
- **Validators:** validação dos dados recebidos pela API.

A camada de serviços não deve depender diretamente dos objetos HTTP (`Request` e `Response`).

## 📂 Estrutura de pastas

```text
afterplay-backend/
│
├── src/
│   ├── config/
│   │   ├── env.ts
│   │   └── supabase.ts
│   │
│   ├── controllers/
│   │   ├── auth.controller.ts
│   │   ├── user.controller.ts
│   │   ├── game.controller.ts
│   │   ├── review.controller.ts
│   │   └── library.controller.ts
│   │
│   ├── services/
│   │   ├── auth.service.ts
│   │   ├── user.service.ts
│   │   ├── game.service.ts
│   │   ├── review.service.ts
│   │   └── library.service.ts
│   │
│   ├── repositories/
│   │   ├── user.repository.ts
│   │   ├── game.repository.ts
│   │   ├── review.repository.ts
│   │   └── library.repository.ts
│   │
│   ├── routes/
│   │   ├── index.ts
│   │   ├── auth.routes.ts
│   │   ├── user.routes.ts
│   │   ├── game.routes.ts
│   │   ├── review.routes.ts
│   │   └── library.routes.ts
│   │
│   ├── middlewares/
│   │   ├── auth.middleware.ts
│   │   ├── error.middleware.ts
│   │   ├── validate.middleware.ts
│   │   └── rate-limit.middleware.ts
│   │
│   ├── validators/
│   │   ├── auth.validator.ts
│   │   ├── user.validator.ts
│   │   ├── game.validator.ts
│   │   └── review.validator.ts
│   │
│   ├── types/
│   ├── utils/
│   ├── app.ts
│   └── server.ts
│
├── database/
│   ├── migrations/
│   ├── policies/
│   └── seeds/
│
├── tests/
│   ├── unit/
│   ├── integration/
│   └── helpers/
│
├── docs/
│   └── API.md
│
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

A estrutura poderá evoluir conforme a necessidade do projeto, mantendo a separação de responsabilidades.

## ⚙️ Funcionalidades

### Autenticação e usuários

- Cadastro de usuários.
- Login e logout.
- Validação de sessões.
- Consulta e atualização de perfil.
- Controle de acesso aos recursos protegidos.

### Catálogo de jogos

- Listagem de jogos.
- Consulta de detalhes.
- Pesquisa por nome.
- Consulta de gêneros e plataformas.
- Ordenação por popularidade e avaliação.

### Reviews e avaliações

- Criação de reviews.
- Edição e exclusão de reviews próprias.
- Avaliação por estrelas.
- Consulta de reviews da comunidade.
- Cálculo da nota geral dos jogos.

### Biblioteca pessoal

- Adicionar jogos à biblioteca.
- Remover jogos da biblioteca.
- Registrar jogos desejados.
- Registrar jogos em andamento.
- Registrar jogos finalizados.
- Consultar histórico pessoal.

## 🔐 Segurança

A segurança é uma prioridade no desenvolvimento do AfterPlay.

O projeto seguirá boas práticas para proteger os dados dos usuários e a integridade das informações.

Principais medidas:

- Autenticação utilizando Supabase Auth.
- Autorização nas rotas protegidas.
- Row Level Security (RLS) no PostgreSQL.
- Validação de entradas utilizando Zod.
- Proteção contra requisições excessivas.
- Configuração adequada de CORS.
- Proteção de cabeçalhos HTTP com Helmet.
- Tratamento centralizado de erros.
- Utilização de variáveis de ambiente.
- Princípio do menor privilégio.
- Proteção contra SQL Injection e outras vulnerabilidades comuns.

**Credenciais e chaves privadas nunca devem ser expostas ao frontend ou versionadas no GitHub.**

A chave Service Role do Supabase deverá permanecer exclusivamente no ambiente seguro do servidor, sendo utilizada somente em operações administrativas estritamente necessárias. As operações realizadas em nome dos usuários deverão respeitar suas permissões e as políticas RLS.

## 🗄️ Banco de dados

O PostgreSQL será utilizado para armazenar os dados da plataforma, com o Supabase como infraestrutura de banco de dados e serviços.

As principais entidades previstas são:

| Entidade | Responsabilidade |
|---|---|
| Users | Informações dos usuários |
| Games | Catálogo de jogos |
| Reviews | Avaliações e comentários |
| Ratings | Notas atribuídas aos jogos |
| User Library | Biblioteca pessoal |
| Genres | Gêneros dos jogos |
| Platforms | Plataformas disponíveis |

As tabelas terão relacionamentos e restrições para preservar a integridade dos dados.

As alterações no banco deverão ser documentadas por meio de migrations.

## 🔌 API

A API seguirá o padrão REST, utilizando JSON para comunicação.

Prefixo inicial:

```text
/api/v1
```

### Endpoints planejados

| Método | Endpoint | Descrição |
|---|---|---|
| POST | `/auth/register` | Cadastro de usuário |
| POST | `/auth/login` | Autenticação |
| POST | `/auth/logout` | Encerramento da sessão |
| GET | `/users/me` | Consultar perfil |
| PATCH | `/users/me` | Atualizar perfil |
| GET | `/games` | Listar jogos |
| GET | `/games/:id` | Detalhes de um jogo |
| GET | `/games/:id/reviews` | Reviews de um jogo |
| POST | `/games/:id/reviews` | Criar review |
| PATCH | `/reviews/:id` | Atualizar review |
| DELETE | `/reviews/:id` | Excluir review |
| GET | `/users/me/library` | Consultar biblioteca |
| POST | `/users/me/library` | Adicionar jogo à biblioteca |
| PATCH | `/users/me/library/:gameId` | Atualizar status do jogo |
| DELETE | `/users/me/library/:gameId` | Remover jogo da biblioteca |

*Os endpoints representam o planejamento inicial e poderão ser ajustados durante a implementação.*

## 🚀 Como executar o projeto

### Pré-requisitos

Antes de começar, tenha instalado:

- Node.js (versão LTS).
- npm.
- Git.
- Conta no Supabase.
- Visual Studio Code (recomendado).

### 1. Clonar o repositório

```bash
git clone https://github.com/SEU-USUARIO/afterplay-backend.git

cd afterplay-backend
```

### 2. Instalar dependências

```bash
npm install
```

### 3. Configurar variáveis de ambiente

Crie um arquivo `.env` na raiz do projeto, utilizando o `.env.example` como referência.

```env
# Server
PORT=3000
NODE_ENV=development

# CORS
CORS_ORIGIN=http://localhost:5173

# Supabase
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

Preencha as variáveis com as credenciais do seu projeto Supabase.

A chave Service Role é opcional e não deverá ser utilizada em operações comuns de usuários.

**Nunca compartilhe ou envie seu arquivo `.env` para o GitHub.**

### 4. Executar o projeto

```bash
npm run dev
```

Após iniciar, a API estará disponível em:

```text
http://localhost:3000
```

## 📜 Scripts disponíveis

Scripts previstos para o projeto:

| Comando | Descrição |
|---|---|
| `npm run dev` | Executar em desenvolvimento |
| `npm run build` | Compilar o TypeScript |
| `npm start` | Executar a versão compilada |
| `npm test` | Executar testes |
| `npm run lint` | Verificar padrões de código |
| `npm run format` | Formatar arquivos |
| `npm run typecheck` | Verificar tipagem |

Os comandos serão configurados no `package.json` durante a inicialização do projeto.

## 🧪 Testes

O projeto contará com testes automatizados para garantir a qualidade e confiabilidade da API.

Serão priorizados:

- Testes unitários das regras de negócio.
- Testes de integração dos endpoints.
- Testes de autenticação e autorização.
- Testes das permissões de acesso.
- Testes de validação dos dados.
- Testes de integridade das operações no banco.

## 📌 Status do projeto

**Em desenvolvimento.**

O backend está em fase inicial de planejamento e estruturação.

As funcionalidades serão implementadas gradualmente, seguindo a evolução do frontend e as necessidades da plataforma.

### Roadmap

- [x] Definição da arquitetura inicial.
- [x] Definição das tecnologias.
- [x] Planejamento das regras de negócio.
- [ ] Configuração inicial do servidor Express.
- [ ] Integração com Supabase.
- [ ] Estruturação do banco de dados.
- [ ] Implementação da autenticação.
- [ ] Implementação do catálogo de jogos.
- [ ] Implementação do sistema de avaliações.
- [ ] Implementação do sistema de reviews.
- [ ] Implementação da biblioteca pessoal.
- [ ] Implementação dos testes automatizados.
- [ ] Documentação completa da API.

---


São experiências que merecem ser registradas, avaliadas e compartilhadas.

O backend é a base que permitirá conectar jogadores, histórias e experiências em uma única comunidade.

**AfterPlay — Every game leaves a story.**

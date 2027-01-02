# Job Board

Monorepo com npm workspaces (`apps/web` e `apps/api`).

## Pré-requisitos

- Node.js >= 24.9 (necessário para `require(esm)` do NestJS 12 no Jest 30)
- npm >= 10

## Configuração inicial

1. Instale as dependências pela raiz:

   ```bash
   npm install
   ```

2. Copie os arquivos de exemplo de variáveis de ambiente:

   - `apps/web/.env.example` -> `apps/web/.env`
   - `apps/api/.env.example` -> `apps/api/.env`

3. Gere o Prisma Client da API:

   ```bash
   npm run prisma:generate --workspace=apps/api
   ```

## Scripts (na raiz)

- `npm test` — executa os testes unitários em todos os workspaces
- `npm run lint` — executa o ESLint em todo o repositório
- `npm run typecheck` — executa checagem de tipos em todos os workspaces
- `npm run format` — formata o código com Prettier

## Desenvolvimento local

- API (porta `3001`): `npm run start:dev --workspace=apps/api`
- Web (porta `3000`): `npm run dev --workspace=apps/web`
- Storybook (porta `6006`): `npm run storybook --workspace=apps/web`
- Testes de integração da API (requer `DATABASE_URL_TEST`): `npm run test:integration --workspace=apps/api`

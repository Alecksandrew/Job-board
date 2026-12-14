# Job Board

Monorepo com npm workspaces (`apps/web` e `apps/api`).

## Pré-requisitos

- Node.js >= 20
- npm >= 10

## Configuração inicial

1. Instale as dependências pela raiz:

   ```bash
   npm install
   ```

2. Copie os arquivos de exemplo de variáveis de ambiente:

   - `apps/web/.env.example` -> `apps/web/.env`
   - `apps/api/.env.example` -> `apps/api/.env`

## Scripts (na raiz)

- `npm run lint` — executa o ESLint em todo o repositório
- `npm run typecheck` — executa `tsc --noEmit` em todos os workspaces
- `npm run format` — formata o código com Prettier

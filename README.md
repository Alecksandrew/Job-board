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

## Spike temporário: coleta do LinkedIn (KAN-97)

Este repositório contém um módulo temporário (`apps/api/src/linkedin-spike/`) para validar se requisições HTTP simples e sem login à busca pública de vagas do LinkedIn (`f_TPR=r300`, `start=0`) funcionam de forma estável a partir do IP do Render antes de investir em um parser completo.

### Variáveis de ambiente (`apps/api`)

- `SCHEDULER_ENABLED=true` — ativa o agendamento interno a cada 5 minutos (`300000` ms).
- `LINKEDIN_SPIKE_INTERVAL_MS=300000` — intervalo opcional em ms (padrão: 5 minutos).
- `SPIKE_SECRET=<segredo>` — ativa o endpoint manual protegido por segredo. Se estiver vazio/ausente, o endpoint retorna `503`.

### Disparo manual

```bash
curl -X POST https://<sua-api-no-render>/api/spike/linkedin \
  -H "x-spike-secret: <SPIKE_SECRET>"
```

Cada execução (agendada ou manual) emite uma linha JSON estruturada no stdout (`event: "linkedin_spike_probe"`) contendo `status`, `durationMs`, `jobsDetected`, `jobCardCount`, `contentLength`, `hint` e `error`.

### Resultados (24h no Render) e decisão

| Métrica                                                               | Resultado                      |
| --------------------------------------------------------------------- | ------------------------------ |
| Período observado                                                     | _Preencher após 24h no Render_ |
| Total de execuções                                                    | _Preencher_                    |
| Taxa de HTTP 200 com vagas (`jobsDetected: true`)                     | _Preencher_                    |
| Códigos de bloqueio/erro observados (`429`, `999`, authwall, timeout) | _Preencher_                    |
| Latência média (`durationMs`)                                         | _Preencher_                    |
| **Decisão final** (`HTTP simples` / `Playwright` / `API agregadora`)  | _Preencher após análise_       |

> **Teardown:** após registrar a decisão acima, desative `SCHEDULER_ENABLED`, remova `SPIKE_SECRET` do Render e exclua `apps/api/src/linkedin-spike/` junto ao import em `apps/api/src/app.module.ts`.

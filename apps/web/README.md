## Folder structure

my-app/
├── src/
│   ├── app/                                   # routes only
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── [route-name]/
│   │   │   ├── page.tsx
│   │   │   ├── loading.tsx
│   │   │   └── error.tsx
│   │   └── api/
│   │       └── [endpoint-name]/
│   │           └── route.ts
│   │
│   ├── features/
│   │   └── [feature-name]/
│   │       ├── components/
│   │       │   └── [ComponentName]/
│   │       │       ├── [ComponentName].tsx
│   │       │       ├── [ComponentName].types.ts       # optional
│   │       │       ├── [ComponentName].test.tsx       # optional
│   │       │       └── [ComponentName].stories.tsx    # optional
│   │       ├── hooks/
│   │       │   └── use[HookName]/
│   │       │       ├── use[HookName].ts
│   │       │       ├── use[HookName].types.ts         # optional
│   │       │       └── use[HookName].test.ts          # optional
│   │       ├── services/
│   │       │   └── [serviceName]Service/
│   │       │       ├── [serviceName]Service.ts
│   │       │       ├── [serviceName]Service.types.ts  # optional
│   │       │       └── [serviceName]Service.test.ts   # optional
│   │       ├── utils/
│   │       │   └── [utilName]/
│   │       │       ├── [utilName].ts
│   │       │       ├── [utilName].types.ts            # optional
│   │       │       └── [utilName].test.ts             # optional
│   │       ├── schemas.ts
│   │       ├── types.ts
│   │       ├── index.ts                       # public API (client)
│   │       └── server.ts                      # public API (server)
│   │
│   ├── shared/                                # same folder pattern
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── api/
│   │   ├── services/
│   │   ├── utils/
│   │   ├── config/
│   │   └── types/
│   │
│   └── proxy.ts
│
├── e2e/
├── public/
├── .storybook/
├── next.config.ts
└── tsconfig.json
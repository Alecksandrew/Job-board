import type { INestApplication } from "@nestjs/common";
import type { AuthenticatedUser } from "../../src/auth/auth.types";
import { PrismaService } from "../../src/prisma/prisma.service";

export interface MockUserDelegate {
  findUnique: jest.Mock<Promise<AuthenticatedUser | null>, [unknown]>;
  create: jest.Mock<Promise<AuthenticatedUser>, [unknown]>;
  update: jest.Mock<Promise<AuthenticatedUser>, [unknown]>;
}

export interface InMemoryPrismaUserMock {
  users: Map<string, AuthenticatedUser>;
  delegate: MockUserDelegate;
  reset: () => void;
}

export function createMockPrismaUserDelegate(): MockUserDelegate {
  return {
    findUnique: jest.fn<Promise<AuthenticatedUser | null>, [unknown]>(),
    create: jest.fn<Promise<AuthenticatedUser>, [unknown]>(),
    update: jest.fn<Promise<AuthenticatedUser>, [unknown]>(),
  };
}

export function createInMemoryPrismaUserMock(): InMemoryPrismaUserMock {
  const users = new Map<string, AuthenticatedUser>();
  const delegate = createMockPrismaUserDelegate();

  const reset = (): void => {
    users.clear();
    delegate.findUnique.mockReset();
    delegate.create.mockReset();
    delegate.update.mockReset();

    delegate.findUnique.mockImplementation(async (args: unknown) => {
      const { where } = args as { where: { id: string } };
      const existing = users.get(where.id);
      return existing ? { ...existing } : null;
    });

    delegate.create.mockImplementation(async (args: unknown) => {
      const { data } = args as { data: AuthenticatedUser };
      const row: AuthenticatedUser = {
        id: data.id,
        email: data.email,
        role: data.role,
      };
      users.set(row.id, row);
      return { ...row };
    });

    delegate.update.mockImplementation(async (args: unknown) => {
      const { where, data } = args as {
        where: { id: string };
        data: Partial<AuthenticatedUser>;
      };
      const existing = users.get(where.id);
      if (!existing) {
        throw new Error("Mock record not found");
      }
      const next: AuthenticatedUser = {
        id: existing.id,
        email: data.email ?? existing.email,
        role: data.role ?? existing.role,
      };
      users.set(next.id, next);
      return { ...next };
    });
  };

  reset();

  return { users, delegate, reset };
}

export function stubPrismaLifecycle(): { restore: () => void } {
  const onModuleInitSpy = jest.spyOn(PrismaService.prototype, "onModuleInit").mockResolvedValue();
  const onModuleDestroySpy = jest
    .spyOn(PrismaService.prototype, "onModuleDestroy")
    .mockResolvedValue();

  return {
    restore: () => {
      onModuleInitSpy.mockRestore();
      onModuleDestroySpy.mockRestore();
    },
  };
}

export function attachMockPrismaUser(app: INestApplication, delegate: MockUserDelegate): void {
  Object.defineProperty(app.get(PrismaService), "user", {
    value: delegate,
    configurable: true,
    writable: true,
  });
}

export function expectNoUserQueries(delegate: MockUserDelegate): void {
  expect(delegate.findUnique).not.toHaveBeenCalled();
  expect(delegate.create).not.toHaveBeenCalled();
  expect(delegate.update).not.toHaveBeenCalled();
}

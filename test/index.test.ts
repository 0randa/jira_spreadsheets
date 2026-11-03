import { expect, test, vi } from "vitest";

// only the registration matters here, the resolver files load their deps
const { defined } = vi.hoisted(() => ({ defined: new Set<string>() }));
vi.mock("@forge/resolver", () => ({
  default: class {
    define(name: string) {
      defined.add(name);
    }
    getDefinitions() {
      return () => undefined;
    }
  },
}));
vi.mock("@forge/api", () => ({ default: {}, route: () => "" }));
vi.mock("@forge/realtime", () => ({}));
vi.mock("@forge/sql", () => {
  const runner = { enqueue: () => runner, run: async () => [] };
  return { sql: {}, migrationRunner: runner };
});
await import("../src/index");

test("every resolver file is registered, including the newest ones", () => {
  for (const name of [
    "getSheet",
    "refreshSheet",
    "saveRowInputs",
    "setFromJiraFilter",
    "importCsv",
    "getRealtimeToken",
  ]) {
    expect(defined.has(name), name).toBe(true);
  }
});

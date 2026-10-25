import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const { addSheet, ensureMigrated } = vi.hoisted(() => ({
  addSheet: vi.fn(),
  ensureMigrated: vi.fn(),
}));
vi.mock("../../src/services/sheet", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/services/sheet")>(),
  addSheet,
}));
vi.mock("../../src/repositories/migrations", () => ({ ensureMigrated }));
vi.mock("../../src/repositories/sheets", () => ({}));
vi.mock("../../src/repositories/cells", () => ({}));

import { createSheet } from "../../src/resolvers/sheet";

const request = (payload: unknown): Request => ({
  payload,
  context: { extension: { project: { id: "10000", key: "TEST" } } },
} as Request);

beforeEach(() => vi.clearAllMocks());

test("creation forwards configuration and uses the trusted project context", async () => {
  const config = { sprintId: 42 };
  const response = { sheet: { id: "s1", name: "Sheet 1", type: "sprint_capacity", order: 0 } };
  addSheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "sprint_capacity", config, projectId: "other" })))
    .toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(addSheet).toHaveBeenCalledWith("10000", "sprint_capacity", expect.any(Object), config);
});

test.each([undefined, null, [], "blank", 42])("malformed creation payload is rejected: %s", async payload => {
  await expect(createSheet(request(payload))).rejects.toThrow("requires an object payload");
  expect(ensureMigrated).not.toHaveBeenCalled();
  expect(addSheet).not.toHaveBeenCalled();
});

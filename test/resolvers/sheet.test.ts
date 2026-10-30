import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const { addSheet, addCapacitySheet, ensureMigrated, searchCapacityIssues } =
  vi.hoisted(() => ({
    addSheet: vi.fn(),
    addCapacitySheet: vi.fn(),
    ensureMigrated: vi.fn(),
    searchCapacityIssues: vi.fn(),
  }));
vi.mock("../../src/services/sheet", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/services/sheet")>(),
  addSheet,
}));
vi.mock("../../src/services/capacity", () => ({ addCapacitySheet }));
vi.mock("../../src/clients/jira", () => ({ searchCapacityIssues }));
vi.mock("../../src/repositories/migrations", () => ({ ensureMigrated }));
vi.mock("../../src/repositories/sheets", () => ({}));
vi.mock("../../src/repositories/cells", () => ({}));
vi.mock("../../src/repositories/jiraRows", () => ({}));

import { createSheet } from "../../src/resolvers/sheet";

const request = (payload: unknown): Request => ({
  payload,
  context: { extension: { project: { id: "10000", key: "TEST" } } },
} as Request);

beforeEach(() => vi.clearAllMocks());

test("creation forwards configuration and uses the trusted project context", async () => {
  const response = { sheet: { id: "s1", name: "Sheet 1", type: "blank", order: 0 } };
  addSheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "blank", projectId: "other" })))
    .toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(addSheet).toHaveBeenCalledWith("10000", "blank", expect.any(Object), undefined);
  expect(addCapacitySheet).not.toHaveBeenCalled();
});

test("sprint capacity creation fills its rows from Jira", async () => {
  const config = { sprintId: 42 };
  const response = { sheet: { id: "s1", name: "Sheet 1", type: "sprint_capacity", order: 0 } };
  addCapacitySheet.mockResolvedValueOnce(response);
  expect(await createSheet(request({ type: "sprint_capacity", config, projectId: "other" })))
    .toEqual(response);
  expect(addCapacitySheet).toHaveBeenCalledWith(
    "10000",
    config,
    expect.any(Object),
    searchCapacityIssues,
  );
  expect(addSheet).not.toHaveBeenCalled();
});

test.each([undefined, null, [], "blank", 42])("malformed creation payload is rejected: %s", async payload => {
  await expect(createSheet(request(payload))).rejects.toThrow("requires an object payload");
  expect(ensureMigrated).not.toHaveBeenCalled();
  expect(addSheet).not.toHaveBeenCalled();
});

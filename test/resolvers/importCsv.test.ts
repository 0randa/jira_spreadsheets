import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const { importProjectCsv, ensureMigrated, notifySheet } = vi.hoisted(() => ({
  importProjectCsv: vi.fn(),
  ensureMigrated: vi.fn(),
  notifySheet: vi.fn(),
}));

vi.mock("../../src/services/importCsv", () => ({ importProjectCsv }));
vi.mock("../../src/clients/realtime", () => ({ notifySheet }));
vi.mock("../../src/repositories/migrations", () => ({ ensureMigrated }));
vi.mock("../../src/repositories/sheets", () => ({}));
vi.mock("../../src/repositories/cells", () => ({}));
vi.mock("../../src/repositories/importCsv", () => ({
  removeImportData: vi.fn(),
}));

import { importCsv } from "../../src/resolvers/importCsv";

const request = (payload: unknown): Request =>
  ({
    payload,
    context: {
      accountId: "viewer",
      extension: { project: { id: "10000", key: "TEST" } },
    },
  }) as Request;

beforeEach(() => vi.clearAllMocks());

test("import resolver obtains project and user from context and returns persistence acknowledgement", async () => {
  const payload = {
    fileName: "report.csv",
    cells: [],
    projectId: "attacker",
    accountId: "attacker",
  };
  const response = {
    sheet: { id: "new", name: "Sheet 1", type: "import_csv", order: 0 },
    importedCells: 0,
  };
  importProjectCsv.mockResolvedValueOnce(response);
  expect(await importCsv(request(payload))).toEqual(response);
  expect(ensureMigrated).toHaveBeenCalledOnce();
  expect(importProjectCsv).toHaveBeenCalledWith(
    "10000",
    "viewer",
    payload,
    expect.objectContaining({
      removeImportData: expect.any(Function),
    }),
  );
  expect(notifySheet).toHaveBeenCalledExactlyOnceWith("10000", "new", "tabs_changed");
});

test("missing project context rejects before migration or import", async () => {
  await expect(
    importCsv({ payload: {}, context: {} } as Request),
  ).rejects.toThrow("No Jira project");
  expect(ensureMigrated).not.toHaveBeenCalled();
  expect(importProjectCsv).not.toHaveBeenCalled();
});

test("validation and persistence failures are not converted into success responses", async () => {
  importProjectCsv.mockRejectedValueOnce(new Error("Invalid imported cell"));
  await expect(
    importCsv(request({ fileName: "report.csv", cells: [] })),
  ).rejects.toThrow("Invalid imported cell");
  const failure = {
    error: {
      code: "IMPORT_CLEANUP_INCOMPLETE",
      message: "Cleanup failed",
      sheetId: "new",
    },
  };
  importProjectCsv.mockResolvedValueOnce(failure);
  expect(
    await importCsv(request({ fileName: "report.csv", cells: [] })),
  ).toEqual(failure);
  expect(notifySheet).not.toHaveBeenCalled();
});

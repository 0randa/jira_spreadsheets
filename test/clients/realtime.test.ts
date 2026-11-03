import { afterEach, beforeEach, expect, test, vi } from "vitest";

const { publishGlobal, signRealtimeToken } = vi.hoisted(() => ({
  publishGlobal: vi.fn(),
  signRealtimeToken: vi.fn(),
}));
vi.mock("@forge/realtime", () => ({ publishGlobal, signRealtimeToken }));

import { notifySheet, signSubscribeToken } from "../../src/clients/realtime";

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  publishGlobal.mockReset();
  signRealtimeToken.mockReset();
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  logged.mockRestore();
});

test("the subscribe token is subscribe only, for the project's channel", async () => {
  signRealtimeToken.mockResolvedValue({ token: "t", expiresAt: 99 });

  expect(await signSubscribeToken("10000")).toEqual({
    channel: "sheets:10000",
    token: "t",
    expiresAt: 99,
  });
  expect(signRealtimeToken).toHaveBeenCalledWith(
    "sheets:10000",
    { projectId: "10000" },
    ["subscribe"],
  );
});

test("no token from forge is an error", async () => {
  signRealtimeToken.mockResolvedValue({
    token: null,
    expiresAt: null,
    errors: ["rate limited"],
  });

  await expect(signSubscribeToken("10000")).rejects.toThrow(
    "Could not sign a realtime token.",
  );
});

test("notify publishes ids only with a publish-only token", async () => {
  signRealtimeToken.mockResolvedValue({ token: "p", expiresAt: 99 });
  publishGlobal.mockResolvedValue({ eventId: "e", eventTimestamp: "1" });

  await notifySheet("10000", "sheet-1", "cell_changed");

  // same claims as the subscribe token, or the events never match
  expect(signRealtimeToken).toHaveBeenCalledWith(
    "sheets:10000",
    { projectId: "10000" },
    ["publish"],
  );
  expect(publishGlobal).toHaveBeenCalledWith(
    "sheets:10000",
    { type: "cell_changed", sheetId: "sheet-1" },
    { token: "p" },
  );
  expect(logged).not.toHaveBeenCalled();
});

test("a publish that throws is logged and doesn't fail the caller", async () => {
  signRealtimeToken.mockResolvedValue({ token: "p", expiresAt: 99 });
  publishGlobal.mockRejectedValue(new Error("network down"));

  await expect(
    notifySheet("10000", "sheet-1", "jira_changed"),
  ).resolves.toBeUndefined();
  expect(logged).toHaveBeenCalledWith(
    "Realtime notify for sheet sheet-1 failed: network down",
  );
});

test("a publish with errors, or no token, is logged too", async () => {
  signRealtimeToken.mockResolvedValueOnce({ token: "p", expiresAt: 99 });
  publishGlobal.mockResolvedValueOnce({
    eventId: null,
    eventTimestamp: null,
    errors: ["rate limited"],
  });
  await notifySheet("10000", "sheet-1", "cell_changed");

  signRealtimeToken.mockResolvedValueOnce({
    token: null,
    expiresAt: null,
    errors: ["rate limited"],
  });
  await notifySheet("10000", "sheet-1", "cell_changed");

  expect(logged).toHaveBeenCalledTimes(2);
  expect(publishGlobal).toHaveBeenCalledTimes(1);
});

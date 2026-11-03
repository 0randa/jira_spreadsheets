import type { Request } from "@forge/resolver";
import { beforeEach, expect, test, vi } from "vitest";

const { signSubscribeToken } = vi.hoisted(() => ({
  signSubscribeToken: vi.fn(),
}));
vi.mock("../../src/clients/realtime", () => ({ signSubscribeToken }));

import { getRealtimeToken } from "../../src/resolvers/realtime";

const request = (payload: unknown) =>
  ({
    payload,
    context: {
      accountId: "user-1",
      extension: { project: { id: "10000", key: "MSD" } },
    },
  }) as unknown as Request;

beforeEach(() => {
  signSubscribeToken.mockReset();
});

test("signs for the context's project and ignores the payload", async () => {
  const token = { channel: "sheets:10000", token: "t", expiresAt: 99 };
  signSubscribeToken.mockResolvedValue(token);

  expect(await getRealtimeToken(request({ projectId: "20000" }))).toEqual(
    token,
  );
  expect(signSubscribeToken).toHaveBeenCalledWith("10000");
});

test("fails outside a project page", async () => {
  await expect(
    getRealtimeToken({ payload: {}, context: {} } as unknown as Request),
  ).rejects.toThrow("No Jira project in context.");
  expect(signSubscribeToken).not.toHaveBeenCalled();
});

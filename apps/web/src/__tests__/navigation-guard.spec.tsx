import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

import api, { ApiError } from "@/lib/api";
import {
  __resetNavigationGuardsForTests,
  guardRouter,
  interceptNavigation,
  navigateUnguarded,
  registerNavigationInterceptor,
} from "@/lib/navigation-guard";
import {
  discardWorkflow,
  discardWorkflowOnLeave,
  flushPendingWorkflowDiscards,
  newWorkflowId,
  readPendingWorkflowDiscards,
  saveHeldImage,
} from "@/lib/thumbnail/hold-api";
import { isValidWorkflowId } from "@creator-hub/shared-types";

const apiMock = vi.mocked(api);

function fakeRouter() {
  return {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  };
}

describe("navigation guard registry", () => {
  afterEach(() => __resetNavigationGuardsForTests());

  it("lets navigation through without guards", () => {
    const raw = fakeRouter();
    guardRouter(raw as any).push("/assets");
    expect(raw.push).toHaveBeenCalledWith("/assets", undefined);
  });

  it("asks the active guards before push/replace", () => {
    const raw = fakeRouter();
    const guarded = guardRouter(raw as any);
    const interceptor = vi.fn(() => true);
    const unregister = registerNavigationInterceptor(interceptor);

    guarded.push("/credits");
    guarded.replace("/dashboard");
    expect(interceptor).toHaveBeenNthCalledWith(1, "/credits", "push");
    expect(interceptor).toHaveBeenNthCalledWith(2, "/dashboard", "replace");
    expect(raw.push).not.toHaveBeenCalled();
    expect(raw.replace).not.toHaveBeenCalled();

    unregister();
    guarded.push("/credits");
    expect(raw.push).toHaveBeenCalledTimes(1);
  });

  it("a guard may decline (e.g. same page)", () => {
    const raw = fakeRouter();
    registerNavigationInterceptor(() => false);
    guardRouter(raw as any).push("/x");
    expect(raw.push).toHaveBeenCalled();
  });

  it("confirmed navigations bypass the guards", () => {
    const raw = fakeRouter();
    const guarded = guardRouter(raw as any);
    registerNavigationInterceptor(() => true);
    navigateUnguarded(() => guarded.push("/assets"));
    expect(raw.push).toHaveBeenCalledWith("/assets", undefined);
    // Only for that call.
    expect(interceptNavigation("/assets", "push")).toBe(true);
  });

  it("keeps the router's other methods", () => {
    const raw = fakeRouter();
    const guarded = guardRouter(raw as any);
    guarded.back();
    guarded.refresh();
    expect(raw.back).toHaveBeenCalled();
    expect(raw.refresh).toHaveBeenCalled();
  });
});

describe("hold API client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("creates session ids the API accepts", () => {
    const a = newWorkflowId();
    expect(isValidWorkflowId(a)).toBe(true);
    expect(newWorkflowId()).not.toBe(a);
  });

  it("saves a held variation, discarding the rest by default", async () => {
    apiMock.post.mockResolvedValue({
      success: true,
      data: { asset: { id: "a1" }, discarded: 2 },
    });
    expect(await saveHeldImage("held-1")).toEqual({
      asset: { id: "a1" },
      discarded: 2,
    });
    expect(apiMock.post).toHaveBeenCalledWith(
      "/tools/thumbnail-generator/holds/held-1/save",
      { discardOthers: true },
    );
  });

  it("discards a session", async () => {
    apiMock.delete.mockResolvedValue({ data: { discarded: 3 } });
    expect(await discardWorkflow("wf-0123456789")).toBe(3);
    expect(apiMock.delete).toHaveBeenCalledWith(
      "/tools/thumbnail-generator/workflows/wf-0123456789",
    );
  });

  it("discards on leave with keepalive and forgets it once confirmed", async () => {
    apiMock.delete.mockResolvedValue({ data: { discarded: 1 } });
    discardWorkflowOnLeave("wf-0123456789");
    expect(apiMock.delete).toHaveBeenCalledWith(
      "/tools/thumbnail-generator/workflows/wf-0123456789",
      { keepalive: true },
    );
    expect(readPendingWorkflowDiscards()).toEqual(["wf-0123456789"]);
    await vi.waitFor(() => expect(readPendingWorkflowDiscards()).toEqual([]));
  });

  it("retries discards the browser dropped, on the next visit", async () => {
    apiMock.delete.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    discardWorkflowOnLeave("wf-aaaaaaaa");
    await new Promise((r) => setTimeout(r, 0));
    expect(readPendingWorkflowDiscards()).toEqual(["wf-aaaaaaaa"]);

    apiMock.delete.mockResolvedValueOnce({ data: { discarded: 1 } });
    expect(await flushPendingWorkflowDiscards()).toEqual(["wf-aaaaaaaa"]);
    expect(readPendingWorkflowDiscards()).toEqual([]);
  });

  it("keeps pending discards that still fail, drops gone ones", async () => {
    localStorage.setItem(
      "ch.thumbnail.pendingHoldDiscards",
      JSON.stringify(["wf-bbbbbbbb", "wf-cccccccc"]),
    );
    apiMock.delete
      .mockRejectedValueOnce(new ApiError(500, "boom"))
      .mockRejectedValueOnce(new ApiError(404, "gone"));
    expect(await flushPendingWorkflowDiscards()).toEqual(["wf-cccccccc"]);
    expect(readPendingWorkflowDiscards()).toEqual(["wf-bbbbbbbb"]);
  });
});

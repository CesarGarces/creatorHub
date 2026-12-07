/**
 * Games → Live Roulette (ARCHITECTURE.md §14j), web side: share-link and
 * session bookkeeping, the configuration form's builders, and the wheel.
 * The engine itself is covered by packages/live-engine.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { validateRouletteConfig } from "@creator-hub/live-engine/client";
import {
  forgetLiveRoom,
  joinTokenFromHash,
  listLiveRooms,
  liveSocketUrl,
  loadHostToken,
  loadViewerToken,
  rememberLiveRoom,
  saveHostToken,
  saveViewerToken,
  type LiveRoomSummary,
} from "@/lib/live/sessions";
import {
  previewConfig,
  toConfigInput,
  type RouletteFormValue,
} from "@/components/games/roulette-config-form";
import { RouletteWheel } from "@/components/live/roulette-wheel";

const room = (
  roomId: string,
  expiresAt = Date.now() + 60_000,
): LiveRoomSummary => ({
  roomId,
  title: `Room ${roomId}`,
  mode: "text",
  segmentCount: 4,
  shareUrl: `https://app.test/live/${roomId}#t=tok`,
  expiresAt,
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("share link + sessions", () => {
  it("reads the join token from the #fragment only", () => {
    expect(joinTokenFromHash("#t=abc.def")).toBe("abc.def");
    expect(joinTokenFromHash("")).toBeNull();
    expect(joinTokenFromHash("#x=1")).toBeNull();
    expect(joinTokenFromHash(`#t=${"a".repeat(2000)}`)).toBeNull();
  });

  describe("socket url", () => {
    const original = process.env.NEXT_PUBLIC_API_URL;
    afterEach(() => {
      process.env.NEXT_PUBLIC_API_URL = original;
    });

    it("is the /live namespace on the API origin", () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      expect(liveSocketUrl()).toBe("http://localhost:3001/live");
      process.env.NEXT_PUBLIC_API_URL = "https://api.creatorhub.io/api/v1";
      expect(liveSocketUrl()).toBe("https://api.creatorhub.io/live");
    });
  });

  it("keeps the creator's live roulettes newest first, drops expired ones", () => {
    for (let i = 0; i < 12; i++) rememberLiveRoom(room(`r${i}`));
    rememberLiveRoom(room("old", Date.now() - 1));
    const rooms = listLiveRooms();
    expect(rooms).toHaveLength(10);
    expect(rooms[0]!.roomId).toBe("r11");
    expect(rooms.some((r) => r.roomId === "old")).toBe(false);
  });

  it("host control tokens stay in this tab (sessionStorage), never localStorage", () => {
    rememberLiveRoom(room("r1"));
    saveHostToken("r1", "host-secret");
    expect(loadHostToken("r1")).toBe("host-secret");
    expect(JSON.stringify({ ...localStorage })).not.toContain("host-secret");
    forgetLiveRoom("r1");
    expect(loadHostToken("r1")).toBeNull();
    expect(listLiveRooms()).toEqual([]);
  });

  it("remembers a viewer's identity per room (reload = same person)", () => {
    saveViewerToken("r1", "viewer-token");
    expect(loadViewerToken("r1")).toBe("viewer-token");
    expect(loadViewerToken("r2")).toBeNull();
  });
});

describe("roulette form → config", () => {
  const base: RouletteFormValue = {
    mode: "text",
    title: "Donations",
    colors: [],
    slots: ["donate $1", "donate $2", "donate $5"],
    spinDurationSec: 8,
  };

  it("text mode sends the slots as typed and the duration in ms", () => {
    const input = toConfigInput(base);
    expect(input).toEqual({
      mode: "text",
      title: "Donations",
      slots: ["donate $1", "donate $2", "donate $5"],
      spinDurationMs: 8000,
    });
    expect(validateRouletteConfig(input).ok).toBe(true);
  });

  it("colors mode sends captions only when written", () => {
    const input = toConfigInput({
      ...base,
      mode: "colors",
      colors: [
        { color: "#dc2626", label: "Rojo" },
        { color: "#111827", label: "  " },
      ],
    });
    expect(input).toMatchObject({
      colors: [{ color: "#dc2626", label: "Rojo" }, "#111827"],
    });
    expect(validateRouletteConfig(input).ok).toBe(true);
  });

  it("the preview always shows one segment per slot (empty ones as placeholders), at least two", () => {
    const p = previewConfig(
      { ...base, slots: ["Pizza", ""] },
      null,
      (n) => `Option ${n}`,
    );
    expect(p.segments.map((s) => s.label)).toEqual(["Pizza", "Option 2"]);
    const one = previewConfig(
      { ...base, mode: "colors", colors: [{ color: "#fff", label: "" }] },
      null,
      String,
    );
    expect(one.segments).toHaveLength(2);
    const many = previewConfig(
      { ...base, slots: new Array(150).fill("") },
      null,
      String,
    );
    expect(many.segments).toHaveLength(150);
  });

  it("uses the validated config as soon as the form is valid", () => {
    const validated = validateRouletteConfig(toConfigInput(base));
    if (!validated.ok) throw new Error();
    expect(previewConfig(base, validated.value, String)).toBe(validated.value);
  });
});

describe("RouletteWheel", () => {
  const config = (n: number) => {
    const r = validateRouletteConfig({
      mode: "text",
      slots: Array.from({ length: n }, (_, i) => `slot ${i + 1}`),
    });
    if (!r.ok) throw new Error();
    return r.value;
  };

  it("draws one slice per segment with its label", () => {
    const { container } = render(<RouletteWheel config={config(6)} />);
    expect(container.querySelectorAll("path[data-segment]")).toHaveLength(6);
    expect(container.textContent).toContain("slot 1");
    expect(container.querySelector("image")?.getAttribute("href")).toBe(
      "/logo_white.png",
    );
  });

  it("scales to 1,000 slices and hides unreadable labels", () => {
    const { container } = render(<RouletteWheel config={config(1000)} />);
    expect(container.querySelectorAll("path[data-segment]")).toHaveLength(1000);
    expect(container.querySelectorAll("text")).toHaveLength(0);
  });

  it("highlights the winner and dims the rest — but not while spinning", () => {
    const { container, rerender } = render(
      <RouletteWheel config={config(6)} highlightIndex={2} />,
    );
    expect(container.querySelector("[data-highlight='2']")).not.toBeNull();
    const dimmed = [...container.querySelectorAll("path[data-segment]")].filter(
      (p) => p.getAttribute("opacity") === "0.3",
    );
    expect(dimmed).toHaveLength(5);
    const spin = {
      spinId: "s",
      configVersion: 1,
      segmentCount: 6,
      winningIndex: 2,
      fromRotation: 0,
      toRotation: 2000,
      startsAt: Date.now(),
      durationMs: 6000,
      easing: "ease-out-quart" as const,
    };
    rerender(
      <RouletteWheel config={config(6)} highlightIndex={2} spin={spin} />,
    );
    expect(container.querySelector("[data-highlight]")).toBeNull();
  });

  it("rests at the given rotation", () => {
    const { container } = render(
      <RouletteWheel config={config(6)} rotation={123} />,
    );
    const rotor = container.querySelector("path[data-segment]")!.parentElement!;
    expect(rotor.getAttribute("transform")).toBe("rotate(123.000 500 500)");
  });
});

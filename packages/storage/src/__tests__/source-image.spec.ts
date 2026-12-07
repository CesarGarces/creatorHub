import { beforeEach, describe, expect, it, vi } from "vitest";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup }));

import {
  InvalidSourceImageError,
  assertPublicImageUrl,
  decodeImageDataUri,
  fetchPublicImage,
  isPrivateAddress,
  splitStoragePath,
} from "../source-image";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

function imageResponse(
  body: Buffer,
  init: {
    status?: number;
    type?: string;
    headers?: Record<string, string>;
  } = {},
) {
  return new Response(body, {
    status: init.status ?? 200,
    headers: { "content-type": init.type ?? "image/png", ...init.headers },
  });
}

describe("decodeImageDataUri", () => {
  it("decodes a base64 PNG upload", () => {
    const out = decodeImageDataUri(
      `data:image/png;base64,${PNG.toString("base64")}`,
    );
    expect(out.mimeType).toBe("image/png");
    expect(out.buffer.equals(PNG)).toBe(true);
  });

  it.each([
    ["not a data uri", "hello"],
    ["svg (can carry scripts)", "data:image/svg+xml;base64,PHN2Zz4="],
    ["gif", `data:image/gif;base64,${PNG.toString("base64")}`],
    ["empty", "data:image/png;base64,"],
  ])("rejects %s", (_label, value) => {
    expect(() => decodeImageDataUri(value)).toThrow(InvalidSourceImageError);
  });

  it("rejects images over the size limit before decoding", () => {
    const huge = "A".repeat(15 * 1024 * 1024);
    expect(() => decodeImageDataUri(`data:image/png;base64,${huge}`)).toThrow(
      /too large/,
    );
  });
});

describe("isPrivateAddress", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.1.2.3", true],
    ["172.20.0.1", true],
    ["192.168.1.1", true],
    ["169.254.169.254", true],
    ["100.64.0.1", true],
    ["::1", true],
    ["fd00::1", true],
    ["::ffff:10.0.0.1", true],
    ["8.8.8.8", false],
    ["2606:4700:4700::1111", false],
  ])("%s → %s", (ip, expected) => {
    expect(isPrivateAddress(ip)).toBe(expected);
  });
});

describe("assertPublicImageUrl", () => {
  beforeEach(() => lookup.mockReset());

  it("accepts https URLs that resolve to public addresses", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    await expect(
      assertPublicImageUrl("https://example.com/a.png"),
    ).resolves.toBeInstanceOf(URL);
  });

  it.each([
    "http://example.com/a.png",
    "ftp://example.com/a.png",
    "https://user:pw@example.com/a.png",
    "https://localhost/a.png",
    "https://metadata.internal/a.png",
    "https://127.0.0.1/a.png",
    "https://[::1]/a.png",
    "not a url",
  ])("rejects %s", async (url) => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    await expect(assertPublicImageUrl(url)).rejects.toBeInstanceOf(
      InvalidSourceImageError,
    );
  });

  it("rejects hosts that resolve to private addresses (DNS pointing inward)", async () => {
    lookup.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    await expect(
      assertPublicImageUrl("https://evil.example/a.png"),
    ).rejects.toThrow(/publicly reachable/);
  });
});

describe("fetchPublicImage", () => {
  beforeEach(() => {
    lookup.mockReset();
    lookup.mockImplementation(async (host: string) =>
      host === "internal.example"
        ? [{ address: "192.168.0.10", family: 4 }]
        : [{ address: "93.184.216.34", family: 4 }],
    );
  });

  it("downloads a public image", async () => {
    const fetchImpl = vi.fn(async () => imageResponse(PNG));
    const out = await fetchPublicImage("https://cdn.example/a.png", fetchImpl);
    expect(out.buffer.equals(PNG)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("checks every redirect hop against the SSRF guard", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://internal.example/secret" },
        }),
    );
    await expect(
      fetchPublicImage("https://cdn.example/a.png", fetchImpl),
    ).rejects.toThrow(/publicly reachable/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects non-image responses and oversized bodies", async () => {
    await expect(
      fetchPublicImage(
        "https://cdn.example/a.png",
        vi.fn(async () => imageResponse(PNG, { type: "text/html" })),
      ),
    ).rejects.toThrow(/PNG, JPEG or WebP/);

    await expect(
      fetchPublicImage(
        "https://cdn.example/a.png",
        vi.fn(async () =>
          imageResponse(PNG, { headers: { "content-length": "999999999" } }),
        ),
      ),
    ).rejects.toThrow(/too large/);
  });

  it("surfaces HTTP errors", async () => {
    await expect(
      fetchPublicImage(
        "https://cdn.example/a.png",
        vi.fn(async () => imageResponse(PNG, { status: 404 })),
      ),
    ).rejects.toThrow(/404/);
  });
});

describe("splitStoragePath", () => {
  it("splits bucket/key paths", () => {
    expect(splitStoragePath("bucket/u1/a.png")).toEqual({
      bucket: "bucket",
      key: "u1/a.png",
    });
    expect(splitStoragePath("nokey")).toBeNull();
  });
});

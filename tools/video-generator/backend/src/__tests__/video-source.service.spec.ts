import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadRequestException, NotFoundException } from "@nestjs/common";

const prisma = vi.hoisted(() => ({
  heldImage: { findFirst: vi.fn() },
  generatedImage: { findFirst: vi.fn() },
}));
const fetchPublicImage = vi.hoisted(() => vi.fn());

vi.mock("@creator-hub/database", () => ({ prisma }));
vi.mock("@creator-hub/storage", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  StorageService: class {},
  fetchPublicImage,
}));

import { InvalidSourceImageError } from "@creator-hub/storage";
import {
  VideoSourceService,
  legacyImageUrlSource,
  parseVideoSource,
} from "../video-source.service";

const PNG_DATA_URI = `data:image/png;base64,${Buffer.from("png").toString("base64")}`;
const KEY = /^video-sources\/u1\/\d+-[0-9a-f]{8}\.png$/;

function setup() {
  const storage = {
    getDefaultBucket: vi.fn(() => "bucket"),
    copy: vi.fn(async (bucket: string, _src: string, key: string) => ({
      bucket,
      key,
    })),
    uploadBuffer: vi.fn(async (bucket: string, key: string) => ({
      bucket,
      key,
    })),
    delete: vi.fn(async () => undefined),
  };
  return { service: new VideoSourceService(storage as any), storage };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("parseVideoSource", () => {
  it("accepts the four kinds of source", () => {
    expect(parseVideoSource({ kind: "variation", heldImageId: "h1" })).toEqual({
      kind: "variation",
      heldImageId: "h1",
    });
    expect(parseVideoSource({ kind: "asset", assetId: "a1" })).toEqual({
      kind: "asset",
      assetId: "a1",
    });
    expect(parseVideoSource({ kind: "upload", dataUri: PNG_DATA_URI })).toEqual(
      { kind: "upload", dataUri: PNG_DATA_URI },
    );
    expect(
      parseVideoSource({ kind: "url", url: " https://x.test/a.png " }),
    ).toEqual({ kind: "url", url: "https://x.test/a.png" });
    expect(parseVideoSource(undefined)).toBeNull();
    expect(parseVideoSource(null)).toBeNull();
  });

  it.each([
    ["no kind", { heldImageId: "h1" }],
    ["unknown kind", { kind: "video", id: "v" }],
    ["bad id", { kind: "variation", heldImageId: "../etc" }],
    ["missing id", { kind: "asset" }],
    ["upload without data URI", { kind: "upload", dataUri: "https://x" }],
    ["empty url", { kind: "url", url: "  " }],
    ["not an object", "https://x.test/a.png"],
  ])("rejects %s", (_label, raw) => {
    expect(() => parseVideoSource(raw)).toThrow(BadRequestException);
  });

  it("maps the legacy imageUrl field", () => {
    expect(legacyImageUrlSource(PNG_DATA_URI)).toEqual({
      kind: "upload",
      dataUri: PNG_DATA_URI,
    });
    expect(legacyImageUrlSource("https://x.test/a.png")).toEqual({
      kind: "url",
      url: "https://x.test/a.png",
    });
    expect(legacyImageUrlSource(undefined)).toBeNull();
    expect(legacyImageUrlSource("")).toBeNull();
  });
});

describe("VideoSourceService.materialize", () => {
  it("copies a held thumbnail variation into a job-owned object", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findFirst.mockResolvedValue({
      id: "held-1",
      bucket: "bucket",
      key: "holds/u1/wf/held-1.png",
    });

    const source = await service.materialize("u1", {
      kind: "variation",
      heldImageId: "held-1",
    });

    expect(prisma.heldImage.findFirst).toHaveBeenCalledWith({
      where: {
        id: "held-1",
        userId: "u1",
        expiresAt: { gt: expect.any(Date) },
      },
      select: { id: true, bucket: true, key: true },
    });
    expect(storage.copy).toHaveBeenCalledWith(
      "bucket",
      "holds/u1/wf/held-1.png",
      expect.stringMatching(KEY),
    );
    expect(source).toEqual({
      kind: "variation",
      ref: expect.stringMatching(/^bucket\/video-sources\/u1\//),
      origin: { heldImageId: "held-1" },
    });
  });

  it("404s when the variation expired or was discarded", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findFirst.mockResolvedValue(null);
    await expect(
      service.materialize("u1", { kind: "variation", heldImageId: "gone" }),
    ).rejects.toThrow(/no longer available/);
    expect(storage.copy).not.toHaveBeenCalled();
  });

  it("copies a saved image asset of the user", async () => {
    const { service, storage } = setup();
    prisma.generatedImage.findFirst.mockResolvedValue({
      id: "a1",
      url: "bucket/u1/123-thumbnail.png",
      type: "IMAGE",
    });
    const source = await service.materialize("u1", {
      kind: "asset",
      assetId: "a1",
    });
    expect(prisma.generatedImage.findFirst).toHaveBeenCalledWith({
      where: { id: "a1", userId: "u1" },
      select: { id: true, url: true, type: true },
    });
    expect(storage.copy.mock.calls[0]![1]).toBe("u1/123-thumbnail.png");
    expect(source.origin).toEqual({ assetId: "a1" });
  });

  it("refuses video assets and missing assets", async () => {
    const { service } = setup();
    prisma.generatedImage.findFirst.mockResolvedValueOnce({
      id: "v1",
      url: "bucket/u1/v.mp4",
      type: "VIDEO",
    });
    await expect(
      service.materialize("u1", { kind: "asset", assetId: "v1" }),
    ).rejects.toBeInstanceOf(BadRequestException);

    prisma.generatedImage.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.materialize("u1", { kind: "asset", assetId: "nope" }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("downloads legacy http asset URLs through the SSRF-safe fetcher", async () => {
    const { service, storage } = setup();
    prisma.generatedImage.findFirst.mockResolvedValue({
      id: "a2",
      url: "https://cdn.provider.test/a2.png",
      type: "IMAGE",
    });
    fetchPublicImage.mockResolvedValue({
      buffer: Buffer.from("x"),
      mimeType: "image/png",
    });
    await service.materialize("u1", { kind: "asset", assetId: "a2" });
    expect(fetchPublicImage).toHaveBeenCalledWith(
      "https://cdn.provider.test/a2.png",
    );
    expect(storage.uploadBuffer).toHaveBeenCalled();
  });

  it("stores uploads after validating them", async () => {
    const { service, storage } = setup();
    const source = await service.materialize("u1", {
      kind: "upload",
      dataUri: PNG_DATA_URI,
    });
    expect(storage.uploadBuffer).toHaveBeenCalledWith(
      "bucket",
      expect.stringMatching(KEY),
      expect.any(Buffer),
      "image/png",
    );
    expect(source.kind).toBe("upload");

    await expect(
      service.materialize("u1", {
        kind: "upload",
        dataUri: "data:image/svg+xml;base64,PHN2Zz4=",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("turns URL validation failures into 400s with their message", async () => {
    const { service } = setup();
    fetchPublicImage.mockRejectedValue(
      new InvalidSourceImageError(
        "Reference image URL must be publicly reachable.",
      ),
    );
    await expect(
      service.materialize("u1", { kind: "url", url: "https://10.0.0.1/a.png" }),
    ).rejects.toThrow(/publicly reachable/);
  });

  it("404s (not 500) when the stored image can't be copied", async () => {
    const { service, storage } = setup();
    prisma.heldImage.findFirst.mockResolvedValue({
      id: "held-1",
      bucket: "bucket",
      key: "holds/u1/wf/held-1.png",
    });
    storage.copy.mockRejectedValue(new Error("NoSuchKey"));
    await expect(
      service.materialize("u1", { kind: "variation", heldImageId: "held-1" }),
    ).rejects.toThrow(/could not be read/);
  });
});

describe("VideoSourceService.cleanup", () => {
  it("deletes only job-owned source copies", async () => {
    const { service, storage } = setup();
    await service.cleanup("bucket/video-sources/u1/1-abc.png");
    expect(storage.delete).toHaveBeenCalledWith(
      "video-sources/u1/1-abc.png",
      "bucket",
    );
    await service.cleanup("bucket/u1/123-thumbnail.png"); // an asset!
    await service.cleanup(null);
    expect(storage.delete).toHaveBeenCalledTimes(1);
  });

  it("never throws", async () => {
    const { service, storage } = setup();
    storage.delete.mockRejectedValue(new Error("timeout"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      service.cleanup("bucket/video-sources/u1/1-abc.png"),
    ).resolves.toBeUndefined();
  });
});

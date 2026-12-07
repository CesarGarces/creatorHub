import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import {
  isVideoModelCapabilityError,
  isVideoSourceError,
  sameVideoSource,
  toVideoSourceRequest,
  videoSourcePreview,
  type VideoSourceAttachment,
} from "@/lib/video/video-source";
import {
  assetAsVideoSource,
  referenceAsVideoSource,
  variationAsVideoSource,
} from "@/lib/video/send-to-video";
import {
  getVideoCapabilities,
  modelSupports,
  pickCompatibleModel,
  type CapabilityModel,
} from "@/lib/thumbnail/model-capabilities";
import { VIDEO_COPY } from "@/lib/video/video-copy";
import { useVideoStore } from "@/store/video.store";

const VARIATION: VideoSourceAttachment = {
  kind: "variation",
  heldImageId: "held-4",
  previewUrl: "https://cdn/held-4.png",
  variationNumber: 4,
  origin: "thumbnail-generator",
};

describe("video source attachments", () => {
  it("only sends ids/URLs to the API", () => {
    expect(toVideoSourceRequest(VARIATION)).toEqual({
      kind: "variation",
      heldImageId: "held-4",
    });
    expect(
      toVideoSourceRequest({
        kind: "asset",
        assetId: "a1",
        previewUrl: "https://cdn/a1.png",
      }),
    ).toEqual({ kind: "asset", assetId: "a1" });
    expect(
      toVideoSourceRequest({
        kind: "upload",
        dataUri: "data:image/png;base64,A",
      }),
    ).toEqual({ kind: "upload", dataUri: "data:image/png;base64,A" });
    expect(
      toVideoSourceRequest({ kind: "url", url: "https://x.test/a.png" }),
    ).toEqual({ kind: "url", url: "https://x.test/a.png" });
  });

  it("previews every kind and compares attachments", () => {
    expect(videoSourcePreview(VARIATION)).toBe("https://cdn/held-4.png");
    expect(
      videoSourcePreview({
        kind: "upload",
        dataUri: "data:image/png;base64,A",
      }),
    ).toBe("data:image/png;base64,A");
    expect(sameVideoSource(VARIATION, { ...VARIATION, label: "x" })).toBe(true);
    expect(
      sameVideoSource(VARIATION, { ...VARIATION, heldImageId: "other" }),
    ).toBe(false);
    expect(sameVideoSource(null, VARIATION)).toBe(false);
  });

  it("tells image problems from model problems", () => {
    expect(
      isVideoSourceError(
        new ApiError(
          404,
          "The selected variation is no longer available (it expired…)",
        ),
      ),
    ).toBe(true);
    expect(
      isVideoSourceError(
        new ApiError(400, "Reference image is too large (max 10 MB)."),
      ),
    ).toBe(true);
    expect(
      isVideoSourceError(
        new ApiError(
          400,
          'Model "Wan T2V" can\'t start from an image (image-to-video).',
        ),
      ),
    ).toBe(false);
    expect(
      isVideoModelCapabilityError(
        new ApiError(
          400,
          'Model "Wan T2V" can\'t start from an image (image-to-video).',
        ),
      ),
    ).toBe(true);
    expect(
      isVideoModelCapabilityError(
        new ApiError(400, 'Model "Wan I2V" needs a starting image.'),
      ),
    ).toBe(true);
    expect(isVideoModelCapabilityError(new ApiError(500, "boom"))).toBe(false);
  });

  it("builds attachments from thumbnail variations, assets and references", () => {
    expect(
      variationAsVideoSource({ imageId: "held-4", url: "u", number: 4 }),
    ).toEqual({
      kind: "variation",
      heldImageId: "held-4",
      previewUrl: "u",
      variationNumber: 4,
      origin: "thumbnail-generator",
    });
    // A result without server id can't be sent.
    expect(
      variationAsVideoSource({ imageId: "", url: "u", number: 1 }),
    ).toBeNull();
    expect(assetAsVideoSource({ id: "a1", url: "u" })).toMatchObject({
      kind: "asset",
      assetId: "a1",
    });
    expect(
      referenceAsVideoSource({
        kind: "upload",
        url: "data:image/png;base64,A",
      }),
    ).toMatchObject({ kind: "upload", dataUri: "data:image/png;base64,A" });
    expect(
      referenceAsVideoSource({ kind: "url", url: "https://x.test/a.png" }),
    ).toMatchObject({ kind: "url", url: "https://x.test/a.png" });
  });

  it("has every copy key in every locale", () => {
    const keys = Object.keys(VIDEO_COPY.en).sort();
    expect(Object.keys(VIDEO_COPY.es).sort()).toEqual(keys);
    expect(Object.keys(VIDEO_COPY.pt).sort()).toEqual(keys);
  });
});

describe("video model capabilities (client)", () => {
  const t2v: CapabilityModel = {
    providerSlug: "siliconflow-video",
    modelId: "Wan-AI/Wan2.2-T2V-A14B",
    taskType: "video-generation",
    tier: "free",
  };
  const i2v: CapabilityModel = { ...t2v, modelId: "Wan-AI/Wan2.2-I2V-A14B" };
  const seedance: CapabilityModel = {
    providerSlug: "openrouter",
    modelId: "bytedance/seedance-2",
    taskType: "video-generation",
    tier: "pro",
    supportsVision: true,
  };

  it("resolves image-to-video support and picks a compatible model", () => {
    expect(getVideoCapabilities(i2v)).toEqual({
      textToVideo: false,
      imageToVideo: true,
      requiresImage: true,
    });
    expect(modelSupports(t2v, "imageToVideo")).toBe(false);
    expect(modelSupports(seedance, "imageToVideo")).toBe(true);
    expect(
      pickCompatibleModel([t2v, seedance, i2v], "imageToVideo", "PRO"),
    ).toBe(seedance);
    // Pro models are locked on the free plan.
    expect(
      pickCompatibleModel([t2v, seedance, i2v], "imageToVideo", "FREE"),
    ).toBe(i2v);
  });

  it("prefers capabilities sent by the API", () => {
    expect(
      getVideoCapabilities({
        ...t2v,
        videoCapabilities: {
          textToVideo: true,
          imageToVideo: true,
          requiresImage: false,
        },
      }).imageToVideo,
    ).toBe(true);
  });
});

describe("video store", () => {
  beforeEach(() => {
    useVideoStore.setState(useVideoStore.getInitialState(), true);
  });

  it("attaches and clears a starting image", () => {
    useVideoStore.getState().attachSource(VARIATION);
    expect(useVideoStore.getState().source).toEqual(VARIATION);
    useVideoStore.getState().setSourceError("gone");
    useVideoStore.getState().attachSource({ ...VARIATION, heldImageId: "h5" });
    expect(useVideoStore.getState().sourceError).toBeNull(); // new image, new chance
    useVideoStore.getState().clearSource();
    expect(useVideoStore.getState().source).toBeNull();
  });

  it("reset() clears the job but keeps the image, prompt and history", () => {
    const s = useVideoStore.getState();
    s.attachSource(VARIATION);
    s.setPrompt("slow zoom");
    s.addVariation("https://cdn/v1.mp4", "v1");
    s.startGeneration("video-generator", "j1");
    s.setFailed("boom");

    useVideoStore.getState().reset();

    const after = useVideoStore.getState();
    expect(after.status).toBe("IDLE");
    expect(after.error).toBeNull();
    expect(after.source).toEqual(VARIATION);
    expect(after.prompt).toBe("slow zoom");
    expect(after.variations).toHaveLength(1);
  });

  it("a failed generation keeps the image and prompt", () => {
    const s = useVideoStore.getState();
    s.attachSource(VARIATION);
    s.setPrompt("slow zoom");
    s.startGeneration("video-generator", "j1");
    s.setFailed("provider down");
    expect(useVideoStore.getState()).toMatchObject({
      status: "FAILED",
      source: VARIATION,
      prompt: "slow zoom",
    });
  });
});

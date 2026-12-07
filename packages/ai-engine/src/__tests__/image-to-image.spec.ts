import type { AIProvider } from "@creator-hub/shared-types";
import { errorResponse, jsonResponse } from "../__mocks__/http";

const mockOpenAI = {
  imagesGenerate: jest.fn(),
  imagesEdit: jest.fn(),
  toFile: jest.fn(
    async (_buf: Buffer, name: string, opts: { type: string }) => ({
      name,
      type: opts.type,
    }),
  ),
};
jest.mock("openai", () => {
  class APIError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  class OpenAI {
    static APIError = APIError;
    images = {
      generate: mockOpenAI.imagesGenerate,
      edit: mockOpenAI.imagesEdit,
    };
  }
  return { __esModule: true, default: OpenAI, toFile: mockOpenAI.toFile };
});

const mockGenerateContent = jest.fn();
jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

const mockPrisma = { modelMetadata: { findFirst: jest.fn() } };
jest.mock("@creator-hub/database", () => ({ prisma: mockPrisma, Prisma: {} }));

import {
  loadImageInput,
  parseImageDataUri,
  MAX_SOURCE_IMAGE_BYTES,
} from "../providers/image-input";
import {
  SiliconFlowProvider,
  siliconFlowImageField,
} from "../providers/siliconflow.provider";
import { FluxProvider } from "../providers/flux.provider";
import { ZImageTurboProvider } from "../providers/z-image-turbo.provider";
import { StabilityAIProvider } from "../providers/stability-ai.provider";
import { GeminiProvider } from "../providers/gemini.provider";
import { OpenAIImageProvider } from "../providers/openai.provider";
import { MockImageProvider } from "../providers/mock-image.provider";
import { SiliconFlowVideoProvider } from "../providers/siliconflow-video.provider";
import { OpenRouterGateway } from "../gateways/openrouter.gateway";
import { AIEngineService } from "../ai-engine.service";
import { ProviderRegistry } from "../providers/provider-registry";

const SOURCE = `data:image/png;base64,${Buffer.from("source-bytes").toString("base64")}`;

const KEYS = [
  "FLUX_API_KEY",
  "STABILITY_AI_API_KEY",
  "SILICONFLOW_API_KEY",
  "GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "OPENROUTER_API_KEY",
];
const saved: Record<string, string | undefined> = {};
const fetchMock = jest.fn();
const realFetch = global.fetch;

beforeEach(() => {
  for (const key of KEYS) {
    saved[key] = process.env[key];
    process.env[key] = `${key.toLowerCase()}-value`;
  }
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  mockOpenAI.imagesEdit.mockReset();
  mockOpenAI.imagesGenerate.mockReset();
  mockGenerateContent.mockReset();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

function lastJsonBody(): Record<string, unknown> {
  const [, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return JSON.parse(init.body as string);
}

describe("image input loading", () => {
  it("parses data URIs without network access", () => {
    const img = parseImageDataUri(SOURCE)!;
    expect(img.mimeType).toBe("image/png");
    expect(img.buffer.toString()).toBe("source-bytes");
    expect(img.dataUri).toBe(SOURCE);
    expect(parseImageDataUri("https://x/y.png")).toBeNull();
  });

  it("downloads URLs and checks the content type", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(Buffer.from("jpg"), {
        headers: { "content-type": "image/jpeg; charset=binary" },
      }),
    );
    const img = await loadImageInput("https://cdn/x.jpg");
    expect(img.mimeType).toBe("image/jpeg");
    expect(img.dataUri).toMatch(/^data:image\/jpeg;base64,/);

    fetchMock.mockResolvedValueOnce(
      new Response("<html>", { headers: { "content-type": "text/html" } }),
    );
    await expect(loadImageInput("https://cdn/x")).rejects.toThrow(
      /Source image error/,
    );

    fetchMock.mockResolvedValueOnce(errorResponse(403, "denied"));
    await expect(loadImageInput("https://cdn/x")).rejects.toThrow(/403/);
  });

  it("rejects unsupported references and oversized images", async () => {
    await expect(loadImageInput("file:///etc/passwd")).rejects.toThrow(
      /unsupported image reference/,
    );
    const big = Buffer.alloc(MAX_SOURCE_IMAGE_BYTES + 1).toString("base64");
    expect(() => parseImageDataUri(`data:image/png;base64,${big}`)).toThrow(
      /larger than/,
    );
  });
});

describe("SiliconFlow image-to-image", () => {
  it("picks the request field by model family", () => {
    expect(siliconFlowImageField("black-forest-labs/FLUX.1-Kontext-max")).toBe(
      "input_image",
    );
    expect(siliconFlowImageField("Qwen/Qwen-Image-Edit-2509")).toBe("image");
  });

  it("sends the source as `image` for Qwen-Image-Edit", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ images: [{ url: "https://sf/edit.png" }] }),
    );
    await new SiliconFlowProvider().generateImage({
      prompt: "add a hat",
      model: "Qwen/Qwen-Image-Edit-2509",
      imageUrl: SOURCE,
      width: 1280,
      height: 720,
    });
    expect(lastJsonBody()).toEqual({
      model: "Qwen/Qwen-Image-Edit-2509",
      prompt: "add a hat",
      image_size: "1280x720",
      image: SOURCE,
    });
  });

  it("refuses text-only models instead of dropping the image", async () => {
    await expect(
      new SiliconFlowProvider().generateImage({
        prompt: "x",
        model: "Tongyi-MAI/Z-Image-Turbo",
        imageUrl: SOURCE,
      }),
    ).rejects.toThrow(/IMAGE_TO_IMAGE_UNSUPPORTED/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("text-only providers", () => {
  it.each([
    ["flux", () => new FluxProvider()],
    ["z-image-turbo", () => new ZImageTurboProvider()],
  ])("%s rejects a source image", async (_name, make) => {
    await expect(
      make().generateImage({ prompt: "x", imageUrl: SOURCE }),
    ).rejects.toThrow(/does not support image-to-image/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("StabilityAIProvider image-to-image", () => {
  it("uses SD3 image-to-image mode with strength", async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 }),
    );
    await new StabilityAIProvider().generateImage({
      prompt: "watercolor",
      imageUrl: SOURCE,
      strength: 0.35,
      aspectRatio: "16:9",
    });
    const form = (fetchMock.mock.calls[0] as [string, RequestInit])[1]
      .body as FormData;
    expect(form.get("mode")).toBe("image-to-image");
    expect(form.get("strength")).toBe("0.35");
    expect(form.get("image")).toBeInstanceOf(Blob);
    // Not allowed together with image-to-image.
    expect(form.get("aspect_ratio")).toBeNull();
  });

  it("defaults and clamps strength", async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([1]), { status: 200 }),
    );
    await new StabilityAIProvider().generateImage({
      prompt: "p",
      imageUrl: SOURCE,
      strength: 4,
    });
    const form = (fetchMock.mock.calls[0] as [string, RequestInit])[1]
      .body as FormData;
    expect(form.get("strength")).toBe("1");
  });
});

describe("GeminiProvider image-to-image", () => {
  it("sends the source inline with the instruction", async () => {
    mockGenerateContent.mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { data: "T1VU", mimeType: "image/png" } }],
          },
        },
      ],
    });
    const result = await new GeminiProvider().generateImage({
      prompt: "make it night",
      imageUrl: SOURCE,
    });
    const { contents } = mockGenerateContent.mock.calls[0][0];
    expect(contents).toEqual([
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: "image/png",
              data: Buffer.from("source-bytes").toString("base64"),
            },
          },
          { text: "make it night" },
        ],
      },
    ]);
    expect(result.output).toMatchObject({ url: "data:image/png;base64,T1VU" });
  });
});

describe("OpenAIImageProvider image-to-image", () => {
  it("edits with gpt-image-1 through images.edit", async () => {
    mockOpenAI.imagesEdit.mockResolvedValue({
      created: 5,
      data: [{ b64_json: "RURJVA==" }],
    });
    const result = await new OpenAIImageProvider().generateImage({
      prompt: "add snow",
      model: "gpt-image-1",
      imageUrl: SOURCE,
    });
    expect(mockOpenAI.toFile).toHaveBeenCalledWith(
      expect.any(Buffer),
      "source.png",
      { type: "image/png" },
    );
    expect(mockOpenAI.imagesEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gpt-image-1",
        prompt: "add snow",
        image: { name: "source.png", type: "image/png" },
      }),
    );
    expect(mockOpenAI.imagesGenerate).not.toHaveBeenCalled();
    expect(result.output).toMatchObject({
      url: "data:image/png;base64,RURJVA==",
    });
  });

  it("rejects models without an edit endpoint", async () => {
    await expect(
      new OpenAIImageProvider().generateImage({
        prompt: "p",
        model: "dall-e-3",
        imageUrl: SOURCE,
      }),
    ).rejects.toThrow(/IMAGE_TO_IMAGE_UNSUPPORTED/);
    expect(mockOpenAI.imagesEdit).not.toHaveBeenCalled();
  });
});

describe("MockImageProvider image-to-image", () => {
  it("marks edits in the placeholder", async () => {
    jest.useFakeTimers();
    const promise = new MockImageProvider().generateImage({
      prompt: "p",
      imageUrl: SOURCE,
      strength: 0.4,
    });
    jest.advanceTimersByTime(500);
    const result = await promise;
    jest.useRealTimers();
    expect((result.output as { url: string }).url).toContain("Mock+Edit+40");
  });
});

describe("OpenRouterGateway image edit", () => {
  it("edits through chat completions with image output", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        id: "gen-1",
        model: "google/gemini-3.1-flash-image",
        choices: [
          {
            message: {
              content: "",
              images: [
                {
                  type: "image_url",
                  image_url: { url: "data:image/png;base64,T1VU" },
                },
              ],
            },
            finish_reason: "stop",
          },
        ],
      }),
    );

    const res = await new OpenRouterGateway().imageGeneration({
      model: "google/gemini-3.1-flash-image",
      prompt: "red background",
      negativePrompt: "text",
      imageUrl: SOURCE,
      aspectRatio: "16:9",
    });

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/chat\/completions$/);
    expect(lastJsonBody()).toEqual({
      model: "google/gemini-3.1-flash-image",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "red background\n\nAvoid: text" },
            { type: "image_url", image_url: { url: SOURCE } },
          ],
        },
      ],
      modalities: ["image", "text"],
      image_config: { aspect_ratio: "16:9" },
    });
    expect(res.imageUrl).toBe("data:image/png;base64,T1VU");
  });

  it("reports models that return no edited image", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ id: "g", choices: [{ message: { content: "sorry" } }] }),
    );
    await expect(
      new OpenRouterGateway().imageGeneration({
        model: "openai/gpt-image-1-mini",
        prompt: "p",
        imageUrl: SOURCE,
      }),
    ).rejects.toThrow(/IMAGE_TO_IMAGE_UNSUPPORTED/);
  });

  it("keeps text-to-image on the images endpoint", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ id: "g", data: [{ url: "https://or/img.png" }] }),
    );
    await new OpenRouterGateway().imageGeneration({ model: "m", prompt: "p" });
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/images\/generations$/);
  });
});

describe("AIEngineService image-to-image", () => {
  it("forwards the source image and strength to the provider", async () => {
    mockPrisma.modelMetadata.findFirst.mockResolvedValue(null);
    const registry = new ProviderRegistry();
    const generateImage = jest.fn(async () => ({
      id: "r",
      provider: "stability-ai" as AIProvider,
      model: "sd3",
      output: {
        type: "image" as const,
        url: "data:image/png;base64,AA",
        width: 1024,
        height: 1024,
      },
      usage: { credits: 1 },
      latency: 0,
    }));
    registry.register({
      name: "stability-ai",
      supportedTasks: ["image-generation"],
      supportedModels: [],
      validateConfig: () => true,
      generate: jest.fn(),
      generateImage,
    });

    await new AIEngineService(registry).generateImage("p", {
      provider: "stability-ai",
      imageUrl: SOURCE,
      strength: 0.3,
    });

    expect(generateImage).toHaveBeenCalledWith(
      expect.objectContaining({ imageUrl: SOURCE, strength: 0.3 }),
    );
  });
});

describe("SiliconFlowVideoProvider image-to-video guards", () => {
  const provider = new SiliconFlowVideoProvider();

  it("refuses an image for text-to-video models instead of dropping it", async () => {
    await expect(
      provider.generateVideo({
        taskType: "video-generation",
        prompt: "waves",
        model: "Wan-AI/Wan2.2-T2V-A14B" as never,
        parameters: { imageUrl: SOURCE },
      } as never),
    ).rejects.toThrow(/IMAGE_TO_VIDEO_UNSUPPORTED/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires an image for image-to-video models", async () => {
    await expect(
      provider.generateVideo({
        taskType: "video-generation",
        prompt: "waves",
        model: "Wan-AI/Wan2.2-I2V-A14B" as never,
        parameters: {},
      } as never),
    ).rejects.toThrow(/VIDEO_SOURCE_IMAGE_REQUIRED/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

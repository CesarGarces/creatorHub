/**
 * Source images for image-to-image requests arrive as either a data URI
 * (`data:image/png;base64,…`) or an http(s) URL. Providers that upload the
 * image as a file (OpenAI edits, Stability, Gemini inline data) need the raw
 * bytes. Providers that take a URL/base64 string use the value as-is.
 */

export const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;

export interface LoadedImage {
  buffer: Buffer;
  mimeType: string;
  /** Base64 payload without the `data:` prefix. */
  base64: string;
  /** Full data URI. */
  dataUri: string;
}

const DATA_URI = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i;

/** Error thrown when the source image can't be used. */
export class SourceImageError extends Error {
  constructor(message: string) {
    super(`Source image error: ${message}`);
    this.name = "SourceImageError";
  }
}

function fromBuffer(buffer: Buffer, mimeType: string): LoadedImage {
  if (buffer.byteLength === 0) {
    throw new SourceImageError("image is empty");
  }
  if (buffer.byteLength > MAX_SOURCE_IMAGE_BYTES) {
    throw new SourceImageError(
      `image is larger than ${Math.round(MAX_SOURCE_IMAGE_BYTES / 1024 / 1024)} MB`,
    );
  }
  const base64 = buffer.toString("base64");
  return {
    buffer,
    mimeType,
    base64,
    dataUri: `data:${mimeType};base64,${base64}`,
  };
}

/** Parses a base64 data URI without any network access. */
export function parseImageDataUri(value: string): LoadedImage | null {
  const match = DATA_URI.exec(value.trim());
  if (!match) return null;
  const mimeType = match[1]!.toLowerCase();
  const buffer = Buffer.from(match[2]!, "base64");
  return fromBuffer(buffer, mimeType);
}

/** Loads a source image from a data URI or an http(s) URL. */
export async function loadImageInput(source: string): Promise<LoadedImage> {
  const parsed = parseImageDataUri(source);
  if (parsed) return parsed;

  if (!/^https?:\/\//i.test(source)) {
    throw new SourceImageError("unsupported image reference");
  }

  let response: Response;
  try {
    response = await fetch(source, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    throw new SourceImageError(
      `could not download image (${(error as Error).message})`,
    );
  }
  if (!response.ok) {
    throw new SourceImageError(`could not download image (${response.status})`);
  }

  const mimeType = (response.headers.get("content-type") || "image/png")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (!mimeType.startsWith("image/")) {
    throw new SourceImageError(`URL did not return an image (${mimeType})`);
  }

  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_SOURCE_IMAGE_BYTES) {
    throw new SourceImageError(
      `image is larger than ${Math.round(MAX_SOURCE_IMAGE_BYTES / 1024 / 1024)} MB`,
    );
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  return fromBuffer(buffer, mimeType);
}

/** File extension for an image MIME type (for multipart uploads). */
export function extensionForMime(mimeType: string): string {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  return "png";
}

/** Thrown by providers/models that cannot take a source image. */
export function imageToImageUnsupported(target: string): Error {
  return new Error(
    `IMAGE_TO_IMAGE_UNSUPPORTED: ${target} does not support image-to-image editing. Choose a model that supports image editing or remove the source image.`,
  );
}

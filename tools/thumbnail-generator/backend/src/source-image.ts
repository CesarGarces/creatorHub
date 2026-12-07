import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  IMAGE_SOURCE_MAX_BYTES,
  IMAGE_SOURCE_MIME_TYPES,
} from "@creator-hub/shared-types";

/**
 * Helpers for the source image of an image-to-image request.
 *
 * Users can provide a reference image as an upload (data URI) or as a
 * public URL. Both are checked and copied into our storage at request time.
 * The worker then always reads a stable, private copy: presigned URLs don't
 * expire mid-queue, Redis doesn't carry megabytes of base64, and the worker
 * never fetches arbitrary user-supplied URLs.
 */

export class InvalidSourceImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSourceImageError";
  }
}

export interface SourceImagePayload {
  buffer: Buffer;
  mimeType: string;
}

const DATA_URI = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_MB = Math.round(IMAGE_SOURCE_MAX_BYTES / 1024 / 1024);

export function isDataUri(value: string): boolean {
  return /^data:/i.test(value.trim());
}

function assertImage(buffer: Buffer, mimeType: string): SourceImagePayload {
  const mime = mimeType.toLowerCase();
  if (!(IMAGE_SOURCE_MIME_TYPES as readonly string[]).includes(mime)) {
    throw new InvalidSourceImageError(
      "Reference image must be a PNG, JPEG or WebP image.",
    );
  }
  if (buffer.byteLength === 0) {
    throw new InvalidSourceImageError("Reference image is empty.");
  }
  if (buffer.byteLength > IMAGE_SOURCE_MAX_BYTES) {
    throw new InvalidSourceImageError(
      `Reference image is too large (max ${MAX_MB} MB).`,
    );
  }
  return { buffer, mimeType: mime };
}

/** Decodes an uploaded image sent as a base64 data URI. */
export function decodeImageDataUri(value: string): SourceImagePayload {
  const match = DATA_URI.exec(value.trim());
  if (!match) {
    throw new InvalidSourceImageError(
      "Reference image upload is not a valid base64 image.",
    );
  }
  // Reject before decoding: base64 is ~4/3 the decoded size.
  if ((match[2]!.length * 3) / 4 > IMAGE_SOURCE_MAX_BYTES + 4) {
    throw new InvalidSourceImageError(
      `Reference image is too large (max ${MAX_MB} MB).`,
    );
  }
  return assertImage(Buffer.from(match[2]!, "base64"), match[1]!);
}

// ─── SSRF guard ─────────────────────────────────────────────────────────────

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  const [a, b] = parts as [number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast / reserved
  );
}

export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) {
    const v6 = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
    if (mapped) return isPrivateIPv4(mapped[1]!);
    return (
      v6 === "::" ||
      v6 === "::1" ||
      v6.startsWith("fc") ||
      v6.startsWith("fd") ||
      v6.startsWith("fe80") ||
      v6.startsWith("ff")
    );
  }
  return true;
}

/** Throws unless `raw` is an https URL that resolves to public addresses. */
export async function assertPublicImageUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new InvalidSourceImageError("Reference image URL is not valid.");
  }
  if (url.protocol !== "https:") {
    throw new InvalidSourceImageError("Reference image URL must use https.");
  }
  if (url.username || url.password) {
    throw new InvalidSourceImageError(
      "Reference image URL must not contain credentials.",
    );
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new InvalidSourceImageError(
      "Reference image URL must be publicly reachable.",
    );
  }

  const addresses = isIP(host)
    ? [host]
    : await lookup(host, { all: true, verbatim: true })
        .then((list) => list.map((a) => a.address))
        .catch(() => {
          throw new InvalidSourceImageError(
            "Reference image URL host could not be resolved.",
          );
        });

  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new InvalidSourceImageError(
      "Reference image URL must be publicly reachable.",
    );
  }
  return url;
}

/**
 * Downloads a public https image. Redirects are followed by hand so every
 * hop passes the SSRF guard, and the body is capped at the max size.
 */
export async function fetchPublicImage(
  raw: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SourceImagePayload> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicImageUrl(current);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { Accept: "image/*" },
      });
    } catch {
      throw new InvalidSourceImageError(
        "Reference image URL could not be downloaded.",
      );
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) break;
      current = new URL(location, url).toString();
      continue;
    }
    if (!response.ok) {
      throw new InvalidSourceImageError(
        `Reference image URL could not be downloaded (${response.status}).`,
      );
    }

    const mimeType = (response.headers.get("content-type") || "")
      .split(";")[0]!
      .trim();
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > IMAGE_SOURCE_MAX_BYTES) {
      throw new InvalidSourceImageError(
        `Reference image is too large (max ${MAX_MB} MB).`,
      );
    }
    const buffer = await readCapped(response, IMAGE_SOURCE_MAX_BYTES);
    return assertImage(buffer, mimeType);
  }
  throw new InvalidSourceImageError(
    "Reference image URL redirected too many times.",
  );
}

/** Reads a response body, aborting once it exceeds `max` bytes. */
async function readCapped(response: Response, max: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.from(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new InvalidSourceImageError(
        `Reference image is too large (max ${MAX_MB} MB).`,
      );
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function extensionFor(mimeType: string): string {
  if (mimeType.includes("jpeg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  return "png";
}

/** Splits a stored `bucket/key` path (non-http GeneratedImage.url). */
export function splitStoragePath(
  path: string,
): { bucket: string; key: string } | null {
  const [bucket, ...rest] = path.split("/");
  const key = rest.join("/");
  return bucket && key ? { bucket, key } : null;
}

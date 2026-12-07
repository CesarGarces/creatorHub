import { resolveImageModelCapabilities } from "@creator-hub/shared-types";
import type { ModelOption } from "@/components/provider-select";
import type { Variation } from "@/lib/thumbnail/variation-tree";

/**
 * Thumbnail-editing fixtures: a small variation history (with branches and
 * a reference-image root) and an image-model catalog mixing text-to-image
 * models with models that can edit images. Images are inline SVG (no
 * network), sized like a 16:9 YouTube thumbnail.
 */

interface ThumbOptions {
  from: string;
  to: string;
  title: string;
  subject?: "cat" | "dog";
  hat?: boolean;
  neon?: boolean;
  poster?: boolean;
}

function thumb({
  from,
  to,
  title,
  subject = "cat",
  hat = false,
  neon = false,
  poster = false,
}: ThumbOptions): string {
  const stroke = neon ? "#f0abfc" : "#111827";
  const body = neon ? "#1e1b4b" : subject === "cat" ? "#f59e0b" : "#a16207";
  const ears =
    subject === "cat"
      ? `<polygon points="560,250 590,170 620,250" fill="${body}" stroke="${stroke}" stroke-width="8"/><polygon points="660,250 690,170 720,250" fill="${body}" stroke="${stroke}" stroke-width="8"/>`
      : `<ellipse cx="560" cy="270" rx="30" ry="60" fill="#78350f" stroke="${stroke}" stroke-width="8"/><ellipse cx="720" cy="270" rx="30" ry="60" fill="#78350f" stroke="${stroke}" stroke-width="8"/>`;
  const partyHat = hat
    ? `<polygon points="600,175 640,40 680,175" fill="#22d3ee" stroke="#111827" stroke-width="8"/><circle cx="640" cy="40" r="18" fill="#fde047" stroke="#111827" stroke-width="6"/><line x1="615" y1="130" x2="665" y2="118" stroke="#f472b6" stroke-width="10"/>`
    : "";
  const glow = neon
    ? `<filter id="g"><feGaussianBlur stdDeviation="10"/></filter><g filter="url(#g)" opacity="0.9"><circle cx="640" cy="320" r="150" fill="#e879f9"/></g>`
    : "";
  const frame = poster
    ? `<rect x="24" y="24" width="1232" height="672" fill="none" stroke="#fde047" stroke-width="16" stroke-dasharray="40 20"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
<rect width="1280" height="720" fill="url(#bg)"/>
<circle cx="1150" cy="110" r="70" fill="#fde68a" opacity="0.85"/>
<g transform="translate(230 20)">
${glow}
<rect x="420" y="520" width="440" height="36" rx="18" fill="#111827"/>
<circle cx="480" cy="580" r="26" fill="#e5e7eb" stroke="#111827" stroke-width="8"/>
<circle cx="800" cy="580" r="26" fill="#e5e7eb" stroke="#111827" stroke-width="8"/>
<ellipse cx="640" cy="440" rx="130" ry="90" fill="${body}" stroke="${stroke}" stroke-width="8"/>
${ears}
<circle cx="640" cy="300" r="100" fill="${body}" stroke="${stroke}" stroke-width="8"/>
<circle cx="605" cy="290" r="14" fill="#111827"/><circle cx="675" cy="290" r="14" fill="#111827"/>
<path d="M615 335 Q640 360 665 335" stroke="#111827" stroke-width="8" fill="none"/>
${partyHat}
</g>
<text x="60" y="170" font-family="Impact, 'Arial Black', 'DejaVu Sans', sans-serif" font-size="104" font-weight="900" fill="#ffffff" stroke="#111827" stroke-width="6">${title}</text>
${frame}
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const BASE_TIME = Date.UTC(2026, 11, 6, 10, 0, 0);
const minutes = (n: number) => BASE_TIME + n * 60_000;

export const VARIATION_CAT: Variation = {
  id: "img-1",
  imageId: "img-1",
  url: thumb({ from: "#1d4ed8", to: "#38bdf8", title: "SKATER CAT" }),
  parentId: null,
  prompt: "A cat on a skateboard, bold title “SKATER CAT”, bright colors",
  modelId: "Tongyi-MAI/Z-Image-Turbo",
  sourceKind: "text",
  width: 1280,
  height: 720,
  createdAt: minutes(0),
  number: 1,
};

export const VARIATION_DOG: Variation = {
  id: "img-2",
  imageId: "img-2",
  url: thumb({
    from: "#15803d",
    to: "#a3e635",
    title: "SKATER DOG",
    subject: "dog",
  }),
  parentId: null,
  prompt: "A dog on a skateboard, bold title “SKATER DOG”",
  modelId: "Tongyi-MAI/Z-Image-Turbo",
  sourceKind: "text",
  width: 1280,
  height: 720,
  createdAt: minutes(2),
  number: 2,
};

export const VARIATION_RED: Variation = {
  id: "img-3",
  imageId: "img-3",
  url: thumb({ from: "#b91c1c", to: "#f97316", title: "SKATER CAT" }),
  parentId: "img-1",
  prompt: "Make the background red, keep the cat and the title",
  modelId: "black-forest-labs/FLUX.1-Kontext-max",
  sourceKind: "variation",
  width: 1280,
  height: 720,
  createdAt: minutes(5),
  number: 3,
};

export const VARIATION_HAT: Variation = {
  id: "img-4",
  imageId: "img-4",
  url: thumb({
    from: "#b91c1c",
    to: "#f97316",
    title: "SKATER CAT",
    hat: true,
  }),
  parentId: "img-3",
  prompt: "Add a party hat to the cat",
  modelId: "black-forest-labs/FLUX.1-Kontext-max",
  sourceKind: "variation",
  width: 1280,
  height: 720,
  createdAt: minutes(8),
  number: 4,
};

export const VARIATION_NEON: Variation = {
  id: "img-5",
  imageId: "img-5",
  url: thumb({
    from: "#0f172a",
    to: "#7c3aed",
    title: "SKATER CAT",
    neon: true,
  }),
  parentId: "img-1",
  prompt: "Neon cyberpunk style, same composition",
  modelId: "black-forest-labs/FLUX.1-Kontext-max",
  sourceKind: "variation",
  width: 1280,
  height: 720,
  createdAt: minutes(11),
  number: 5,
};

export const VARIATION_POSTER: Variation = {
  id: "img-6",
  imageId: "img-6",
  url: thumb({
    from: "#ea580c",
    to: "#facc15",
    title: "MY CHANNEL",
    poster: true,
  }),
  parentId: null,
  prompt: "Turn my photo into a bold YouTube poster",
  modelId: "stable-diffusion-3",
  sourceKind: "upload",
  width: 1280,
  height: 720,
  createdAt: minutes(14),
  number: 6,
};

/** Session history as the store keeps it: newest first. */
export const THUMBNAIL_VARIATIONS: Variation[] = [
  VARIATION_POSTER,
  VARIATION_NEON,
  VARIATION_HAT,
  VARIATION_RED,
  VARIATION_DOG,
  VARIATION_CAT,
];

/** An uploaded reference image (what FileReader produces). */
export const REFERENCE_IMAGE = thumb({
  from: "#334155",
  to: "#94a3b8",
  title: "MY PHOTO",
  subject: "dog",
});

function imageModel(
  model: Omit<
    ModelOption,
    "taskType" | "isActive" | "supportsStreaming" | "capabilities"
  >,
): ModelOption {
  const base = {
    ...model,
    taskType: "image-generation",
    isActive: true,
    supportsStreaming: false,
  };
  // What GET /ai/models returns (capabilities resolved by the API).
  return { ...base, capabilities: resolveImageModelCapabilities(base) };
}

export const MODEL_TURBO = imageModel({
  id: "m-turbo",
  providerSlug: "siliconflow",
  modelId: "Tongyi-MAI/Z-Image-Turbo",
  displayName: "Z-Image Turbo",
  tier: "free",
  creditCost: 2,
  supportsVision: false,
  description: "Fast text-to-image model",
  tags: ["fast", "cheap"],
});

export const MODEL_FLUX2 = imageModel({
  id: "m-flux2",
  providerSlug: "siliconflow",
  modelId: "black-forest-labs/FLUX.2-pro",
  displayName: "FLUX 2 Pro",
  tier: "pro",
  creditCost: 12,
  supportsVision: false,
  description: "High-quality text-to-image",
  tags: ["high-quality"],
});

export const MODEL_KONTEXT = imageModel({
  id: "m-kontext",
  providerSlug: "siliconflow",
  modelId: "black-forest-labs/FLUX.1-Kontext-max",
  displayName: "FLUX Kontext Max",
  tier: "pro",
  creditCost: 15,
  supportsVision: true,
  description: "Edits an image following your instructions",
  tags: ["image-editing"],
});

export const MODEL_GEMINI_IMAGE = imageModel({
  id: "m-gemini",
  providerSlug: "openrouter",
  modelId: "google/gemini-3.1-flash-image",
  displayName: "Gemini 3.1 Flash Image",
  tier: "pro",
  creditCost: 12,
  supportsVision: true,
  description: "Google's multimodal image model",
  tags: ["fast", "multimodal"],
});

export const MODEL_SD3 = imageModel({
  id: "m-sd3",
  providerSlug: "stability-ai",
  modelId: "stable-diffusion-3",
  displayName: "Stable Diffusion 3",
  tier: "pro",
  creditCost: 8,
  supportsVision: false,
  description: "Image-to-image with adjustable strength",
  tags: [],
});

/** The image catalog: text-to-image models first, editors after. */
export const IMAGE_MODELS: ModelOption[] = [
  MODEL_TURBO,
  MODEL_FLUX2,
  MODEL_KONTEXT,
  MODEL_GEMINI_IMAGE,
  MODEL_SD3,
];

/** Only text-to-image models: editing isn't possible with these. */
export const TEXT_ONLY_IMAGE_MODELS: ModelOption[] = [MODEL_TURBO, MODEL_FLUX2];

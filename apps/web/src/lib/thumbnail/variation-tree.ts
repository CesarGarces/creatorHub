import type { ImageSourceKind } from "@creator-hub/shared-types";

/**
 * How a variation was produced: from text only, or from a source image
 * (another variation, an uploaded/URL reference, or a saved asset).
 */
export type VariationSourceKind = "text" | ImageSourceKind | "asset";

/** One generated image in the session's variation history. */
export interface Variation {
  /** Stable id: the GeneratedImage id (falls back to the URL). */
  id: string;
  url: string;
  imageId: string;
  /** Variation this one was edited from (image-to-image), or null. */
  parentId: string | null;
  prompt: string;
  modelId: string | null;
  sourceKind: VariationSourceKind;
  width: number;
  height: number;
  createdAt: number;
  /** 1-based creation number shown in the UI (#1, #2…). */
  number: number;
}

export interface VariationRow {
  variation: Variation;
  depth: number;
  /** The parent isn't in the history anymore (pruned / other session). */
  orphan: boolean;
  childCount: number;
}

/**
 * Flattens the history into tree rows for display: root variations newest
 * first, and each parent's edits under it in the order they were made.
 */
export function buildVariationRows(variations: Variation[]): VariationRow[] {
  const byId = new Map(variations.map((v) => [v.id, v]));
  const children = new Map<string, Variation[]>();
  const roots: Variation[] = [];

  for (const v of variations) {
    if (v.parentId && byId.has(v.parentId) && v.parentId !== v.id) {
      const list = children.get(v.parentId) ?? [];
      list.push(v);
      children.set(v.parentId, list);
    } else {
      roots.push(v);
    }
  }

  roots.sort((a, b) => b.createdAt - a.createdAt || b.number - a.number);
  for (const list of children.values()) {
    list.sort((a, b) => a.createdAt - b.createdAt || a.number - b.number);
  }

  const rows: VariationRow[] = [];
  const seen = new Set<string>();
  const visit = (v: Variation, depth: number) => {
    if (seen.has(v.id)) return; // defensive: never loop on bad data
    seen.add(v.id);
    const kids = children.get(v.id) ?? [];
    rows.push({
      variation: v,
      depth,
      orphan: depth === 0 && !!v.parentId && !byId.has(v.parentId),
      childCount: kids.length,
    });
    for (const kid of kids) visit(kid, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  // Anything unreachable (cycles in corrupted data) still gets listed.
  for (const v of variations) {
    if (!seen.has(v.id)) visit(v, 0);
  }
  return rows;
}

/** The chain from the oldest known ancestor down to `id` (inclusive). */
export function getLineage(variations: Variation[], id: string): Variation[] {
  const byId = new Map(variations.map((v) => [v.id, v]));
  const chain: Variation[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

/**
 * Keeps the history bounded: drops the oldest variations first, but never
 * the protected ones (the active image, the edit source, and their
 * ancestors), so the chain the user is working on stays intact.
 */
export function pruneVariations(
  variations: Variation[],
  max: number,
  protectedIds: Array<string | null | undefined>,
): Variation[] {
  if (variations.length <= max) return variations;

  const keep = new Set<string>();
  for (const id of protectedIds) {
    if (!id) continue;
    for (const v of getLineage(variations, id)) keep.add(v.id);
  }

  const removable = variations
    .filter((v) => !keep.has(v.id))
    .sort((a, b) => a.createdAt - b.createdAt || a.number - b.number);

  const drop = new Set(
    removable.slice(0, variations.length - max).map((v) => v.id),
  );
  return variations.filter((v) => !drop.has(v.id));
}

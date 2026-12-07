import {
  WHEEL_PALETTE,
  type RouletteConfig,
  type SpinResult,
} from "@creator-hub/live-engine/client";

export const ROULETTE_CONFIG: RouletteConfig = {
  mode: "text",
  title: "¿Quién gana?",
  segments: ["Ana", "Luis", "Marta", "Carla"].map((label, index) => ({
    id: `seg-${index}`,
    label,
    color: WHEEL_PALETTE[index % WHEEL_PALETTE.length]!,
  })),
  spinDurationMs: 6000,
};

export const ROULETTE_RESULT: SpinResult = {
  spinId: "spin-story",
  winningIndex: 2,
  segment: ROULETTE_CONFIG.segments[2]!,
  rotation: 234.5,
  settledAt: 1_767_225_600_000,
};

export const WHEEL_COLORS = [...WHEEL_PALETTE];

export const PALETTES = ["premiere", "classic", "harbor", "grove", "iris"] as const;
export type Palette = (typeof PALETTES)[number];

export function paletteOf(value: unknown): Palette {
  return PALETTES.find((name) => name === value) ?? "premiere";
}

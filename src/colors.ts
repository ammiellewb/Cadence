// The 16-color palette. Each category gets one unique slot.
// Ordering: defaults occupy the first 8; custom categories pick from the remaining 8.
export const PALETTE_16 = [
  '#4A90D9', // blue       — Work (default)
  '#7B68EE', // purple     — Research (default)
  '#52C41A', // green      — Personal (default)
  '#FA8C16', // orange     — Classes (default)
  '#F759AB', // pink       — Social (default)
  '#69C0FF', // sky        — Admin (default)
  '#73D13D', // lime       — Health (default)
  '#8C8C8C', // gray       — Other (default)
  '#FF6B6B', // coral
  '#FFD93D', // yellow
  '#00D2D3', // teal
  '#5F27CD', // deep purple
  '#FF6348', // tomato
  '#2ED573', // emerald
  '#A29BFE', // lavender
  '#FD79A8', // rose
] as const

export type PaletteColor = (typeof PALETTE_16)[number]

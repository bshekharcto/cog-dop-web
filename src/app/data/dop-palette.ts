/**
 * Colours for charts and heat-maps in the DoP screens. The same values live as CSS variables in
 * styles/_tokens.scss (--dop-chart-1..8, --dop-good ...). Use these constants wherever a colour has
 * to be a plain string (chart libraries, canvas, inline SVG) so no screen invents its own hex.
 */

/** Categorical series colours (colour-blind safe, blue leads). Use in order; never more than 8. */
export const DOP_CHART_COLORS: readonly string[] = [
  '#1D57A8', // 1 blue
  '#A91D22', // 2 India Post red
  '#0E7C86', // 3 teal
  '#E0A100', // 4 postal gold (dark enough for lines)
  '#7A6FBF', // 5 violet
  '#2F9E6B', // 6 green
  '#D2691E', // 7 burnt orange
  '#667085', // 8 grey
];

export interface DopStatusColor {
  /** Dots, bars, lines. */
  solid: string;
  /** Pale background of a chip or note. */
  wash: string;
  /** Text on the wash (and on white): at least 4.5:1. */
  ink: string;
}

/** Status colours. Meaning: good = on time/healthy, warn = late/attention, bad = breach/offline. */
export const DOP_STATUS_COLORS: {
  good: DopStatusColor;
  warn: DopStatusColor;
  bad: DopStatusColor;
  info: DopStatusColor;
  neutral: DopStatusColor;
} = {
  good: { solid: '#17744A', wash: '#E8F5EE', ink: '#17744A' },
  warn: { solid: '#A35200', wash: '#FFF1DB', ink: '#A35200' },
  bad: { solid: '#C4162A', wash: '#FDE8EA', ink: '#C4162A' },
  info: { solid: '#1D57A8', wash: '#E8F0FB', ink: '#1D57A8' },
  neutral: { solid: '#667085', wash: '#EEF1F6', ink: '#5D6676' },
};

export interface DopHeatStep {
  bg: string;
  /** Text colour that is readable (4.5:1 or better) on bg. */
  fg: string;
}

/** Sequential single-hue ramp, light (low) to dark (high), with the matching number colour. */
export const DOP_HEAT_RAMP: readonly DopHeatStep[] = [
  { bg: '#FFF6D6', fg: '#1C1F26' },
  { bg: '#FDE08A', fg: '#1C1F26' },
  { bg: '#F7BE3C', fg: '#1C1F26' },
  { bg: '#EC8A2E', fg: '#1C1F26' },
  { bg: '#C0391F', fg: '#FFFFFF' },
  { bg: '#A91D22', fg: '#FFFFFF' },
  { bg: '#6E1015', fg: '#FFFFFF' },
];

/** Picks the ramp step for a value between min and max (min = lightest). */
export function dopHeatStep(value: number, min: number, max: number): DopHeatStep {
  const t = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return DOP_HEAT_RAMP[Math.round(t * (DOP_HEAT_RAMP.length - 1))];
}

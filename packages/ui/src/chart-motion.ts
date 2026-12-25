import type { LineProps } from 'recharts';

type AnimationTiming = NonNullable<LineProps['animationEasing']>;

/** The props every animated Recharts series takes, spread onto a `Line` or an `Area`. */
export type ChartMotion = {
  isAnimationActive: boolean;
  animationDuration?: number;
  animationEasing?: AnimationTiming;
};

export const STILL_CHART: ChartMotion = { isAnimationActive: false };

/** A CSS time (`1000ms`, `1s`) in milliseconds, or undefined when it is not one. */
function toMilliseconds(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  return match[2] === 's' ? amount * 1000 : amount;
}

/**
 * The chart motion from the `@cozardev/tokens` custom properties. Recharts animates in JavaScript
 * and cannot read a CSS variable, so the values are read from the computed style. Without the
 * tokens (jsdom, a stylesheet that failed) the charts stay still rather than invent a timing.
 */
export function chartMotionFrom(style: Pick<CSSStyleDeclaration, 'getPropertyValue'>): ChartMotion {
  const duration = toMilliseconds(style.getPropertyValue('--duration-reveal'));
  const easing = style.getPropertyValue('--ease-out-expo').trim();
  if (duration === undefined || !easing.startsWith('cubic-bezier(')) return STILL_CHART;
  // Line and Area type their easing as the five named curves, but Recharts 3 parses a
  // `cubic-bezier()` string for them at runtime, as Bar's type already admits.
  return { isAnimationActive: true, animationDuration: duration, animationEasing: easing as AnimationTiming };
}

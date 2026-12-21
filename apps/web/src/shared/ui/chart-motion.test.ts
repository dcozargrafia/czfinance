import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartMotionFrom, STILL_CHART } from './chart-motion.ts';

function styleOf(properties: Record<string, string>) {
  return { getPropertyValue: (name: string) => properties[name] ?? '' };
}

test('the tokens become the series timing', () => {
  const motion = chartMotionFrom(
    styleOf({ '--duration-reveal': ' 1000ms', '--ease-out-expo': ' cubic-bezier(0.16, 1, 0.3, 1)' }),
  );
  assert.deepEqual(motion, {
    isAnimationActive: true,
    animationDuration: 1000,
    animationEasing: 'cubic-bezier(0.16, 1, 0.3, 1)',
  });
});

test('a duration in seconds is read in milliseconds', () => {
  const motion = chartMotionFrom(
    styleOf({ '--duration-reveal': '1.2s', '--ease-out-expo': 'cubic-bezier(0, 0, 1, 1)' }),
  );
  assert.equal(motion.animationDuration, 1200);
});

test('without the tokens the charts stay still instead of inventing a timing', () => {
  assert.deepEqual(chartMotionFrom(styleOf({})), STILL_CHART);
  assert.deepEqual(chartMotionFrom(styleOf({ '--duration-reveal': '1000ms', '--ease-out-expo': 'ease' })), STILL_CHART);
});

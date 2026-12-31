import { cleanup, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSteadyScroll } from '#/shared/hooks/use-steady-scroll';

const CONTENT = 1000;
let resized: () => void;
let restart: () => void;

function Page() {
  const { areaRef, spacerRef, restartRef } = useSteadyScroll<HTMLDivElement, HTMLDivElement>();
  useEffect(() => {
    restart = () => restartRef.current();
  }, [restartRef]);
  return (
    <div ref={areaRef} data-testid="area">
      <div ref={spacerRef} data-testid="spacer" />
    </div>
  );
}

/** No layout runs here, so the test plays the browser: heights, and the scroll it clamps to the end. */
function open() {
  const { getByTestId } = render(<Page />);
  const [area, spacer] = [getByTestId('area'), getByTestId('spacer')];
  let [height, top] = [500, 0];
  const spacerHeight = () => parseFloat(spacer.style.height || '0');
  const clamp = () => (top = Math.min(top, CONTENT + spacerHeight() - height));
  Object.defineProperty(spacer, 'offsetTop', { get: () => CONTENT });
  Object.defineProperty(spacer, 'offsetHeight', { get: spacerHeight });
  Object.defineProperty(area, 'clientHeight', { get: () => height });
  Object.defineProperty(area, 'scrollTop', { get: clamp, set: (value: number) => ((top = value), clamp()) });
  return {
    area,
    spacerHeight,
    scrollTo: (value: number) => {
      area.scrollTop = value;
      area.dispatchEvent(new Event('scroll'));
    },
    /** The area grows and the page is pulled, but the observer has not run yet. */
    grow: (value: number) => {
      height = value;
      clamp();
    },
    resize: (value: number) => {
      height = value;
      resized();
    },
  };
}

describe('the page while a notice takes its row (#182)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('stays where it was when the notice leaves after a scroll to the very end', () => {
    const page = open();
    page.resize(400);
    page.scrollTo(600);
    page.resize(500);
    expect(page.area.scrollTop).toBe(600);
    expect(page.spacerHeight()).toBe(100);

    // The held space goes away on the way up.
    page.scrollTo(550);
    expect(page.spacerHeight()).toBe(50);
    page.scrollTo(300);
    expect(page.spacerHeight()).toBe(0);
  });

  it('stays too when the browser says it scrolled before it says the area grew (#174)', () => {
    const page = open();
    page.resize(400);
    page.scrollTo(600);
    page.grow(500);
    page.area.dispatchEvent(new Event('scroll'));
    expect(page.area.scrollTop).toBe(600);
    page.resize(500);
    expect(page.area.scrollTop).toBe(600);
    expect(page.spacerHeight()).toBe(100);
  });

  it('adds nothing when the reader is not past the end', () => {
    const page = open();
    page.scrollTo(200);
    page.resize(400);
    page.resize(500);
    expect(page.area.scrollTop).toBe(200);
    expect(page.spacerHeight()).toBe(0);
  });

  it('lets another page start at its top as the actions for ticked rows leave with the last one (#270)', () => {
    const page = open();
    page.resize(400);
    page.scrollTo(600);
    page.area.scrollTop = 0;
    page.grow(500);
    restart();
    page.area.dispatchEvent(new Event('scroll'));
    expect(page.area.scrollTop).toBe(0);
    expect(page.spacerHeight()).toBe(0);
  });
});

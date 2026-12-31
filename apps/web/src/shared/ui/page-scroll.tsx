import { useRef, type ReactNode } from 'react';
import { useReturnScroll } from '#/shared/hooks/use-return-scroll';
import { useSteadyScroll } from '#/shared/hooks/use-steady-scroll';
import { PAGE_AREA_ID } from '#/shared/scroll-page';

/** The part of the shell that scrolls: a new page starts at its top, and one returned to where it was left. */
export function PageScroll({ children }: { children: ReactNode }) {
  const { areaRef, spacerRef, restartRef } = useSteadyScroll<HTMLDivElement, HTMLDivElement>();
  const contentRef = useRef<HTMLDivElement>(null);
  useReturnScroll(areaRef, contentRef, restartRef);
  return (
    <div
      ref={areaRef}
      data-page-scroll
      data-scroll-restoration-id={PAGE_AREA_ID}
      className="relative min-h-0 flex-1 overflow-y-auto"
    >
      <div ref={contentRef}>{children}</div>
      <div ref={spacerRef} aria-hidden />
    </div>
  );
}

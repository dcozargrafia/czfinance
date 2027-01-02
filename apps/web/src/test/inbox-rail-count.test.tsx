import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { SidebarProvider } from '@dqfinance/ui/sidebar';
import { AppSidebar } from '#/shared/ui/app-sidebar';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

const inboxLink = (inboxCount: number, open = true) => {
  render(
    <SidebarProvider defaultOpen={open}>
      <AppSidebar inboxCount={inboxCount} />
    </SidebarProvider>,
  );
  return screen.getAllByRole('link').find((link) => link.getAttribute('href') === '/inbox')!;
};

const figure = (link: HTMLElement) => link.querySelector('[data-slot="counter"] [aria-hidden]')?.textContent;

/** What a screen reader gets: the text without what is hidden from it. */
function heard(link: HTMLElement) {
  const copy = link.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[aria-hidden]').forEach((hidden) => hidden.remove());
  return [...copy.querySelectorAll('span')]
    .filter((span) => !span.children.length)
    .map((span) => span.textContent)
    .join(' ');
}

describe('the inbox count in the rail (#313)', () => {
  beforeEach(() => {
    setLocale('en', { reload: false });
  });
  afterEach(cleanup);

  it.each([true, false])('shows the figure and says once what it counts, open: %s', (open) => {
    const link = inboxLink(12, open);
    expect(figure(link)).toBe('12');
    expect(heard(link)).toBe('To review 12 movements');
  });

  it('cuts the figure past 99, not what is heard', () => {
    expect(figure(inboxLink(99))).toBe('99');
    cleanup();
    const link = inboxLink(100);
    expect(figure(link)).toBe('99+');
    expect(heard(link)).toBe('To review 100 movements');
  });

  it('shows nothing with none waiting', () => {
    expect(figure(inboxLink(0))).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { navGroupsFor, tabs } from './navigation';

const paths = (admin: boolean) => navGroupsFor(admin).map(({ id, items }) => [id, items.map(({ to }) => to)]);

describe('navigation', () => {
  it('groups the destinations in Money, Plan and an untitled bottom block', () => {
    expect(paths(false)).toEqual([
      ['money', ['/overview', '/transactions', '/inbox', '/accounts', '/transfers']],
      ['plan', ['/recurring', '/calendar', '/spending', '/budgets', '/savings']],
      ['more', ['/contacts', '/settings']],
    ]);
    expect(navGroupsFor(false).map(({ label }) => Boolean(label))).toEqual([true, true, false]);
  });

  it('shows Admin only to an administrator, between Contacts and Settings', () => {
    expect(paths(true)[2]).toEqual(['more', ['/contacts', '/admin', '/settings']]);
  });

  it('leaves Import to the Movements page', () => {
    const everything = navGroupsFor(true).flatMap(({ items }) => items.map(({ to }) => to as string));
    expect(everything).not.toContain('/transactions/import');
  });

  it('keeps four tabs in the bottom bar', () => {
    expect(tabs.map(({ to }) => to)).toEqual(['/overview', '/transactions', '/accounts', '/recurring']);
  });
});

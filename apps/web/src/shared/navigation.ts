import {
  ArrowLeftRight,
  CalendarDays,
  ChartBarBig,
  ChartNoAxesColumn,
  House,
  Inbox,
  Landmark,
  PiggyBank,
  ReceiptText,
  Repeat,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { m } from '#/shared/i18n';

type GroupId = 'money' | 'plan' | 'more';

/**
 * Every destination of the shell, in the order `docs/design.md` lists them, and the group it
 * belongs to. The rail and the menu show every one; `inTabs` marks the few the mobile bottom bar
 * holds. Adding or reordering a destination happens here and nowhere else. Importing a statement
 * is a task, not a destination: it is the "Import" button on Movements.
 */
const destinations = [
  { to: '/overview', label: m.nav_overview, icon: House, group: 'money', inTabs: true },
  { to: '/transactions', label: m.nav_transactions, icon: ReceiptText, group: 'money', inTabs: true },
  // The review inbox sits beside the movements it becomes (S12).
  { to: '/inbox', label: m.nav_inbox, icon: Inbox, group: 'money', inTabs: false },
  { to: '/accounts', label: m.nav_accounts, icon: Landmark, group: 'money', inTabs: true },
  { to: '/transfers', label: m.nav_transfers, icon: ArrowLeftRight, group: 'money', inTabs: false },
  { to: '/recurring', label: m.nav_recurring, icon: Repeat, group: 'plan', inTabs: true },
  { to: '/calendar', label: m.nav_calendar, icon: CalendarDays, group: 'plan', inTabs: false },
  { to: '/spending', label: m.nav_spending, icon: ChartBarBig, group: 'plan', inTabs: false },
  { to: '/budgets', label: m.nav_budgets, icon: ChartNoAxesColumn, group: 'plan', inTabs: false },
  { to: '/savings', label: m.nav_savings, icon: PiggyBank, group: 'plan', inTabs: false },
  { to: '/contacts', label: m.nav_contacts, icon: Users, group: 'more', inTabs: false },
  { to: '/admin', label: m.nav_admin, icon: ShieldCheck, group: 'more', inTabs: false, adminOnly: true },
  { to: '/settings', label: m.nav_settings, icon: Settings, group: 'more', inTabs: false },
] as const;

// The last block has no title: it sits at the bottom of the rail, away from the daily work.
const groups: { id: GroupId; label?: () => string }[] = [
  { id: 'money', label: m.nav_group_money },
  { id: 'plan', label: m.nav_group_plan },
  { id: 'more' },
];

const visible = (admin: boolean) => destinations.filter((destination) => !('adminOnly' in destination) || admin);

/** The rail and the menu: the destinations in their titled blocks, in reading order. */
export const navGroupsFor = (admin: boolean) =>
  groups.map(({ id, label }) => ({
    id,
    label,
    items: visible(admin).filter((destination) => destination.group === id),
  }));

/** The four people open daily; the bottom bar has room for no more. */
export const tabs = destinations.filter((destination) => destination.inTabs);

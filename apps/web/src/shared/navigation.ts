import {
  ArrowLeftRight,
  CalendarDays,
  ChartBarBig,
  ChartNoAxesColumn,
  FileUp,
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

/**
 * Every destination of the shell, in the order `docs/design.md` lists them. Each one says which
 * surfaces it appears on: the desktop rail, the mobile bottom bar and the menu. Adding or
 * reordering a destination happens here and nowhere else.
 */
const destinations = [
  { to: '/overview', label: m.nav_overview, icon: House, inRail: true, inTabs: true, inMenu: true },
  { to: '/transactions', label: m.nav_transactions, icon: ReceiptText, inRail: true, inTabs: true, inMenu: true },
  // The review inbox sits beside the movements it becomes (S12).
  { to: '/inbox', label: m.nav_inbox, icon: Inbox, inRail: true, inTabs: false, inMenu: true },
  { to: '/transactions/import', label: m.transactions_import, icon: FileUp, inRail: true, inTabs: false, inMenu: true },
  { to: '/accounts', label: m.nav_accounts, icon: Landmark, inRail: true, inTabs: true, inMenu: true },
  { to: '/transfers', label: m.nav_transfers, icon: ArrowLeftRight, inRail: true, inTabs: false, inMenu: true },
  { to: '/recurring', label: m.nav_recurring, icon: Repeat, inRail: true, inTabs: true, inMenu: true },
  { to: '/calendar', label: m.nav_calendar, icon: CalendarDays, inRail: true, inTabs: false, inMenu: true },
  { to: '/savings', label: m.nav_savings, icon: PiggyBank, inRail: true, inTabs: false, inMenu: true },
  { to: '/spending', label: m.nav_spending, icon: ChartBarBig, inRail: true, inTabs: false, inMenu: true },
  { to: '/budgets', label: m.nav_budgets, icon: ChartNoAxesColumn, inRail: true, inTabs: false, inMenu: true },
  { to: '/contacts', label: m.nav_contacts, icon: Users, inRail: true, inTabs: false, inMenu: true },
  { to: '/admin', label: m.nav_admin, icon: ShieldCheck, inRail: true, inTabs: false, inMenu: true, adminOnly: true },
  { to: '/settings', label: m.nav_settings, icon: Settings, inRail: true, inTabs: false, inMenu: true },
] as const;

const visible = (admin: boolean) => destinations.filter((destination) => !('adminOnly' in destination) || admin);

/** The desktop rail: every destination, in reading order. */
export const rail = visible(false).filter((destination) => destination.inRail);
export const railFor = (admin: boolean) => visible(admin).filter((destination) => destination.inRail);

/** The four people open daily; the bottom bar has room for no more. */
export const tabs = destinations.filter((destination) => destination.inTabs);

/** Importing a statement is a task, not a destination, so the menu lists it after the rest. */
export const menuFor = (admin: boolean) => [
  ...visible(admin).filter((destination) => destination.inMenu && destination.to !== '/transactions/import'),
  ...visible(admin).filter((destination) => destination.inMenu && destination.to === '/transactions/import'),
];
export const menu = menuFor(false);

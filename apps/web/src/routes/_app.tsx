import { Link, Navigate, Outlet, createFileRoute } from '@tanstack/react-router';
import { Plus, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import type { Locale } from '#/shared/i18n';
import { SUPER_ADMIN, authClient } from '#/features/auth/auth-client';
import { useSignOut } from '#/features/settings/sign-out';
import { appGate } from '#/features/settings/session-guard';
import { useSettings } from '#/features/settings/settings-api';
import { usePushUpdates } from '#/features/settings/push-api';
import { ApiError } from '#/shared/api';
import { setUserTimeZone } from '#/shared/dates';
import { useGuestSeed } from '#/features/demo/use-guest-seed';
import { useDueBillAnnouncement } from '#/features/settings/use-due-bill-announcement';
import { useInboxCount } from '#/features/bank-sync/inbox-api';
import { NewOperationDialog } from '#/features/transfers/new-operation-dialog';
import { GoalCelebration } from '#/features/savings-goals/goal-celebration';
import { currentLocale, m, switchLocale } from '#/shared/i18n';
import { navGroupsFor, tabs } from '#/shared/navigation';
import { ErrorState, NotFoundState } from '#/shared/ui/route-state';
import { Avatar, AvatarFallback } from '@dqfinance/ui/avatar';
import { Logo } from '#/shared/ui/logo';
import { Button } from '@dqfinance/ui/button';
import { AppSidebar } from '#/shared/ui/app-sidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@dqfinance/ui/sidebar';
import { useSteadyScroll } from '#/shared/hooks/use-steady-scroll';
import { SelectionSlot, SelectionSlotProvider } from '#/shared/ui/selection-actions';
import { ThemeToggle, useResolvedTheme } from '#/shared/ui/theme-switch';
import { Toaster } from '@dqfinance/ui/sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@dqfinance/ui/dropdown-menu';

// Shell for every signed-in page. The session lives on the API origin, so the gate runs in the
// browser, before anything renders, and every page it lets through may assume both are settled.
export const Route = createFileRoute('/_app')({
  ssr: false,
  beforeLoad: appGate,
  errorComponent: ErrorState,
  notFoundComponent: NotFoundState,
  component: AppLayout,
});

function AppLayout() {
  const { data: session, isPending } = authClient.useSession();
  const settings = useSettings({ enabled: Boolean(session) });
  // The pending review count belongs in the navigation everywhere, so the shell asks for it once.
  const inbox = useInboxCount(Boolean(session));
  const inboxCount = inbox.data?.pending ?? 0;
  usePushUpdates(session?.user.id);
  // A guest is a user with no email the person owns: it explores the app, it cannot connect an agent.
  const isGuest = Boolean(session?.user.isAnonymous);

  // The user's saved language wins over the browser's, once per change.
  useEffect(() => {
    if (settings.data && settings.data.locale !== currentLocale()) switchLocale(settings.data.locale as Locale);
  }, [settings.data]);

  // A guest with no ledger gets the demo, not the wizard.
  useGuestSeed(isGuest && !settings.isPending && !settings.isFetching && !settings.data);
  // A guest cannot have webhooks, so there is nothing to announce.
  useDueBillAnnouncement(Boolean(session) && !isGuest && (settings.data?.reminderLeadDays ?? 0) > 0);

  // Before the pages render: the days they default to and write are the user's, not the device's.
  setUserTimeZone(settings.data?.timezone);

  // `beforeLoad` owns the redirects; this covers only the session settling in the client store,
  // and the moment it ends mid-visit (sign-out, or a settings refetch that finds the session expired).
  if (isPending) return <div className="min-h-dvh" aria-busy="true" />;
  if (!session) return <Navigate to="/sign-in" />;
  if (settings.error instanceof ApiError && settings.error.status === 401) return <Navigate to="/sign-in" />;

  return (
    <SidebarProvider>
      {/* Desktop rail. Below `xl` the shell keeps the top bar and the bottom bar. */}
      <div className="hidden xl:block">
        <AppSidebar admin={session.user.role === SUPER_ADMIN} inboxCount={inboxCount} />
      </div>
      <SidebarInset id="main" className="h-dvh min-h-dvh">
        <header className="sticky top-0 z-40 shrink-0 border-b border-line bg-canvas">
          <div className="container-page flex h-16 items-center justify-between gap-6">
            <div className="flex min-w-0 items-center gap-4">
              <SidebarTrigger
                label={m.nav_toggle_sidebar()}
                className="hidden text-muted-foreground hover:text-ink xl:inline-flex"
              />
              <Link to="/overview" className="shrink-0 xl:hidden">
                <Logo />
              </Link>
            </div>
            <div className="flex items-center gap-2">
              <NewOperationDialog
                trigger={
                  <Button size="sm" className="hidden lg:inline-flex">
                    <Plus aria-hidden />
                    {m.transactions_new()}
                  </Button>
                }
              />
              <ThemeToggle />
              <div className="xl:hidden">
                <MenuDialog name={session.user.name} email={session.user.email} inboxCount={inboxCount} />
              </div>
              <ProfileMenu name={session.user.name} email={session.user.email} />
            </div>
          </div>
        </header>

        {/* Before the page, so it already listens when a page announces something as it mounts; on
            screen it is the row between the page and the bottom bar. */}
        <div className="order-1 shrink-0">
          <ThemedToaster />
        </div>

        {/* The page scrolls above the bottom bar instead of behind it, so its "+" never covers
            content. `relative` keeps absolutely positioned descendants clipped inside. */}
        <SelectionSlotProvider>
          <PageScroll>
            {isGuest && (
              <div className="border-b border-line bg-surface">
                <div className="container-page flex flex-wrap items-center justify-between gap-3 py-3">
                  <p className="text-sm text-muted-foreground">{m.guest_banner()}</p>
                  <Link to="/sign-up" className="label-mono link-draw text-ink">
                    {m.auth_link_sign_up()}
                  </Link>
                </div>
              </div>
            )}
            <div className="container-page pb-16 xl:pb-24">
              <Outlet />
            </div>
          </PageScroll>

          {/* The actions for the ticked rows of a page: a row under the notice, so its buttons stay put
            when the notice leaves. `z-10`, as the bar below: the notice slides behind it. */}
          <SelectionSlot className="relative z-10 order-1 shrink-0" />
        </SelectionSlotProvider>

        {/* `z-10`: a notice slides in and out from behind the bar. */}
        <nav
          aria-label={m.nav_main()}
          className="relative z-10 order-2 shrink-0 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] xl:hidden"
        >
          <ul className="grid h-16 grid-cols-5">
            {tabs.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="relative flex h-full items-center justify-center text-muted-foreground transition-colors before:absolute before:top-0 before:h-px before:w-8 before:bg-signal before:opacity-0 hover:text-ink data-[status=active]:text-ink data-[status=active]:before:opacity-100"
                >
                  <span className="relative">
                    <Icon aria-hidden className="size-5" strokeWidth={1.5} />
                    {/* The inbox has no tab, so its pending count rides on the movements it becomes. */}
                    {to === '/transactions' && inboxCount > 0 && (
                      <span
                        aria-hidden
                        className="label-mono absolute -top-2 left-3 min-w-4 bg-signal px-1 text-center text-canvas tabular-nums"
                      >
                        {inboxCount > 99 ? '99+' : inboxCount}
                      </span>
                    )}
                  </span>
                  <span className="sr-only">
                    {label()}
                    {to === '/transactions' && inboxCount > 0 && `, ${m.inbox_count({ count: inboxCount })}`}
                  </span>
                </Link>
              </li>
            ))}
            <li className="p-2">
              <NewOperationDialog
                trigger={
                  <button
                    type="button"
                    className="btn-cut flex size-full items-center justify-center bg-ink text-canvas transition-colors [--cut:var(--cut-lg)] hover:bg-signal"
                  >
                    <Plus aria-hidden className="size-5" />
                    <span className="sr-only">{m.transactions_new()}</span>
                  </button>
                }
              />
            </li>
          </ul>
        </nav>
      </SidebarInset>
      <GoalCelebration />
    </SidebarProvider>
  );
}

/** Its own component, so a theme change re-renders the toaster and not the whole shell. */
function ThemedToaster() {
  return <Toaster theme={useResolvedTheme()} />;
}

/** The part of the shell that scrolls. */
function PageScroll({ children }: { children: ReactNode }) {
  const { areaRef, spacerRef } = useSteadyScroll<HTMLDivElement, HTMLDivElement>();
  return (
    <div ref={areaRef} data-page-scroll className="relative min-h-0 flex-1 overflow-y-auto">
      {children}
      <div ref={spacerRef} aria-hidden />
    </div>
  );
}

/** Full-screen menu with every destination as a large numbered link, at every size. */
function MenuDialog({ name, email, inboxCount }: { name: string; email: string; inboxCount: number }) {
  const { data: session } = authClient.useSession();
  const signOut = useSignOut();
  const groups = navGroupsFor(session?.user.role === SUPER_ADMIN);
  // The links count 01, 02... across the blocks, so a title never restarts the sequence.
  const numbers = new Map(groups.flatMap(({ items }) => items).map((link, index) => [link.to, index + 1]));
  const [open, setOpen] = useState(false);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger className="label-mono link-draw h-9 text-ink">{m.nav_menu()}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content className="fixed inset-0 z-50 flex flex-col bg-canvas duration-500 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0">
          <div className="container-page flex h-16 shrink-0 items-center justify-between border-b border-line">
            <DialogPrimitive.Title className="label-mono text-ink">{m.app_name()}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">{m.nav_menu()}</DialogPrimitive.Description>
            <DialogPrimitive.Close className="inline-flex size-9 items-center justify-center text-muted-foreground hover:text-ink">
              <X aria-hidden className="size-5" />
              <span className="sr-only">{m.action_close()}</span>
            </DialogPrimitive.Close>
          </div>
          <nav aria-label={m.nav_main()} className="container-page flex-1 overflow-y-auto py-6">
            <div className="grid gap-6">
              {groups.map(({ id, label, items }) => (
                <section key={id} aria-labelledby={label && `menu-${id}`}>
                  {label && (
                    <h2 id={`menu-${id}`} className="label-mono pb-2 text-faint">
                      {label()}
                    </h2>
                  )}
                  <ul className="divide-y divide-line border-y border-line">
                    {items.map((link) => (
                      <li key={link.to}>
                        <Link
                          to={link.to}
                          onClick={() => setOpen(false)}
                          className="group flex items-baseline gap-5 py-4 text-muted-foreground transition-colors hover:text-ink data-[status=active]:text-ink"
                        >
                          <span aria-hidden className="label-mono text-faint group-data-[status=active]:text-signal">
                            {String(numbers.get(link.to)).padStart(2, '0')}
                          </span>
                          <span className="type-heading transition-transform duration-500 group-hover:translate-x-2">
                            {link.label()}
                          </span>
                          {link.to === '/inbox' && inboxCount > 0 && (
                            <span className="label-mono text-signal tabular-nums">{inboxCount}</span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </nav>
          <div className="container-page flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-line py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <div className="grid gap-1">
              <p className="label-mono truncate text-ink">{name}</p>
              <p className="label-mono truncate text-muted-foreground">{email}</p>
            </div>
            {/* Important: the button's own text size and transition come later in the CSS and would win. */}
            <Button type="button" variant="link" className="label-mono! link-draw!" onClick={() => void signOut()}>
              {m.action_sign_out()}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** "Ada Lovelace" to "AL"; the email is the fallback when the provider gave no name. */
function initials(name: string, email: string) {
  return (name || email)
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

/** From xl up the account is also the avatar: name, Settings, Sign out. */
function ProfileMenu({ name, email }: { name: string; email: string }) {
  const signOut = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="hidden text-muted-foreground transition-colors hover:text-ink xl:block">
          <Avatar className="size-9">
            <AvatarFallback>{initials(name, email)}</AvatarFallback>
          </Avatar>
          <span className="sr-only">{m.nav_profile()}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="grid gap-1">
          <span className="truncate text-ink">{name}</span>
          <span className="break-all">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link to="/settings">{m.nav_settings()}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => void signOut()}>
            {m.action_sign_out()}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

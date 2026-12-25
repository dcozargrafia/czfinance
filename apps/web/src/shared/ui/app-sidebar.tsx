import { Link } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { navGroupsFor } from '#/shared/navigation';
import { Logo, LogoMark } from '#/shared/ui/logo';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
} from '@dqfinance/ui/sidebar';

/**
 * The desktop rail: every destination with its mono label in its titled block, collapsible to
 * icons. Below `xl` the shell keeps the top bar and the bottom bar, so this never renders.
 * `inboxCount` is the pending review count the shell fetched; this file imports no feature.
 */
export function AppSidebar({ admin = false, inboxCount = 0 }: { admin?: boolean; inboxCount?: number }) {
  const groups = navGroupsFor(admin);
  return (
    <nav aria-label={m.nav_main()}>
      <Sidebar collapsible="icon" className="border-r border-line">
        <SidebarHeader className="h-16 shrink-0 flex-row items-center border-b border-line px-5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
          <Link to="/overview" aria-label={m.app_name()} className="flex items-center">
            <Logo className="group-data-[collapsible=icon]:hidden" />
            <LogoMark className="hidden group-data-[collapsible=icon]:block" />
          </Link>
        </SidebarHeader>

        <SidebarContent className="gap-0 py-2">
          {groups.map(({ id, label, items }) => (
            <SidebarGroup
              key={id}
              role="group"
              aria-labelledby={label && `rail-${id}`}
              // The untitled block sinks to the bottom; collapsed to icons, a hairline stands in for the titles.
              className="px-3 py-2 last:mt-auto group-data-[collapsible=icon]:border-t group-data-[collapsible=icon]:border-line group-data-[collapsible=icon]:first:border-t-0"
            >
              {label && (
                <p
                  id={`rail-${id}`}
                  className="label-mono px-2 pt-2 pb-1 text-faint group-data-[collapsible=icon]:sr-only"
                >
                  {label()}
                </p>
              )}
              <SidebarMenu className="gap-0.5">
                {items.map(({ to, label: itemLabel, icon: Icon }) => (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild tooltip={itemLabel()} className="h-9 px-2 text-muted-foreground">
                      <Link
                        to={to}
                        className="relative before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-signal before:opacity-0 data-[status=active]:text-ink data-[status=active]:before:opacity-100"
                      >
                        <Icon aria-hidden strokeWidth={1.5} />
                        <span className="label-mono group-data-[collapsible=icon]:sr-only">{itemLabel()}</span>
                        {to === '/inbox' && inboxCount > 0 && (
                          <>
                            <span className="label-mono ml-auto text-signal tabular-nums group-data-[collapsible=icon]:sr-only">
                              {inboxCount}
                            </span>
                            {/* Collapsed, the count has no room: a dot on the icon says something waits. */}
                            <span
                              aria-hidden
                              className="absolute top-1.5 right-1.5 hidden size-1.5 rounded-full bg-signal group-data-[collapsible=icon]:block"
                            />
                          </>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>

        <SidebarFooter className="border-t border-line p-3 group-data-[collapsible=icon]:p-2">
          <SidebarTrigger label={m.nav_toggle_sidebar()} className="text-muted-foreground hover:text-ink" />
        </SidebarFooter>
        <SidebarRail label={m.nav_toggle_sidebar()} />
      </Sidebar>
    </nav>
  );
}

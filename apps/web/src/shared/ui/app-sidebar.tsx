import { Link } from '@tanstack/react-router';
import { m } from '#/shared/i18n';
import { railFor } from '#/shared/navigation';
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
} from '#/shared/ui/sidebar';

/**
 * The desktop rail: every destination with its mono label, collapsible to icons.
 * Below `xl` the shell keeps the top bar and the bottom bar, so this never renders.
 * `inboxCount` is the pending review count the shell fetched; this file imports no feature.
 */
export function AppSidebar({ admin = false, inboxCount = 0 }: { admin?: boolean; inboxCount?: number }) {
  const items = railFor(admin);
  return (
    <nav aria-label={m.nav_main()}>
      <Sidebar collapsible="icon" className="border-r border-line">
        <SidebarHeader className="h-16 shrink-0 flex-row items-center border-b border-line px-5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2">
          <Link to="/overview" aria-label={m.app_name()} className="flex items-center">
            <Logo className="group-data-[collapsible=icon]:hidden" />
            <LogoMark className="hidden group-data-[collapsible=icon]:block" />
          </Link>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup className="px-3 py-4">
            <SidebarMenu className="gap-0.5">
              {items.map(({ to, label, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton asChild tooltip={label()} className="h-9 px-2 text-muted-foreground">
                    <Link
                      to={to}
                      className="relative before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-signal before:opacity-0 data-[status=active]:text-ink data-[status=active]:before:opacity-100"
                    >
                      <Icon aria-hidden strokeWidth={1.5} />
                      <span className="label-mono group-data-[collapsible=icon]:sr-only">{label()}</span>
                      {to === '/inbox' && inboxCount > 0 && (
                        <span className="label-mono text-signal group-data-[collapsible=icon]:sr-only">
                          {inboxCount}
                        </span>
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-line p-3 group-data-[collapsible=icon]:p-2">
          <SidebarTrigger label={m.nav_toggle_sidebar()} className="text-muted-foreground hover:text-ink" />
        </SidebarFooter>
        <SidebarRail label={m.nav_toggle_sidebar()} />
      </Sidebar>
    </nav>
  );
}

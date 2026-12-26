import { m } from '@dqfinance/i18n/messages';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@dqfinance/ui/sidebar';
import {
  ArrowLeftRightIcon,
  CalendarIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  WalletIcon,
  type LucideIcon,
} from 'lucide-react';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Sidebar, parameters: { layout: 'fullscreen' } });

type RailGroup = { label?: string; items: { label: string; icon: LucideIcon; active?: boolean }[] };

function Rail({ open }: { open: boolean }) {
  const groups: RailGroup[] = [
    {
      label: m.nav_group_money(),
      items: [
        { label: m.nav_overview(), icon: LayoutDashboardIcon, active: true },
        { label: m.nav_transactions(), icon: ArrowLeftRightIcon },
        { label: m.nav_accounts(), icon: WalletIcon },
      ],
    },
    { label: m.nav_group_plan(), items: [{ label: m.nav_calendar(), icon: CalendarIcon }] },
    { items: [{ label: m.nav_settings(), icon: SettingsIcon }] },
  ];
  return (
    <SidebarProvider defaultOpen={open}>
      <Sidebar collapsible="icon" className="border-r border-line">
        <SidebarHeader className="h-16 border-b border-line" />
        <SidebarContent className="gap-0 py-2">
          {groups.map(({ label, items }) => (
            <SidebarGroup
              key={label ?? 'untitled'}
              role="group"
              aria-label={label}
              className="px-3 last:mt-auto group-data-[collapsible=icon]:px-2"
            >
              {label && (
                <p className="label-mono px-2 py-2 text-faint group-data-[collapsible=icon]:sr-only">{label}</p>
              )}
              <SidebarMenu>
                {items.map(({ label: itemLabel, icon: Icon, active }) => (
                  <SidebarMenuItem key={itemLabel}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={itemLabel}
                      className="relative h-9 text-muted-foreground before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-signal before:opacity-0 data-[active=true]:text-ink data-[active=true]:before:opacity-100"
                    >
                      <Icon aria-hidden strokeWidth={1.5} />
                      <span className="label-mono group-data-[collapsible=icon]:sr-only">{itemLabel}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter className="border-t border-line">
          <SidebarTrigger label={m.nav_toggle_sidebar()} />
        </SidebarFooter>
        <SidebarRail label={m.nav_toggle_sidebar()} />
      </Sidebar>
      <SidebarInset className="p-6">
        <p className="label-mono text-faint md:hidden">The rail shows from 768 px</p>
      </SidebarInset>
    </SidebarProvider>
  );
}

export const Expanded = meta.story({ render: () => <Rail open /> });

export const Collapsed = meta.story({ render: () => <Rail open={false} /> });

function Row({ active }: { active?: boolean }) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton isActive={active}>
          <WalletIcon aria-hidden strokeWidth={1.5} />
          <span className="label-mono">{m.nav_accounts()}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export const Rows = meta.story({
  parameters: { layout: 'padded' },
  render: () => (
    <SidebarProvider className="block min-h-0">
      <Specimens>
        <Specimen name="rest">
          <Row />
        </Specimen>
        <Specimen name="hover" force="hover">
          <Row />
        </Specimen>
        <Specimen name="focus" force="focus">
          <Row />
        </Specimen>
        <Specimen name="active">
          <Row active />
        </Specimen>
      </Specimens>
    </SidebarProvider>
  ),
});

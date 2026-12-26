import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@dqfinance/ui/dropdown-menu';
import { LogOutIcon, SettingsIcon } from 'lucide-react';
import preview from '../.storybook/preview';

const meta = preview.meta({ component: DropdownMenu });

export const Open = meta.story({
  render: () => (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">{m.nav_menu()}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{m.nav_profile()}</DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem>
            <SettingsIcon />
            {m.nav_settings()}
            <DropdownMenuShortcut>S</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem disabled>{m.nav_admin()}</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{m.label_language()}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>English</DropdownMenuItem>
              <DropdownMenuItem>Español</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel inset>{m.label_theme()}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value="system">
          <DropdownMenuRadioItem value="system">{m.theme_system()}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">{m.theme_light()}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked>{m.transactions_excluded_action()}</DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">
          <LogOutIcon />
          {m.action_sign_out()}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
});

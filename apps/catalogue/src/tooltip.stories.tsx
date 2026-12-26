import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@dqfinance/ui/tooltip';
import { WalletIcon } from 'lucide-react';
import preview from '../.storybook/preview';

const meta = preview.meta({ component: Tooltip });

const sides = ['right', 'bottom', 'top', 'left'] as const;

export const Open = meta.story({
  render: () => (
    <TooltipProvider>
      <div className="grid w-fit gap-16 px-24 py-12">
        {sides.map((side) => (
          <Tooltip key={side} defaultOpen>
            <TooltipTrigger asChild>
              <Button variant="outline" size="icon" aria-label={m.nav_accounts()}>
                <WalletIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent side={side}>{m.nav_accounts()}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </TooltipProvider>
  ),
});

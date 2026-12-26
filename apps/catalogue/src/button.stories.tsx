import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { PlusIcon } from 'lucide-react';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Button });

const variants = ['default', 'outline', 'secondary', 'ghost', 'link', 'destructive'] as const;
const textSizes = ['xs', 'sm', 'default', 'lg'] as const;
const iconSizes = ['icon-xs', 'icon-sm', 'icon', 'icon-lg'] as const;

export const Variants = meta.story({
  render: () => (
    <div className="grid gap-10">
      {variants.map((variant) => (
        <Specimens key={variant}>
          <Specimen name={variant}>
            <Button variant={variant}>{m.action_save()}</Button>
          </Specimen>
          <Specimen name={`${variant}, hover`} force="hover">
            <Button variant={variant}>{m.action_save()}</Button>
          </Specimen>
          <Specimen name={`${variant}, focus`} force="focus">
            <Button variant={variant}>{m.action_save()}</Button>
          </Specimen>
          <Specimen name={`${variant}, disabled`}>
            <Button variant={variant} disabled>
              {m.action_save()}
            </Button>
          </Specimen>
          <Specimen name={`${variant}, pending`}>
            <Button variant={variant} disabled>
              <Spinner />
              {m.action_save()}
            </Button>
          </Specimen>
        </Specimens>
      ))}
    </div>
  ),
});

export const Sizes = meta.story({
  render: () => (
    <Specimens>
      {textSizes.map((size) => (
        <Specimen key={size} name={size}>
          <Button size={size}>{m.transactions_new()}</Button>
          <Button size={size} variant="outline">
            <PlusIcon />
            {m.action_add()}
          </Button>
        </Specimen>
      ))}
      {iconSizes.map((size) => (
        <Specimen key={size} name={size}>
          <Button size={size} aria-label={m.action_add()}>
            <PlusIcon />
          </Button>
          <Button size={size} variant="ghost" aria-label={m.action_add()}>
            <PlusIcon />
          </Button>
        </Specimen>
      ))}
    </Specimens>
  ),
});

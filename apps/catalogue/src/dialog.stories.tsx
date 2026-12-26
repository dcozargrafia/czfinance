import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@dqfinance/ui/dialog';
import { Field, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import preview from '../.storybook/preview';

const meta = preview.meta({ component: Dialog });

export const Open = meta.story({
  render: () => (
    <Dialog defaultOpen>
      <DialogTrigger asChild>
        <Button>{m.budgets_new()}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{m.budgets_new()}</DialogTitle>
          <DialogDescription>{m.budgets_empty_description()}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="limit">{m.budgets_limit()}</FieldLabel>
          <Input id="limit" inputMode="decimal" />
        </Field>
        <DialogFooter showCloseButton>
          <Button>{m.action_save()}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
});

export const WithoutCloseButton = meta.story({
  render: () => (
    <Dialog defaultOpen>
      <DialogTrigger asChild>
        <Button>{m.import_title()}</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{m.import_title()}</DialogTitle>
          <DialogDescription>{m.import_intro()}</DialogDescription>
        </DialogHeader>
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  ),
});

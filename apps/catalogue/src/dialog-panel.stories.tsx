import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Field, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { useState } from 'react';
import preview from '../.storybook/preview';

const meta = preview.meta({ component: DialogPanel });

/** Opens on its own to show the panel; its trigger opens it again. */
function CategoryPanel({ fields }: { fields: number }) {
  const [open, setOpen] = useState(true);
  return (
    <DialogPanel
      trigger={<Button>{m.category_edit()}</Button>}
      title={m.category_edit()}
      description={m.category_merge_hint()}
      open={open}
      onOpenChange={setOpen}
    >
      {(close) => (
        <FieldGroup>
          {Array.from({ length: fields }, (_, index) => (
            <Field key={index}>
              <FieldLabel htmlFor={`field-${index}`}>{m.label_name()}</FieldLabel>
              <Input id={`field-${index}`} />
            </Field>
          ))}
          <Button onClick={close}>{m.action_save()}</Button>
        </FieldGroup>
      )}
    </DialogPanel>
  );
}

export const Open = meta.story({ render: () => <CategoryPanel fields={1} /> });

export const LongContent = meta.story({ render: () => <CategoryPanel fields={14} /> });

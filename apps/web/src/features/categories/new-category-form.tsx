import { useState } from 'react'
import { toast } from 'sonner'
import { useCreateCategory } from '#/features/categories/categories-api'
import { m } from '#/shared/i18n'
import { Button } from '#/shared/ui/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '#/shared/ui/field'
import { Input } from '#/shared/ui/input'
import { Spinner } from '#/shared/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '#/shared/ui/toggle-group'

/** Creates a category with a kind and a name; the caller owns the dialog and its closing. */
export function NewCategoryForm({ close }: { close: () => void }) {
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const create = useCreateCategory()
  return (
    <form
      action={(form) => {
        create.mutate(
          { name: String(form.get('name')), kind },
          {
            onSuccess: () => {
              close()
              toast.success(m.toast_category_created())
            },
          },
        )
      }}
    >
      <FieldGroup>
        <ToggleGroup
          type="single"
          className="w-full"
          aria-label={m.label_kind()}
          value={kind}
          onValueChange={(value) => setKind(value as 'expense' | 'income')}
        >
          <ToggleGroupItem value="expense">{m.label_expense()}</ToggleGroupItem>
          <ToggleGroupItem value="income">{m.label_income()}</ToggleGroupItem>
        </ToggleGroup>
        <Field>
          <FieldLabel htmlFor="category-name">{m.label_name()}</FieldLabel>
          <Input id="category-name" name="name" required maxLength={60} autoFocus />
        </Field>
        <FieldError>{create.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending && <Spinner data-icon="inline-start" />}
            {m.action_create()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}

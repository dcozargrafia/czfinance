import { useState, type ReactNode } from 'react'
import { TransactionForm } from '#/features/transactions/new-transaction-dialog'
import { m } from '#/shared/i18n'
import { DialogPanel } from '#/shared/ui/dialog-panel'
import { ToggleGroup, ToggleGroupItem } from '#/shared/ui/toggle-group'
import { NewTransferForm } from './new-transfer-dialog'

export function NewOperationDialog({ trigger, compact = false }: { trigger: ReactNode; compact?: boolean }) {
  return (
    <DialogPanel trigger={trigger} title={m.transactions_new()}>
      {(close) => <QuickOperationForm close={close} compact={compact} />}
    </DialogPanel>
  )
}

function QuickOperationForm({ close, compact }: { close: () => void; compact: boolean }) {
  const [kind, setKind] = useState<'expense' | 'income' | 'transfer'>('expense')

  return (
    <div className="grid gap-5">
      <ToggleGroup
        type="single"
        className="w-full"
        aria-label={m.label_kind()}
        value={kind}
        onValueChange={(value) => {
          if (value === 'expense' || value === 'income' || value === 'transfer') setKind(value)
        }}
      >
        <ToggleGroupItem value="expense">{m.label_expense()}</ToggleGroupItem>
        <ToggleGroupItem value="income">{m.label_income()}</ToggleGroupItem>
        <ToggleGroupItem value="transfer">{m.label_transfer()}</ToggleGroupItem>
      </ToggleGroup>
      {kind === 'transfer' ? (
        <NewTransferForm close={close} />
      ) : (
        <TransactionForm close={close} fixedType={kind} compactDetails={compact} />
      )}
    </div>
  )
}

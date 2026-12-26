import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';
import { m } from '#/shared/i18n';
import { AmountField } from '@dqfinance/ui/amount-field';
import { Button } from '@dqfinance/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { Field, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Section, Sections } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { listProducts, useAccounts, useCreateProduct } from '#/features/accounts/accounts-api';
import { percentToBps } from '#/features/accounts/rates';
import { useCreateTransfer } from './transfers-api';

const FORM_ID = 'new-pocket-form';

/**
 * A pocket as a page: the money set aside inside an account, with its own rate (design D14).
 * The amount is recorded as a transfer from the parent, never as an adjustment.
 */
export function NewPocketPage({ productId }: { productId?: string }) {
  const accounts = useAccounts();
  const create = useCreateProduct();
  const transfer = useCreateTransfer();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState('');
  const [payout, setPayout] = useState<'daily' | 'monthly'>('monthly');
  // The pocket a previous attempt created, so a retry does not create it twice.
  const [created, setCreated] = useState<string | null>(null);

  if (accounts.isPending) return <ListSkeleton rows={4} />;
  if (accounts.error) {
    return (
      <p role="alert" className="py-10 text-sm text-destructive">
        {accounts.error.message}
      </p>
    );
  }

  // A pocket lives inside a product, and a pocket cannot hold another pocket.
  const parent = listProducts(accounts.data).find((product) => product.id === productId);
  const valid = parent && parent.type !== 'pocket' ? parent : undefined;
  const pending = create.isPending || transfer.isPending;

  const backLink = (
    <nav aria-label={m.nav_accounts()}>
      <Link to="/accounts" className="label-mono group inline-flex gap-2 text-muted-foreground hover:text-ink">
        <span aria-hidden className="transition-transform duration-500 group-hover:-translate-x-1">
          ←
        </span>
        {m.nav_accounts()}
      </Link>
    </nav>
  );

  async function submit(form: FormData) {
    if (!valid) return;
    setError(null);
    const saved: string[] = created ? [m.toast_pocket_created()] : [];
    // What this attempt saved, so a retry only toasts what it really saved.
    let pocketAdded = false;
    let transferAdded = false;
    try {
      let pocketId = created;
      if (!pocketId) {
        const pocket = await create.mutateAsync({
          bankAccountId: valid.bankAccountId,
          type: 'pocket',
          parentProductId: valid.id,
          name: String(form.get('name')).trim(),
          currency: valid.currency,
          annualRateBps: rate ? percentToBps(Number(rate)) : undefined,
          yieldPayout: rate ? payout : undefined,
        });
        pocketId = pocket.id;
        setCreated(pocket.id);
        saved.push(m.toast_pocket_created());
        pocketAdded = true;
      }
      const amount = Number(form.get('amount') ?? 0);
      if (amount > 0) {
        await transfer.mutateAsync({
          from: { type: 'product', id: valid.id },
          to: { type: 'product', id: pocketId },
          amount,
        });
        saved.push(m.toast_transfer_created());
        transferAdded = true;
      }
      if (pocketAdded) toast.success(m.toast_pocket_created());
      if (transferAdded) toast.success(m.toast_transfer_created());
      void navigate({ to: '/accounts/$type/$id', params: { type: 'product', id: pocketId } });
    } catch (failure) {
      // Say what was saved, and keep it so a retry does not create it twice.
      const message = failure instanceof Error ? failure.message : m.error_generic();
      setError(saved.length ? m.accounts_new_partial({ created: saved.join(' '), error: message }) : message);
    }
  }

  if (!valid) {
    return (
      <>
        <header className="grid gap-4 pt-6 pb-8 md:pt-10 md:pb-12">
          {backLink}
          <h1 className="type-title font-medium text-ink">{m.accounts_new_pocket_title()}</h1>
        </header>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.accounts_empty()}</EmptyTitle>
            <EmptyDescription>{m.accounts_new_pocket_no_parent()}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" asChild>
              <Link to="/accounts">{m.nav_accounts()}</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </>
    );
  }

  return (
    <Sections>
      <header className="grid gap-6 pt-6 pb-8 md:pt-10 md:pb-12 lg:grid-cols-12 lg:items-end lg:gap-x-12">
        <div className="grid gap-4 lg:col-span-8">
          {backLink}
          <h1 className="type-title font-medium text-ink">{m.accounts_new_pocket_title()}</h1>
          {/* The pocket lives inside this account, so it is shown read-only. */}
          <p className="text-sm text-muted-foreground">
            {m.label_account()}: {valid.name}
            {valid.last4 && <span className="label-mono ml-2 text-muted-foreground">•••• {valid.last4}</span>}
          </p>
        </div>
        {/* Reachable at the top on mobile; the form repeats it at the end. */}
        <div className="lg:col-span-4 lg:justify-self-end">
          <Button type="submit" form={FORM_ID} className="w-full lg:w-auto" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {m.action_create()}
          </Button>
        </div>
      </header>

      {/* onSubmit, not action: React clears an action form after it runs, losing a failed create's fields. */}
      <form
        id={FORM_ID}
        className="grid"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(new FormData(event.currentTarget));
        }}
      >
        {/* The amount comes first and large: the money set aside is the number that matters. */}
        <Section label={m.label_amount()}>
          <AmountField
            id="new-pocket-amount"
            name="amount"
            label={m.accounts_new_pocket_amount()}
            description={m.accounts_new_pocket_amount_hint()}
            min="0"
            className="max-w-xl"
          >
            <span className="label-mono self-center text-muted-foreground">{valid.currency}</span>
          </AmountField>
        </Section>

        <Section label={m.product_pocket()}>
          <FieldGroup className="max-w-xl">
            <Field>
              <FieldLabel htmlFor="new-pocket-name">{m.label_name()}</FieldLabel>
              <Input id="new-pocket-name" name="name" required maxLength={80} autoFocus />
            </Field>

            <Field>
              <FieldLabel htmlFor="new-pocket-rate">{m.product_annual_rate()}</FieldLabel>
              <Input
                id="new-pocket-rate"
                name="annualRate"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
              />
              {/* The payout only matters once there is a rate. */}
              {rate && (
                <div className="flex items-center gap-3">
                  <span className="label-mono text-muted-foreground">{m.yield_payout_label()}</span>
                  <ToggleGroup
                    type="single"
                    aria-label={m.yield_payout_label()}
                    value={payout}
                    onValueChange={(value) => setPayout(value as 'daily' | 'monthly')}
                  >
                    <ToggleGroupItem value="daily">{m.yield_payout_daily()}</ToggleGroupItem>
                    <ToggleGroupItem value="monthly">{m.yield_payout_monthly()}</ToggleGroupItem>
                  </ToggleGroup>
                </div>
              )}
            </Field>
          </FieldGroup>
        </Section>

        <div className="grid gap-5 pb-8 lg:grid-cols-12 lg:gap-x-12">
          <div className="grid gap-4 lg:col-span-9 lg:col-start-4">
            <FieldError>{error}</FieldError>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" asChild>
                <Link to="/accounts">{m.action_cancel()}</Link>
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Spinner data-icon="inline-start" />}
                {m.action_create()}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </Sections>
  );
}

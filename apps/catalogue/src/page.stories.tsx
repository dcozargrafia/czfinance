import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Eyebrow, PageHeader, rowsClass, Section, Sections } from '@dqfinance/ui/page';
import { PlusIcon } from 'lucide-react';
import preview from '../.storybook/preview';
import { money } from './shared/sample-data';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: PageHeader });

function Balances() {
  return (
    <ul className={rowsClass}>
      <li className="flex justify-between py-4">
        {m.product_checking()} <span className="tabular-nums">{money(1248.5)}</span>
      </li>
      <li className="flex justify-between py-4">
        {m.product_savings()} <span className="tabular-nums">{money(9300)}</span>
      </li>
    </ul>
  );
}

export const Page = meta.story({
  parameters: { layout: 'fullscreen' },
  render: () => (
    <main className="container-page">
      <PageHeader
        title={m.accounts_title()}
        actions={<Button>{m.action_add()}</Button>}
        mobileActions={
          <Button size="icon" aria-label={m.action_add()}>
            <PlusIcon />
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">{m.accounts_empty_description()}</p>
      </PageHeader>
      <Sections>
        <Section label={m.label_balance()} action={<Button variant="link">{m.action_view_all()}</Button>}>
          <Balances />
        </Section>
        <Section label={m.budgets_monthly()}>
          <Balances />
        </Section>
      </Sections>
    </main>
  ),
});

export const Eyebrows = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="index and text">
        <Eyebrow index="01">{m.overview_total_balance()}</Eyebrow>
      </Specimen>
      <Specimen name="index">
        <Eyebrow index="02" />
      </Specimen>
      <Specimen name="text">
        <Eyebrow>{m.overview_total_balance()}</Eyebrow>
      </Specimen>
    </Specimens>
  ),
});

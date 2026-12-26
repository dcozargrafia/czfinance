import { m } from '@dqfinance/i18n/messages';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@dqfinance/ui/table';
import preview from '../.storybook/preview';
import { money } from './shared/sample-data';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Table });

function Movements({ selected }: { selected?: boolean }) {
  const rows = [
    { date: '2026-03-02', category: m.category_default_food(), amount: 48.2 },
    { date: '2026-03-05', category: m.category_default_transport(), amount: 12 },
    { date: '2026-03-09', category: m.category_default_subscriptions(), amount: 9.99 },
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{m.label_date()}</TableHead>
          <TableHead>{m.label_category()}</TableHead>
          <TableHead className="text-right">{m.label_amount()}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => (
          <TableRow key={row.date} data-state={selected && index === 1 ? 'selected' : undefined}>
            <TableCell>{row.date}</TableCell>
            <TableCell>{row.category}</TableCell>
            <TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={2}>{m.spending_total()}</TableCell>
          <TableCell className="text-right tabular-nums">{money(70.19)}</TableCell>
        </TableRow>
      </TableFooter>
      <TableCaption>{m.import_preview()}</TableCaption>
    </Table>
  );
}

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="default" wide>
        <Movements />
      </Specimen>
      <Specimen name="hover, every row" force="hover" wide>
        <Movements />
      </Specimen>
      <Specimen name="second row selected" wide>
        <Movements selected />
      </Specimen>
    </Specimens>
  ),
});

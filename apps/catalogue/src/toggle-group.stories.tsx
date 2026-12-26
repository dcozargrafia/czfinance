import { m } from '@dqfinance/i18n/messages';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: ToggleGroup });

function PeriodToggle({ size, disabled }: { size?: 'sm' | 'default' | 'lg'; disabled?: boolean }) {
  return (
    <ToggleGroup type="single" defaultValue="month" size={size} disabled={disabled} aria-label={m.period_label()}>
      <ToggleGroupItem value="week">{m.period_week()}</ToggleGroupItem>
      <ToggleGroupItem value="month">{m.period_month()}</ToggleGroupItem>
      <ToggleGroupItem value="year">{m.period_year()}</ToggleGroupItem>
    </ToggleGroup>
  );
}

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="default">
        <PeriodToggle />
      </Specimen>
      <Specimen name="hover" force="hover">
        <PeriodToggle />
      </Specimen>
      <Specimen name="focus" force="focus">
        <PeriodToggle />
      </Specimen>
      <Specimen name="disabled">
        <PeriodToggle disabled />
      </Specimen>
      <Specimen name="sm">
        <PeriodToggle size="sm" />
      </Specimen>
      <Specimen name="lg">
        <PeriodToggle size="lg" />
      </Specimen>
    </Specimens>
  ),
});

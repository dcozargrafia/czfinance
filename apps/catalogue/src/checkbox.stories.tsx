import { m } from '@dqfinance/i18n/messages';
import { Checkbox } from '@dqfinance/ui/checkbox';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Checkbox });

const states = [
  { name: 'rest' },
  { name: 'hover', force: 'hover' },
  { name: 'focus', force: 'focus' },
  { name: 'disabled', disabled: true },
  { name: 'invalid', 'aria-invalid': true },
] as const;

export const Variants = meta.story({
  render: () => (
    <Specimens>
      {states.map(({ name, ...state }) => {
        const { force, ...props } = { force: undefined, ...state };
        return (
          <Specimen key={name} name={name} force={force}>
            {[false, true].map((checked) => (
              <label key={String(checked)} className="flex items-center gap-4 text-sm">
                <Checkbox defaultChecked={checked} {...props} />
                {m.transactions_excluded_toggle()}
              </label>
            ))}
          </Specimen>
        );
      })}
    </Specimens>
  ),
});

import { m } from '@dqfinance/i18n/messages';
import {
  Autocomplete,
  AutocompleteItem,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@dqfinance/ui/combobox';
import preview from '../.storybook/preview';
import { countries, type CodeItem } from './shared/sample-data';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Combobox });

const banks = ['BBVA', 'Bankinter', 'CaixaBank', 'ING', 'Openbank', 'Santander'];

function CountryCombobox({
  open,
  search,
  chosen,
  disabled,
  invalid,
}: {
  open?: boolean;
  search?: string;
  chosen?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const items = countries();
  return (
    <Combobox
      items={items}
      defaultOpen={open}
      defaultInputValue={search}
      defaultValue={items.find(({ code }) => code === chosen) ?? null}
      itemToStringLabel={(item: CodeItem) => item.label}
      isItemEqualToValue={(item: CodeItem, selected: CodeItem) => item.code === selected.code}
      disabled={disabled}
    >
      <ComboboxInput aria-label={m.label_country()} aria-invalid={invalid} />
      <ComboboxContent>
        <ComboboxEmpty>{m.label_no_results()}</ComboboxEmpty>
        <ComboboxList>
          {(item: CodeItem) => (
            <ComboboxItem key={item.code} value={item} disabled={item.code === 'BR'}>
              {item.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

function BankAutocomplete({ open }: { open?: boolean }) {
  return (
    <Autocomplete items={banks} defaultOpen={open}>
      <ComboboxInput aria-label={m.label_bank()} placeholder={m.bank_connections_search()} showTrigger={false} />
      <ComboboxContent>
        <ComboboxList>
          {(bank: string) => (
            <AutocompleteItem key={bank} value={bank}>
              {bank}
            </AutocompleteItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Autocomplete>
  );
}

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <div className="w-full">
          <CountryCombobox />
        </div>
      </Specimen>
      <Specimen name="chosen">
        <div className="w-full">
          <CountryCombobox chosen="ES" />
        </div>
      </Specimen>
      <Specimen name="hover" force="hover">
        <div className="w-full">
          <CountryCombobox chosen="ES" />
        </div>
      </Specimen>
      <Specimen name="focus" force="focus">
        <div className="w-full">
          <CountryCombobox chosen="ES" />
        </div>
      </Specimen>
      <Specimen name="disabled">
        <div className="w-full">
          <CountryCombobox chosen="ES" disabled />
        </div>
      </Specimen>
      <Specimen name="invalid">
        <div className="w-full">
          <CountryCombobox invalid />
        </div>
      </Specimen>
      <Specimen name="Autocomplete, free text">
        <div className="w-full">
          <BankAutocomplete />
        </div>
      </Specimen>
    </Specimens>
  ),
});

export const Open = meta.story({
  render: () => (
    <div className="max-w-xs">
      <CountryCombobox chosen="ES" open />
    </div>
  ),
});

export const NoResults = meta.story({
  render: () => (
    <div className="max-w-xs">
      <CountryCombobox search="zzz" open />
    </div>
  ),
});

export const AutocompleteOpen = meta.story({
  render: () => (
    <div className="max-w-xs">
      <BankAutocomplete open />
    </div>
  ),
});

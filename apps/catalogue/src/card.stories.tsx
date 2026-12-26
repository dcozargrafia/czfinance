import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@dqfinance/ui/card';
import { Field, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Card });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="header, content and footer">
        <Card className="w-full">
          <CardHeader>
            <CardTitle>{m.bank_connections_picker_title()}</CardTitle>
            <CardDescription>{m.bank_connections_picker_hint()}</CardDescription>
          </CardHeader>
          <CardContent>
            <Field>
              <FieldLabel htmlFor="bank">{m.label_bank()}</FieldLabel>
              <Input id="bank" placeholder={m.bank_connections_search()} />
            </Field>
          </CardContent>
          <CardFooter>
            <Button>{m.bank_connections_connect()}</Button>
          </CardFooter>
        </Card>
      </Specimen>
      <Specimen name="with action">
        <Card className="w-full">
          <CardHeader>
            <CardTitle>{m.budgets_title()}</CardTitle>
            <CardDescription>{m.budgets_empty_description()}</CardDescription>
            <CardAction>
              <Button variant="link">{m.action_view_all()}</Button>
            </CardAction>
          </CardHeader>
        </Card>
      </Specimen>
    </Specimens>
  ),
});

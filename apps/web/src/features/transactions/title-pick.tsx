import { useState } from 'react';
import { m } from '#/shared/i18n';
import { Badge } from '@dqfinance/ui/badge';
import { WrappingInput } from '@dqfinance/ui/wrapping-input';
import { TITLE_MAX } from './csv';

/** What a row about to be booked says about its title: the statement's text and the learned one. */
export type TitleCandidate = {
  statement: string | null;
  suggested?: string | null;
  /** The whole text of a statement or a bank when it is longer than a title, which `statement` cuts (D15). */
  fullText?: string | null;
};

/**
 * Title choices for rows about to be booked (#131): the inbox and the import preview. A row shows
 * the title the user typed, else the learned one, else the statement's text. Choices live on screen
 * only, and `scope` is what they belong to: a new scope drops them, so keys that only mean a
 * position (the import preview's rows) never carry a title to another statement.
 */
export function useTitlePick(scope?: unknown) {
  const [state, setState] = useState<{ scope: unknown; overrides: Record<string, string> }>({
    scope,
    overrides: {},
  });
  const overrides = state.scope === scope ? state.overrides : {};
  const typed = (key: string) => (Object.hasOwn(overrides, key) ? overrides[key] : undefined);
  const titleOf = (key: string, row: TitleCandidate) => typed(key) ?? row.suggested ?? row.statement ?? '';
  const isSuggested = (key: string, row: TitleCandidate) => Boolean(row.suggested) && typed(key) === undefined;
  const setTitle = (key: string, title: string) =>
    setState((current) => ({
      scope,
      overrides: { ...(current.scope === scope ? current.overrides : {}), [key]: title },
    }));
  /** The title to book a row with, only when it is not the statement's text: absent keeps that text. */
  const chosenTitle = (key: string, row: TitleCandidate) => {
    const title = titleOf(key, row).trim();
    return title && title !== (row.statement ?? '') ? title : undefined;
  };
  return { titleOf, isSuggested, setTitle, chosenTitle };
}

export type TitlePick = ReturnType<typeof useTitlePick>;

/** What the bank said that the title does not: nothing, the end its title has no room for, or all of it. */
function unsaidText(title: string, { statement, fullText }: TitleCandidate): string | null {
  const bankText = fullText ?? statement;
  if (!bankText || title === bankText) return null;
  return title && title === statement && bankText.startsWith(title) ? `…${bankText.slice(title.length)}` : bankText;
}

/**
 * The title field of one row, whole on any width (#248), and below it the suggestion mark and the
 * statement's text once the field does not say all of it. Left empty, it goes back to that text.
 */
export function TitleField({
  id,
  rowKey,
  row,
  label,
  placeholder,
  titles,
}: {
  id: string;
  rowKey: string;
  row: TitleCandidate;
  label: string;
  /** What the row is called when it has no title: the list shows the same fallback. */
  placeholder: string;
  titles: TitlePick;
}) {
  const title = titles.titleOf(rowKey, row);
  const unsaid = unsaidText(title.trim(), row);
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
      <WrappingInput
        id={id}
        aria-label={label}
        value={title}
        maxLength={TITLE_MAX}
        placeholder={placeholder}
        onChange={(event) => titles.setTitle(rowKey, event.target.value)}
        onBlur={() => {
          if (!title.trim()) titles.setTitle(rowKey, row.statement ?? '');
        }}
        className="max-w-96"
      />
      {titles.isSuggested(rowKey, row) && (
        <Badge variant="outline" className="justify-self-start">
          {m.title_suggested()}
        </Badge>
      )}
      {unsaid && <p className="text-sm wrap-anywhere text-muted-foreground">{m.title_statement({ text: unsaid })}</p>}
    </div>
  );
}

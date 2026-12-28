import { formatDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { toast } from 'sonner';

/** The last skip of a recurring row, with the way back: skipping leaves no movement to undo it from. */
export function SkippedDue({
  name,
  skippedOn,
  pending,
  undo,
}: {
  name: string;
  skippedOn: string;
  pending: boolean;
  undo: () => Promise<unknown>;
}) {
  const run = () =>
    undo().then(
      () => toast.success(m.toast_recurring_undone()),
      (error: Error) => toast.error(error.message),
    );
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
      {m.recurring_skipped_on({ date: formatDay(skippedOn) })}
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={m.recurring_undo_skip({ name })}
        onClick={() => void run()}
      >
        {m.action_undo()}
      </Button>
    </p>
  );
}

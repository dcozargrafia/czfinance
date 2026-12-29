import type { SourceRef } from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { useReopenSource } from './closing-api';

/** Reopening loses nothing, so it asks nothing. */
export function ReopenButton({ source, name }: { source: SourceRef; name: string }) {
  const reopen = useReopenSource();
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={m.closing_reopen_named({ name })}
      disabled={reopen.isPending}
      onClick={() =>
        reopen.mutate(source, {
          onSuccess: () => toast.success(m.toast_source_reopened()),
          onError: (error) => toast.error(error.message),
        })
      }
    >
      {reopen.isPending && <Spinner data-icon="inline-start" />}
      {m.closing_reopen()}
    </Button>
  );
}

import { m } from '@dqfinance/i18n/messages';
import { Toaster } from '@dqfinance/ui/sonner';
import { useEffect } from 'react';
import { toast } from 'sonner';
import preview from '../.storybook/preview';

// No `component`: its required `theme` comes from the toolbar, not from an arg.
const meta = preview.meta({});

/** Fires one toast of each kind when it mounts, and takes them away with the story. */
function Toasts() {
  useEffect(() => {
    toast.success(m.toast_transaction_created());
    toast.success(m.toast_category_merged(), { description: m.category_moved_count({ count: 12 }) });
    toast.error(m.error_network({ url: 'https://example.com' }));
    toast.loading(m.bank_connections_first_sync_pending());
    return () => {
      toast.dismiss();
    };
  }, []);
  return null;
}

export const Open = meta.story({
  render: (_args, { globals }) => (
    <>
      {/* Expanded, the list grows upwards from its row, so the story leaves it room. */}
      <div className="h-96" />
      <Toaster theme={globals.theme} expand visibleToasts={4} duration={Infinity} />
      <Toasts />
    </>
  ),
});

/** Fires a toast with a button behind which another one waits. */
function ActionToast() {
  useEffect(() => {
    toast.success(m.toast_transaction_created());
    toast.success(m.toast_transfer_inbox_undone(), { action: { label: m.transfers_undo(), onClick: () => {} } });
    return () => {
      toast.dismiss();
    };
  }, []);
  return null;
}

/** As the app shows them: a row of its own under the page, with the last one in front. */
export const WithAction = meta.story({
  render: (_args, { globals }) => (
    <>
      <div className="h-40" />
      <Toaster theme={globals.theme} duration={Infinity} />
      <ActionToast />
    </>
  ),
});

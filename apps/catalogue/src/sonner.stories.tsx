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
      <Toaster theme={globals.theme} expand visibleToasts={4} duration={Infinity} />
      <Toasts />
    </>
  ),
});

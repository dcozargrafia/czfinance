import { toast } from 'sonner';
import { m } from './i18n';

/** Long enough to notice a wrong tap and reach the button; the default fits a message without one. */
const UNDO_TOAST_MS = 10_000;

/**
 * Confirms an action with a button that takes it back. `undo` answers what to say once it is done.
 * It awaits instead of taking mutation callbacks: the row that opened the toast is gone by then.
 */
export function undoToast(message: string, undo: () => Promise<string>) {
  const run = async () => {
    try {
      toast.success(await undo());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : m.error_generic());
    }
  };
  toast.success(message, {
    duration: UNDO_TOAST_MS,
    // Sonner draws a small rounded button; the app's are square, and this one is pressed in a hurry.
    actionButtonStyle: { borderRadius: 0, height: 36, paddingInline: 12 },
    action: { label: m.action_undo(), onClick: () => void run() },
  });
}

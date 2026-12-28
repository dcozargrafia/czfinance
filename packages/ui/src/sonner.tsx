import { CircleCheck, Info, Loader2, OctagonX, TriangleAlert } from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

const EDGE = '16px';
// Sonner paints its own focus, black at 40%: it does not show on the dark theme. This is the global one.
const FOCUS =
  'focus-visible:shadow-none! focus-visible:outline-1! focus-visible:outline-offset-4! focus-visible:outline-signal!';

/**
 * One toast stack for the app, painted on a raised surface with a hairline border like a dialog:
 * square, no shadow, ink text. Sonner picks its own palette from `theme`, so the app passes
 * the one on screen.
 *
 * It does not float: while there is a toast it takes a row of its own where it is mounted, as tall as
 * the front toast, so it never covers a control. An open dialog covers it.
 */
function Toaster({ theme, ...props }: ToasterProps & { theme: 'light' | 'dark' }) {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: <CircleCheck aria-hidden />,
        info: <Info aria-hidden />,
        warning: <TriangleAlert aria-hidden />,
        error: <OctagonX aria-hidden />,
        loading: <Loader2 aria-hidden className="animate-spin" />,
      }}
      style={
        {
          // Sonner pins the list to the window; these put it back in the layout.
          position: 'relative',
          inset: 'auto',
          width: 'auto',
          zIndex: 1,
          margin: `0 ${EDGE} ${EDGE}`,
          // Room above the front toast for the edges of the two that can wait behind it.
          height: 'calc(var(--front-toast-height) + var(--gap) * 2)',
          fontFamily: 'inherit',
          '--normal-bg': 'var(--raised)',
          '--normal-text': 'var(--ink)',
          '--normal-border': 'var(--line)',
          '--border-radius': '0',
        } as React.CSSProperties
      }
      gap={8}
      mobileOffset={0}
      toastOptions={{
        className: FOCUS,
        classNames: { actionButton: FOCUS },
        style: { boxShadow: 'none', fontSize: '14px' },
        // 44px to tap; the negative margin keeps the toast as tall as one without a button.
        actionButtonStyle: {
          height: '44px',
          marginBlock: '-12px',
          paddingInline: '12px',
          borderRadius: 0,
          fontSize: '14px',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };

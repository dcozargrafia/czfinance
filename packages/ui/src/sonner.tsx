import { CircleCheck, Info, Loader2, OctagonX, TriangleAlert } from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useResolvedTheme } from '#/shared/ui/theme-switch';

/**
 * One toast stack for the app, painted on a raised surface with a hairline border like a dialog:
 * square, no shadow, ink text. Sonner picks its own palette from `theme`, so it follows the page.
 */
function Toaster(props: ToasterProps) {
  const theme = useResolvedTheme();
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
          fontFamily: 'inherit',
          '--normal-bg': 'var(--raised)',
          '--normal-text': 'var(--ink)',
          '--normal-border': 'var(--line)',
          '--border-radius': '0',
        } as React.CSSProperties
      }
      toastOptions={{ style: { boxShadow: 'none', fontSize: '14px' } }}
      {...props}
    />
  );
}

export { Toaster };

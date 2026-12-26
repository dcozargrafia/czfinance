import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The class the pseudo-states addon gives the styles of each state, and what wears it. Focus goes
 * only where the Tab key stops: not on a combobox's chevron, and in a toggle group on the chosen
 * item. Both get their `tabindex` too late to read it here, so they are named.
 */
const forcedStates = {
  hover: { className: 'pseudo-hover', targets: 'a, button, input, textarea, tr' },
  focus: {
    className: 'pseudo-focus-visible',
    targets:
      ":is(a, button, input, textarea):not([tabindex='-1'], [data-slot='combobox-input'] > button), [role='radio'][aria-checked='true']",
  },
};

/** The specimens of one component, a column on a phone and as many as fit on a desktop. */
export function Specimens({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-x-12 gap-y-10">{children}</div>
  );
}

/**
 * One variant or state under its name in the code. `force` holds its controls in a state that needs
 * a pointer or a keyboard. `wide` takes the whole row.
 */
export function Specimen({
  name,
  force,
  wide,
  children,
}: {
  name: string;
  force?: keyof typeof forcedStates;
  wide?: boolean;
  children: ReactNode;
}) {
  const controls = useRef<HTMLDivElement>(null);

  // By hand, not with the addon's `pseudo` parameter: that one does not run again when the toolbar
  // changes the theme or the language and the story mounts anew.
  useEffect(() => {
    if (!force) return;
    const { className, targets } = forcedStates[force];
    controls.current?.querySelectorAll(targets).forEach((control) => control.classList.add(className));
  }, [force]);

  return (
    <section className={wide ? 'col-span-full min-w-0' : 'min-w-0'}>
      <h2 className="label-mono mb-4 text-faint">{name}</h2>
      <div ref={controls} className="flex flex-wrap items-center gap-4">
        {children}
      </div>
    </section>
  );
}

import * as React from 'react';
import { cn } from 'cn';
import { fieldClass } from '#ui/input';

const toOneLine = (text: string) => text.replace(/[\r\n]+/g, ' ');

/** A pasted line break becomes a space, with the caret left where the browser put it. */
function dropLineBreaks(field: HTMLTextAreaElement) {
  if (!/[\r\n]/.test(field.value)) return;
  const caret = toOneLine(field.value.slice(0, field.selectionStart)).length;
  field.value = toOneLine(field.value);
  field.setSelectionRange(caret, caret);
}

/**
 * A one-line value whose whole text shows: it wraps and grows where an Input would hide the rest.
 * The value never holds a line break, and Enter closes the keyboard instead of adding one.
 *
 * The height comes from a hidden copy of the text in the same grid cell, because the browsers
 * without `field-sizing` would cut the text, and measuring each field in JavaScript is slow in a long list.
 */
function WrappingInput({
  className,
  value,
  placeholder,
  onChange,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<'textarea'>, 'value' | 'defaultValue' | 'rows'> & { value: string }) {
  return (
    <div
      data-slot="wrapping-input"
      // The trailing space keeps the height of a last line that ends in one.
      data-text={`${value || placeholder || ''} `}
      className={cn(
        'grid w-full min-w-0 grid-cols-[minmax(0,1fr)] after:invisible after:border after:border-transparent after:content-[attr(data-text)]',
        'after:px-3 after:py-2.25 after:text-base after:wrap-anywhere after:whitespace-pre-wrap after:[grid-area:1/1]',
        className,
      )}
    >
      <textarea
        rows={1}
        enterKeyHint="done"
        value={value}
        placeholder={placeholder}
        className={cn(
          fieldClass,
          'h-full min-h-11 resize-none overflow-hidden py-2.25 wrap-anywhere whitespace-pre-wrap [grid-area:1/1] selection:bg-signal selection:text-canvas',
        )}
        onChange={(event) => {
          dropLineBreaks(event.currentTarget);
          onChange?.(event);
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          // Enter also accepts a word in an input method, which is not the end of the title.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.defaultPrevented) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        {...props}
      />
    </div>
  );
}

export { WrappingInput };

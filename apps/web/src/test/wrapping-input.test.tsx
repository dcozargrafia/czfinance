import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { WrappingInput } from '@dqfinance/ui/wrapping-input';

function Example() {
  const [value, setValue] = useState('RECIBO');
  return <WrappingInput aria-label="title" value={value} onChange={(event) => setValue(event.target.value)} />;
}

const field = () => screen.getByLabelText('title') as HTMLTextAreaElement;

describe('a one-line value that wraps (#248)', () => {
  afterEach(cleanup);

  it('turns pasted line breaks into spaces', () => {
    render(<Example />);
    fireEvent.change(field(), { target: { value: 'RECIBO\r\nLUZ\n\nENERO' } });
    expect(field().value).toBe('RECIBO LUZ ENERO');
  });

  it('leaves the field on Enter, which adds no line', () => {
    render(<Example />);
    field().focus();
    expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(false);
    expect(document.activeElement).not.toBe(field());
    expect(field().value).toBe('RECIBO');
  });

  it('keeps the field while Enter accepts a word of an input method', () => {
    render(<Example />);
    field().focus();
    expect(fireEvent.keyDown(field(), { key: 'Enter', isComposing: true })).toBe(true);
    expect(document.activeElement).toBe(field());
  });
});

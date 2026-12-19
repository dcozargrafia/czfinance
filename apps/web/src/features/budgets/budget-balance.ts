export function budgetBalance({ left, close }: { left: number; close: boolean }) {
  const overLimit = left < 0;
  return { amount: Math.abs(left), overLimit, close: !overLimit && close };
}

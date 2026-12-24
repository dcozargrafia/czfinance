type MovementType = 'income' | 'expense';

/**
 * Kept per device rather than derived from the latest movement: bank sync, generated recurring
 * expenses and backdated entries would otherwise decide what "last used" means. The user id keeps a
 * shared device or a guest session from leaking into another account.
 */
export const lastSourceStorageKey = (userId: string, type: MovementType) => `dqfinance:last-source:${userId}:${type}`;

export function readLastSource(userId: string, type: MovementType): string | null {
  try {
    return localStorage.getItem(lastSourceStorageKey(userId, type));
  } catch {
    // Storage can be unavailable (private mode, blocked cookies): the form just proposes nothing.
    return null;
  }
}

export function rememberLastSource(userId: string, type: MovementType, sourceKey: string) {
  try {
    localStorage.setItem(lastSourceStorageKey(userId, type), sourceKey);
  } catch {
    // Same as reading: losing the memory only costs a tap next time.
  }
}

/** Starting over deletes the sources, so what this device remembered of them goes too (#135). */
export function forgetLastSources(userId: string) {
  try {
    localStorage.removeItem(lastSourceStorageKey(userId, 'income'));
    localStorage.removeItem(lastSourceStorageKey(userId, 'expense'));
  } catch {
    // Same as reading: a source that no longer exists is never proposed anyway.
  }
}

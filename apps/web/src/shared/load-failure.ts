import { ApiError } from './api';
import { m } from './i18n';

/**
 * The words for something that did not load, next to its retry button: the failure's own message,
 * or a short one that does not repeat what the button says. The browser's own text stays out.
 */
export const loadFailureText = (error: unknown) =>
  error instanceof ApiError && error.code !== 'unexplained' ? error.message : m.error_load();

import { getGlobalStartContext } from '@tanstack/react-start';

/**
 * The nonce `server.ts` set for this request, through a context Start's types do not know. The browser has
 * none: there the router reads the nonce from the page.
 */
export const pageNonce = () => (getGlobalStartContext() as { nonce?: string } | undefined)?.nonce;

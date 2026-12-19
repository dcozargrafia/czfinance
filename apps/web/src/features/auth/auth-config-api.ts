import { useAuthConfig } from './auth-api';

export { useAuthConfig };

type AuthConfig = NonNullable<ReturnType<typeof useAuthConfig>['data']>;

/**
 * Whether to offer "Create an account". The first account is always allowed: it becomes the administrator.
 * Until the config loads (or if it fails) the link stays, and the server refuses a closed sign-up anyway.
 */
export const signUpOffered = (config: AuthConfig | undefined) =>
  !config || config.needsSetup || config.registrationMode !== 'closed';

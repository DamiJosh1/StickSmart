/**
 * Temporary lock for direct Google sign-in / sign-up while the live domain
 * completes Firebase authorization. Flip to `false` once Google auth is ready.
 */
export const GOOGLE_AUTH_TEMP_LOCKED = true;
export const GOOGLE_AUTH_LOCKED_SIGN_IN_MESSAGE =
  'Google sign-in is not available yet. Please sign in with your email and password above.';
export const GOOGLE_AUTH_LOCKED_SIGN_UP_MESSAGE =
  'Google sign-up is not available yet. Please create your account with your email and password above.';

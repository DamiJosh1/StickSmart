/**
 * Temporary lock for direct Google sign-in / sign-up while the live domain
 * completes Firebase authorization. Re-enabled now that domain auth is active.
 */
export const GOOGLE_AUTH_TEMP_LOCKED = false;
export const GOOGLE_AUTH_LOCKED_SIGN_IN_MESSAGE =
  'Google sign-in is not available right now. Please sign in with your email and password above.';
export const GOOGLE_AUTH_LOCKED_SIGN_UP_MESSAGE =
  'Google sign-up is not available right now. Please create your account with your email and password above.';

/**
 * Require email verification for signups, onboarding, and Paystack checkout.
 */
export const REQUIRE_EMAIL_VERIFICATION = true;

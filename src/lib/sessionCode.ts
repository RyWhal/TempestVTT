// Session code generation and validation

// Character set excluding ambiguous characters (0, O, I, 1). 32 symbols, so a
// random byte maps onto it without modulo bias (256 % 32 === 0).
const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generate a session code in the format XXXX-XXXX.
 *
 * The code is the only thing standing between a stranger and a table, so it is
 * drawn from the platform CSPRNG rather than Math.random().
 */
export const generateSessionCode = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const chars = Array.from(bytes, (byte) => CHARSET[byte % CHARSET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
};

/**
 * Validate session code format
 */
export const isValidSessionCodeFormat = (code: string): boolean => {
  const pattern = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
  return pattern.test(code.toUpperCase());
};

/**
 * Normalize session code (uppercase, add hyphen if needed)
 */
export const normalizeSessionCode = (code: string): string => {
  const cleaned = code.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return code.toUpperCase();
};

/**
 * A link that opens the join form with the code filled in. The code sits after
 * the #, which browsers keep to themselves, so it stays out of server logs.
 */
export const inviteLink = (origin: string, code: string): string => `${origin}/play?mode=join#${code}`;

/** The table code in an invite link's hash, or null when there is none. */
export const inviteCodeFromHash = (hash: string): string | null => {
  const code = normalizeSessionCode(hash.replace(/^#/, ''));
  return isValidSessionCodeFormat(code) ? code : null;
};

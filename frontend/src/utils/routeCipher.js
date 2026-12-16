/**
 * Route ID obfuscation utility.
 *
 * Encodes record IDs (UUIDs or strings) into URL-safe opaque strings so that
 * raw database IDs are never visible in the browser address bar.
 *
 * Approach: XOR each character of the stringified ID with a static salt,
 * then Base64-encode the result and make it URL-safe.
 *
 * NOTE: This is obfuscation, NOT cryptographic encryption. Real
 * authorization is enforced by the JWT token on every API call.
 */

const SALT = 'guidelineiq_route_2026';

/**
 * Encode a record ID into a URL-safe opaque string.
 * @param {string|number} id - The record ID (e.g. UUID string)
 * @returns {string} URL-safe encoded string
 */
export const encodeRecordId = (id) => {
  if (id === null || id === undefined || String(id).trim() === '') {
    throw new Error('Invalid record ID');
  }
  const str = String(id);
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) ^ SALT.charCodeAt(i % SALT.length);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  // Make URL-safe: replace + -> -, / -> _, strip =
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/**
 * Decode a URL-safe encoded string back to the original record ID.
 * @param {string} encoded - The encoded string from the URL
 * @returns {string} The original record ID
 * @throws {Error} If the encoded string is invalid or tampered
 */
export const decodeRecordId = (encoded) => {
  if (!encoded || typeof encoded !== 'string') {
    throw new Error('Invalid encoded record ID');
  }
  let base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4;
  if (pad) {
    base64 += '='.repeat(4 - pad);
  }

  let binary;
  try {
    binary = atob(base64);
  } catch {
    throw new Error('Invalid encoded record ID');
  }

  let result = '';
  for (let i = 0; i < binary.length; i++) {
    result += String.fromCharCode(
      binary.charCodeAt(i) ^ SALT.charCodeAt(i % SALT.length)
    );
  }

  // Validate decoded ID is a safe non-empty identifier (UUID / alphanumeric / hyphen / underscore)
  if (!result || !/^[a-zA-Z0-9_-]+$/.test(result)) {
    throw new Error('Invalid encoded record ID');
  }
  return result;
};


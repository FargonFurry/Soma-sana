/**
 * ALPHA Encoding Module
 * Previously used an `n(...)` form that dropped non-letters (digits/dashes/etc).
 * This broke storage for API keys and messages.
 *
 * Now uses base64 for a simple reversible obfuscation while keeping the same API:
 *   Alpha.encode(text) -> string
 *   Alpha.decode(encoded) -> string
 */
 const Alpha = (() => {
  const LEGACY_PREFIX = 'n(';

  // --- Legacy `n(...)` decoder (keeps backward compatibility) ---
  function numToLetter(num) {
    num = ((num - 1) % 26) + 1;
    return String.fromCharCode(64 + num);
  }
  function letterToNum(letter) {
    const code = letter.toUpperCase().charCodeAt(0);
    if (code >= 65 && code <= 90) return code - 64;
    return 0;
  }
  function legacyEncode(text) {
    const numbers = String(text)
      .split('')
      .map((ch) => letterToNum(ch))
      .filter((n) => n > 0);
    if (numbers.length === 0) return '';
    return `n(${numbers.join('+')})`;
  }
  function legacyDecode(encoded) {
    const match = String(encoded).match(/n\(([\d+]+)\)/);
    if (!match) return encoded;
    const numbers = match[1].split('+').map(Number);
    return numbers.map((n) => numToLetter(n)).join('');
  }

  // --- Base64 encode/decode (reversible) ---
  function base64EncodeUnicode(str) {
    const text = String(str ?? '');
    try {
      const bytes = new TextEncoder().encode(text);
      let binary = '';
      for (const b of bytes) binary += String.fromCharCode(b);
      return btoa(binary);
    } catch {
      // Fallback for older browsers
      return btoa(unescape(encodeURIComponent(text)));
    }
  }

  function base64DecodeUnicode(b64) {
    const encoded = String(b64 ?? '');
    try {
      const binary = atob(encoded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    } catch {
      // Fallback for older browsers
      return decodeURIComponent(escape(atob(encoded)));
    }
  }

  function encode(text) {
    // Always encode using base64 now.
    // Keeping legacy encoder internally in case you need to migrate stored data later.
    void legacyEncode;
    return base64EncodeUnicode(text);
  }

  function decode(encoded) {
    const str = String(encoded ?? '');
    if (str.startsWith(LEGACY_PREFIX)) return legacyDecode(str);
    // If it isn't legacy, treat as base64. If it fails, return the original string.
    try {
      return base64DecodeUnicode(str);
    } catch {
      return encoded;
    }
  }

  return { encode, decode };
})();
window.Alpha = Alpha;
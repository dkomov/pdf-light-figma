import { sha256 } from "@noble/hashes/sha2.js";

// Figma's nested iframe may not expose crypto.subtle. Hash locally without
// depending on secure-context browser APIs or making network requests.
export function profileFingerprint(data: Uint8Array) {
  return Array.from(sha256(data), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

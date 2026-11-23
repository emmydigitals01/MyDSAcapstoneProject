import { randomBytes, randomUUID } from "node:crypto";

// UUIDs identify internal records and do not need to be read aloud.
export function newId() {
  return randomUUID();
}

// Excludes easily confused characters such as I, O, 0, and 1.
const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Creates a short, readable booking reference using secure randomness.
export function newReference() {
  const length = 8;
  const letters = [];

  // Rejection sampling prevents characters from being biased by the byte range.
  while (letters.length < length) {
    const byte = randomBytes(1)[0];
    if (byte < 256 - (256 % REFERENCE_ALPHABET.length)) {
      // Convert the byte into an index in the readable alphabet.
      letters.push(REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]);
    }
  }

  return letters.join("");
}

const PASSWORD_ITERATIONS = 100_000;
const PASSWORD_ROUNDS = 6;

export function randomToken(bytes: number): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function bytesToBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

// Compare digests, not the raw strings, so a shorter guess does not return early.
export async function tokensMatch(provided: string, secret: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(secret)),
  ]);
  const actual = new Uint8Array(left);
  const expected = new Uint8Array(right);
  let difference = actual.length === expected.length ? 0 : 1;
  const length = Math.max(actual.length, expected.length);
  for (let index = 0; index < length; index++) difference |= (actual[index] ?? 0) ^ (expected[index] ?? 0);
  return difference === 0;
}

export async function deriveTurnSeeds(secret: string, fromTurn: number, count: number): Promise<Map<number, number>> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const seeds = new Map<number, number>();
  for (let turn = fromTurn; turn < fromTurn + count; turn++) {
    const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(`westbound-turn:${turn}`));
    seeds.set(turn, new DataView(digest).getUint32(0, false));
  }
  return seeds;
}

export async function derivePassword(password: string, salt: string): Promise<string> {
  let material = new TextEncoder().encode(password);
  const baseSalt = base64UrlToBytes(salt);
  for (let round = 0; round < PASSWORD_ROUNDS; round++) {
    const roundSalt = new Uint8Array(baseSalt.length + 1);
    roundSalt.set(baseSalt);
    roundSalt[baseSalt.length] = round;
    const key = await crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: roundSalt, iterations: PASSWORD_ITERATIONS }, key, 256,
    );
    material = new Uint8Array(bits);
  }
  return bytesToBase64Url(material);
}

export async function verifyPassword(password: string, salt: string, expected: string): Promise<boolean> {
  const actual = await derivePassword(password, salt);
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < actual.length; index++) difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

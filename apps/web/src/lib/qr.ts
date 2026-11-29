// Rotating member QR tokens: v1.<gymId>.<memberId>.<window>.<nonce>.<hmac>
// DEMO ONLY: in production the token is issued by the API (member app fetches it) and
// verified by the API with a per-gym secret from the secret manager; nonces live in Redis.
import { DomainError } from "./domain";

export const QR_WINDOW_SECONDS = 30;

function demoSecret(gymId: string) {
  return `gymflow-demo-secret::${gymId}`;
}

async function hmac(secret: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return Array.from(new Uint8Array(sig))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomNonce(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function issueQrToken(gymId: string, memberId: string, now = Date.now()): Promise<string> {
  const window = Math.floor(now / 1000 / QR_WINDOW_SECONDS);
  const nonce = randomNonce();
  const body = `v1.${gymId}.${memberId}.${window}.${nonce}`;
  return `${body}.${await hmac(demoSecret(gymId), body)}`;
}

/** Verifies signature, gym scope and freshness. Replay (nonce reuse) is checked when recording the check-in. */
export async function verifyQrToken(
  token: string,
  expectedGymId: string,
  now = Date.now(),
): Promise<{ memberId: string; nonce: string }> {
  const parts = token.trim().split(".");
  if (parts.length !== 6 || parts[0] !== "v1") throw new DomainError("QR_INVALID", "Not a GymFlow QR code");
  const [, gymId, memberId, windowStr, nonce, sig] = parts;
  const expected = await hmac(demoSecret(gymId), parts.slice(0, 5).join("."));
  if (expected !== sig) throw new DomainError("QR_INVALID", "QR signature is invalid");
  if (gymId !== expectedGymId) throw new DomainError("QR_WRONG_GYM", "This QR code belongs to a different gym");
  const current = Math.floor(now / 1000 / QR_WINDOW_SECONDS);
  const w = Number(windowStr);
  if (!Number.isInteger(w) || Math.abs(current - w) > 1) throw new DomainError("QR_EXPIRED", "QR code has expired — ask the member to refresh");
  return { memberId, nonce };
}

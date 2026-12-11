import { randomBytes, randomUUID } from "crypto";

export function newId(): string {
  return randomUUID();
}

export function generateToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

const JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateJoinCode(length = 6): string {
  const buf = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += JOIN_CODE_ALPHABET[buf[i] % JOIN_CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getBootstrapGameMasterEmails(): Set<string> {
  const raw = process.env.BOOTSTRAP_GAME_MASTER_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

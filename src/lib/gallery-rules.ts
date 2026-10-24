export const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_BYTES = 10 * 1024 * 1024;
export const OWNER_EMAIL_DOMAIN = "owner.memorias.local";

export function extFor(type: string) {
  return type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
}

export function validateImage(file: { type: string; size: number }): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return "Apenas imagens JPEG, PNG ou WebP";
  if (file.size > MAX_BYTES) return "A imagem deve ter menos de 10 MB";
  return null;
}

/** Usernames map to an internal sign-in identity; never shown to users. */
export function usernameToEmail(username: string) {
  const u = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) return null;
  return `${u}@${OWNER_EMAIL_DOMAIN}`;
}

/** Real Supabase accounts use their email; legacy username identities still work. */
export function loginIdentity(value: string) {
  const identity = value.trim().toLowerCase();
  if (identity.includes("@")) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity) ? identity : null;
  }
  return usernameToEmail(identity);
}

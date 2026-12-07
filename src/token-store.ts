import fs from "fs";
import path from "path";

export const TOKEN_PATH = path.resolve(process.cwd(), ".spotify-token.json");

export interface StoredToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  /** Unix timestamp (ms) when the user originally authorized. */
  authorizedAt: number;
}

export function saveToken(token: StoredToken): void {
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(token, null, 2));
}

export function loadToken(): StoredToken | null {
  if (!fs.existsSync(TOKEN_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(TOKEN_PATH, "utf-8"));
  } catch {
    return null;
  }
}

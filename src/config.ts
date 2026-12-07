import "dotenv/config";
import fs from "fs";
import path from "path";

export interface Config {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  playlistId: string;
  artistIds: string[];
  dateMin: string;
  includeAppearsOn: boolean;
  includeSingles: boolean;
  deduplicate: boolean;
  ignoredWords: string[];
  addTrackWaitTimeMs: number;
  /** Gmail address used to send expiry warnings. */
  smtpUser?: string;
  /** Gmail App Password for the above address. */
  smtpPass?: string;
  /** Address to send expiry warning emails to. */
  alertEmail?: string;
  /** Public base URL of this VPS, e.g. http://57.129.138.23:8888 */
  publicReauthUrl?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function loadArtistIds(): string[] {
  const filePath = path.resolve(process.cwd(), "artists.txt");
  if (fs.existsSync(filePath)) {
    const ids = fs
      .readFileSync(filePath, "utf-8")
      .split(/\r?\n/)
      .map((line) => line.replace(/#.*$/, "").trim())
      .filter(Boolean);
    if (ids.length > 0) return ids;
  }
  return requireEnv("SPOTIFY_ARTIST_IDS")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

function resolveDateMin(): string {
  const checkLastDays = process.env.CHECK_LAST_DAYS;
  if (checkLastDays && Number(checkLastDays) > 0) {
    const d = new Date();
    d.setDate(d.getDate() - Number(checkLastDays));
    return d.toISOString().split("T")[0]!;
  }
  return requireEnv("DATE_MIN");
}

export function loadConfig(): Config {
  return {
    clientId: requireEnv("SPOTIFY_CLIENT_ID"),
    clientSecret: requireEnv("SPOTIFY_CLIENT_SECRET"),
    redirectUri: process.env.SPOTIFY_REDIRECT_URI || "http://127.0.0.1:8888/callback",
    playlistId: requireEnv("SPOTIFY_PLAYLIST_ID"),
    artistIds: loadArtistIds(),
    dateMin: resolveDateMin(),
    includeAppearsOn: process.env.INCLUDE_APPEARS_ON === "true",
    includeSingles: process.env.INCLUDE_SINGLES !== "false",
    deduplicate: process.env.DEDUPLICATE !== "false",
    ignoredWords: (process.env.IGNORED_WORDS ?? "Instrumental")
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean),
    addTrackWaitTimeMs: Number(process.env.ADD_TRACK_WAIT_TIME_MS ?? "500"),
    smtpUser: process.env.SMTP_USER || undefined,
    smtpPass: process.env.SMTP_PASS || undefined,
    alertEmail: process.env.ALERT_EMAIL || undefined,
    publicReauthUrl: process.env.PUBLIC_REAUTH_URL || undefined,
  };
}

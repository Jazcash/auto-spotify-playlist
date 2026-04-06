import "dotenv/config";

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
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function loadConfig(): Config {
  return {
    clientId: requireEnv("SPOTIFY_CLIENT_ID"),
    clientSecret: requireEnv("SPOTIFY_CLIENT_SECRET"),
    redirectUri: process.env.SPOTIFY_REDIRECT_URI || "http://127.0.0.1:8888/callback",
    playlistId: requireEnv("SPOTIFY_PLAYLIST_ID"),
    artistIds: requireEnv("SPOTIFY_ARTIST_IDS")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
    dateMin: requireEnv("DATE_MIN"),
    includeAppearsOn: process.env.INCLUDE_APPEARS_ON === "true",
    includeSingles: process.env.INCLUDE_SINGLES !== "false",
    deduplicate: process.env.DEDUPLICATE !== "false",
  };
}

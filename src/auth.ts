import SpotifyWebApi from "spotify-web-api-node";
import express from "express";
import open from "open";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { Config } from "./config.js";
import { TOKEN_PATH, StoredToken, saveToken, loadToken } from "./token-store.js";
import { sendReauthEmail } from "./notify.js";

const REFRESH_TOKEN_LIFETIME_MS = 6 * 30 * 24 * 60 * 60 * 1000; // ~6 months
const WARN_BEFORE_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const EMAIL_BEFORE_EXPIRY_MS = 24 * 60 * 60 * 1000; // 1 day

const PID_FILE = path.resolve(process.cwd(), ".reauth-server.pid");
const NOTIFIED_FILE = path.resolve(process.cwd(), ".reauth-notified");
/** Re-send the email at most once every 12 hours. */
const EMAIL_THROTTLE_MS = 12 * 60 * 60 * 1000;

const SCOPES = [
  "playlist-read-private",
  "playlist-modify-public",
  "playlist-modify-private",
];

function authorizeInteractively(
  spotifyApi: SpotifyWebApi,
  redirectUri: string
): Promise<void> {
  const app = express();
  const parsedUri = new URL(redirectUri);
  const port = Number(parsedUri.port) || 8888;
  const hostname = parsedUri.hostname;

  return new Promise((resolve, reject) => {
    const server = app.listen(port, hostname, () => {
      const authorizeURL = spotifyApi.createAuthorizeURL(SCOPES, "state");
      console.log(`Callback server listening on http://127.0.0.1:${port}`);
      console.log(`Opening browser for Spotify authorization...`);
      open(authorizeURL);
    });

    app.get("/callback", async (req, res) => {
      const code = req.query.code as string | undefined;
      if (!code) {
        res.send("Authorization failed — no code received.");
        server.close();
        return reject(new Error("No authorization code received"));
      }

      try {
        const data = await spotifyApi.authorizationCodeGrant(code);
        spotifyApi.setAccessToken(data.body.access_token);
        spotifyApi.setRefreshToken(data.body.refresh_token);

        saveToken({
          accessToken: data.body.access_token,
          refreshToken: data.body.refresh_token,
          expiresAt: Date.now() + data.body.expires_in * 1000,
          authorizedAt: Date.now(),
        });

        res.send("Authorization successful! You can close this window.");
        server.close();
        resolve();
      } catch (err) {
        res.send("Authorization failed.");
        server.close();
        reject(err);
      }
    });
  });
}

function ensureReauthServerRunning(): void {
  // Don't start a second instance if one is already running
  if (fs.existsSync(PID_FILE)) {
    const pid = parseInt(fs.readFileSync(PID_FILE, "utf-8").trim(), 10);
    try {
      process.kill(pid, 0); // throws if process is gone
      return; // already running
    } catch {
      fs.unlinkSync(PID_FILE); // stale PID file
    }
  }

  const tsxBin = path.resolve(process.cwd(), "node_modules/.bin/tsx");
  const serverScript = path.resolve(process.cwd(), "src/reauth-server.ts");

  const child = spawn(tsxBin, [serverScript], {
    detached: true,
    stdio: "ignore",
    cwd: process.cwd(),
  });
  child.unref();
}

async function handleRefreshTokenExpiry(
  config: Config,
  stored: StoredToken
): Promise<void> {
  if (!stored.authorizedAt) return;

  const expiresAt = stored.authorizedAt + REFRESH_TOKEN_LIFETIME_MS;
  const msRemaining = expiresAt - Date.now();
  const daysRemaining = Math.ceil(msRemaining / (24 * 60 * 60 * 1000));

  if (msRemaining < WARN_BEFORE_EXPIRY_MS) {
    console.warn(
      `WARNING: Spotify refresh token expires in ~${daysRemaining} day(s) ` +
        `(${new Date(expiresAt).toISOString().slice(0, 10)}).`
    );
  }

  if (
    msRemaining < EMAIL_BEFORE_EXPIRY_MS &&
    config.smtpUser &&
    config.smtpPass &&
    config.alertEmail &&
    config.publicReauthUrl
  ) {
    // Throttle: don't send more than once per EMAIL_THROTTLE_MS
    if (fs.existsSync(NOTIFIED_FILE)) {
      const sentAt = fs.statSync(NOTIFIED_FILE).mtimeMs;
      if (Date.now() - sentAt < EMAIL_THROTTLE_MS) return;
    }

    ensureReauthServerRunning();

    const reauthUrl = `${config.publicReauthUrl.replace(/\/$/, "")}/reauth`;
    await sendReauthEmail(config, reauthUrl, new Date(expiresAt));
    fs.writeFileSync(NOTIFIED_FILE, new Date().toISOString());
  }
}

export async function getAuthenticatedClient(
  config: Config
): Promise<SpotifyWebApi> {
  const spotifyApi = new SpotifyWebApi({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
  });

  const stored = loadToken();

  if (stored?.refreshToken) {
    spotifyApi.setRefreshToken(stored.refreshToken);

    if (stored.expiresAt > Date.now() + 60_000) {
      // Access token still valid for at least 1 minute
      spotifyApi.setAccessToken(stored.accessToken);
      await handleRefreshTokenExpiry(config, stored);
    } else {
      // Refresh the access token
      console.log("Refreshing access token...");
      try {
        const data = await spotifyApi.refreshAccessToken();
        spotifyApi.setAccessToken(data.body.access_token);

        // Spotify may rotate the refresh token — save it if a new one is returned.
        const newRefreshToken = data.body.refresh_token ?? stored.refreshToken;
        spotifyApi.setRefreshToken(newRefreshToken);

        saveToken({
          accessToken: data.body.access_token,
          refreshToken: newRefreshToken,
          expiresAt: Date.now() + data.body.expires_in * 1000,
          authorizedAt: stored.authorizedAt ?? Date.now(),
        });

        await handleRefreshTokenExpiry(config, stored);
      } catch (err: any) {
        if (err?.body?.error === "invalid_grant") {
          console.warn(
            "Refresh token revoked or expired. Re-authenticating interactively..."
          );
          fs.unlinkSync(TOKEN_PATH);
          await authorizeInteractively(spotifyApi, config.redirectUri);
        } else {
          throw err;
        }
      }
    }
  } else {
    // First-time auth: open browser
    await authorizeInteractively(spotifyApi, config.redirectUri);
  }

  return spotifyApi;
}

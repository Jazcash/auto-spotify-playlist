/**
 * Standalone background server that handles Spotify OAuth re-authorization.
 * Spawned automatically by auth.ts when the refresh token is about to expire.
 * Exits after successful re-auth or after 48 hours (timeout).
 *
 * Usage: tsx src/reauth-server.ts
 */
import "dotenv/config";
import express from "express";
import SpotifyWebApi from "spotify-web-api-node";
import fs from "fs";
import path from "path";
import { saveToken, TOKEN_PATH } from "./token-store.js";
import { loadConfig } from "./config.js";

const PID_FILE = path.resolve(process.cwd(), ".reauth-server.pid");
const TIMEOUT_MS = 48 * 60 * 60 * 1000; // 48 hours

const SCOPES = [
  "playlist-read-private",
  "playlist-modify-public",
  "playlist-modify-private",
];

function cleanup() {
  if (fs.existsSync(PID_FILE)) fs.unlinkSync(PID_FILE);
}

process.on("exit", cleanup);
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

async function main() {
  const config = loadConfig();

  if (!config.publicReauthUrl) {
    console.error("PUBLIC_REAUTH_URL is not configured — reauth server cannot start.");
    process.exit(1);
  }

  const publicUrl = config.publicReauthUrl.replace(/\/$/, "");
  const callbackUrl = `${publicUrl}/callback`;
  const parsedUrl = new URL(publicUrl);
  const port = Number(parsedUrl.port) || 8888;

  const spotifyApi = new SpotifyWebApi({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: callbackUrl,
  });

  const app = express();

  app.get("/reauth", (_req, res) => {
    const authorizeUrl = spotifyApi.createAuthorizeURL(SCOPES, "reauth");
    res.redirect(authorizeUrl);
  });

  app.get("/callback", async (req, res) => {
    const code = req.query.code as string | undefined;
    const error = req.query.error as string | undefined;

    if (error || !code) {
      res.send(`<h2>Authorization failed: ${error ?? "no code received"}</h2>`);
      setTimeout(() => process.exit(1), 500);
      return;
    }

    try {
      const data = await spotifyApi.authorizationCodeGrant(code);

      saveToken({
        accessToken: data.body.access_token,
        refreshToken: data.body.refresh_token,
        expiresAt: Date.now() + data.body.expires_in * 1000,
        authorizedAt: Date.now(),
      });

      res.send(`
<!DOCTYPE html>
<html>
<body style="font-family:sans-serif;max-width:480px;margin:80px auto;text-align:center;">
  <div style="font-size:48px">✅</div>
  <h2>Re-authorization successful!</h2>
  <p>Your Spotify token has been refreshed. The auto-playlist script will continue working for another 6 months.</p>
  <p style="color:#888;font-size:13px">You can close this window.</p>
</body>
</html>`);

      console.log("Re-authorization complete. Token saved.");
      setTimeout(() => process.exit(0), 500);
    } catch (err) {
      console.error("Re-authorization failed:", err);
      res.send("<h2>Authorization failed — check server logs.</h2>");
      setTimeout(() => process.exit(1), 500);
    }
  });

  // Write PID file only once server is listening
  const server = app.listen(port, "127.0.0.1", () => {
    fs.writeFileSync(PID_FILE, String(process.pid));
    console.log(`Reauth server listening on port ${port} (PID ${process.pid})`);
    console.log(`  Re-auth link: ${publicUrl}/reauth`);
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.log(`Port ${port} already in use — another reauth server may be running.`);
    } else {
      console.error("Server error:", err);
    }
    process.exit(1);
  });

  // Auto-exit after 48 hours
  setTimeout(() => {
    console.log("Reauth server timed out after 48 hours — exiting.");
    process.exit(0);
  }, TIMEOUT_MS).unref();
}

main().catch((err) => {
  console.error("Reauth server fatal error:", err);
  process.exit(1);
});

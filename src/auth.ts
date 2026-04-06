import SpotifyWebApi from "spotify-web-api-node";
import express from "express";
import open from "open";
import fs from "fs";
import path from "path";
import { Config } from "./config.js";

const TOKEN_PATH = path.resolve(process.cwd(), ".spotify-token.json");

const SCOPES = [
  "playlist-read-private",
  "playlist-modify-public",
  "playlist-modify-private",
];

interface StoredToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

function saveToken(token: StoredToken): void {
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(token, null, 2));
}

function loadToken(): StoredToken | null {
  if (!fs.existsSync(TOKEN_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(TOKEN_PATH, "utf-8"));
  } catch {
    return null;
  }
}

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
      // Token still valid for at least 1 minute
      spotifyApi.setAccessToken(stored.accessToken);
    } else {
      // Refresh the token
      console.log("Refreshing access token...");
      const data = await spotifyApi.refreshAccessToken();
      spotifyApi.setAccessToken(data.body.access_token);

      saveToken({
        accessToken: data.body.access_token,
        refreshToken: stored.refreshToken,
        expiresAt: Date.now() + data.body.expires_in * 1000,
      });
    }
  } else {
    // First-time auth: open browser
    await authorizeInteractively(spotifyApi, config.redirectUri);
  }

  return spotifyApi;
}

# Auto Spotify Playlist

Automatically updates a Spotify playlist with new releases from your configured artists.

## Setup

1. **Create a Spotify App** at https://developer.spotify.com/dashboard
   - Set the redirect URI to `http://127.0.0.1:8888/callback`
   - Note down your Client ID and Client Secret

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment** — copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```

   | Variable | Description |
   |---|---|
   | `SPOTIFY_CLIENT_ID` | Your Spotify app's client ID |
   | `SPOTIFY_CLIENT_SECRET` | Your Spotify app's client secret |
   | `SPOTIFY_REDIRECT_URI` | OAuth callback URL (default: `http://127.0.0.1:8888/callback`) |
   | `SPOTIFY_PLAYLIST_ID` | ID of the playlist to update |
   | `SPOTIFY_ARTIST_IDS` | Comma-separated list of Spotify artist IDs |
   | `DATE_MIN` | Only add tracks released on or after this date (`YYYY-MM-DD`) |
   | `INCLUDE_APPEARS_ON` | Include albums the artist appears on (default: `false`) |
   | `INCLUDE_SINGLES` | Include singles (default: `true`) |
   | `DEDUPLICATE` | Skip tracks with duplicate names (default: `true`) |

4. **Find Spotify IDs**
   - **Playlist ID**: Open playlist in Spotify → Share → Copy link → the ID is after `/playlist/`
   - **Artist IDs**: Open artist page → Share → Copy link → the ID is after `/artist/`

## Usage

```bash
npm start
```

On first run, a browser window will open for Spotify authorization. After granting access, the token is saved to `.spotify-token.json` and reused on subsequent runs (auto-refreshes when expired).

The tool will:
1. Fetch all albums/singles from each configured artist
2. Filter to releases after `DATE_MIN`
3. Skip tracks already in the playlist
4. Add new tracks sorted by release date

## Automation

To run on a schedule, use cron (Linux/macOS) or Task Scheduler (Windows):

```bash
# Example cron: run daily at 8am
0 8 * * * cd /path/to/auto-spotify-playlist && npm start
```

------------

Vibe-coded using Claude Opus 4.6

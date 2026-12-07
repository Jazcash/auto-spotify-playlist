import SpotifyWebApi from "spotify-web-api-node";
import { Config } from "./config.js";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries a Spotify API call on 429 rate-limit responses, honouring retry-after. */
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 5): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      if (err?.statusCode === 429 && attempt < maxRetries) {
        const retryAfter = parseInt(err?.headers?.["retry-after"] ?? "1", 10);
        const waitMs = (retryAfter + 1) * 1000;
        console.warn(`  Rate limited — waiting ${retryAfter + 1}s...`);
        await delay(waitMs);
      } else {
        throw err;
      }
    }
  }
  throw new Error("Max retries exceeded");
}

interface TrackInfo {
  uri: string;
  name: string;
  artistNames: string[];
  albumName: string;
  releaseDate: string;
}

export async function updatePlaylist(
  spotifyApi: SpotifyWebApi,
  config: Config
): Promise<void> {
  const dateMin = new Date(config.dateMin);
  console.log(
    `Looking for tracks released after ${dateMin.toISOString().split("T")[0]}...`
  );

  // 1. Gather new tracks from all configured artists
  const newTracks: TrackInfo[] = [];

  for (const artistId of config.artistIds) {
    const artistData = await withRetry(() => spotifyApi.getArtist(artistId));
    const artistName = artistData.body.name;
    console.log(`\nChecking artist: ${artistName}`);

    const albumTypes: string[] = ["album"];
    if (config.includeSingles) albumTypes.push("single");
    if (config.includeAppearsOn) albumTypes.push("appears_on");

    const albums = await getAllArtistAlbums(spotifyApi, artistId, albumTypes);

    for (const album of albums) {
      if (!isAfterDate(album.release_date, dateMin)) continue;

      console.log(
        `  Album: ${album.name} (${album.release_date})`
      );

      const tracks = await getAllAlbumTracks(spotifyApi, album.id);
      for (const track of tracks) {
        // Only include tracks where the configured artist is credited
        const isArtistOnTrack = track.artists.some(
          (a) => a.id === artistId
        );
        if (!isArtistOnTrack) continue;

        newTracks.push({
          uri: track.uri,
          name: track.name,
          artistNames: track.artists.map((a) => a.name),
          albumName: album.name,
          releaseDate: album.release_date,
        });
      }
    }
  }

  if (newTracks.length === 0) {
    console.log("\nNo new tracks found.");
    return;
  }

  // 2. Deduplicate by URI
  let uniqueTracks = deduplicateByUri(newTracks);

  // 3. Get existing playlist tracks to avoid re-adding
  const existingUris = await getAllPlaylistTrackUris(
    spotifyApi,
    config.playlistId
  );

  let tracksToAdd = uniqueTracks.filter(
    (t) => !existingUris.has(t.uri)
  );

  // 4. Optional name-based dedup (different versions of same song)
  if (config.deduplicate) {
    tracksToAdd = deduplicateByName(tracksToAdd);
  }

  // 5. Filter out tracks containing ignored words
  if (config.ignoredWords.length > 0) {
    const lowerWords = config.ignoredWords.map((w) => w.toLowerCase());
    tracksToAdd = tracksToAdd.filter((t) => {
      const lowerName = t.name.toLowerCase();
      return !lowerWords.some((w) => lowerName.includes(w));
    });
  }

  if (tracksToAdd.length === 0) {
    console.log("\nAll tracks are already in the playlist.");
    return;
  }

  // 6. Sort by release date, then name
  tracksToAdd.sort((a, b) => {
    const dateCmp = a.releaseDate.localeCompare(b.releaseDate);
    if (dateCmp !== 0) return dateCmp;
    return a.name.localeCompare(b.name);
  });

  console.log(`\nAdding ${tracksToAdd.length} track(s) to playlist:`);
  for (const t of tracksToAdd) {
    console.log(
      `  + ${t.name} — ${t.artistNames.join(", ")} (${t.releaseDate})`
    );
  }

  // 7. Add tracks one at a time with delay for correct "date added" order
  for (let i = 0; i < tracksToAdd.length; i++) {
    await withRetry(() =>
      spotifyApi.addTracksToPlaylist(config.playlistId, [tracksToAdd[i]!.uri])
    );
    if (config.addTrackWaitTimeMs > 0 && i < tracksToAdd.length - 1) {
      await delay(config.addTrackWaitTimeMs);
    }
  }

  console.log("\nPlaylist updated successfully!");
}

async function getAllArtistAlbums(
  spotifyApi: SpotifyWebApi,
  artistId: string,
  includeGroups: string[]
): Promise<SpotifyApi.AlbumObjectSimplified[]> {
  const albums: SpotifyApi.AlbumObjectSimplified[] = [];
  let offset = 0;
  const limit = 50;

  while (true) {
    const data = await withRetry(() =>
      spotifyApi.getArtistAlbums(artistId, {
        include_groups: includeGroups.join(","),
        limit,
        offset,
      })
    );

    albums.push(...data.body.items);

    if (data.body.next) {
      offset += limit;
    } else {
      break;
    }
  }

  return albums;
}

async function getAllAlbumTracks(
  spotifyApi: SpotifyWebApi,
  albumId: string
): Promise<SpotifyApi.TrackObjectSimplified[]> {
  const tracks: SpotifyApi.TrackObjectSimplified[] = [];
  let offset = 0;
  const limit = 50;

  while (true) {
    const data = await withRetry(() =>
      spotifyApi.getAlbumTracks(albumId, { limit, offset })
    );

    tracks.push(...data.body.items);

    if (data.body.next) {
      offset += limit;
    } else {
      break;
    }
  }

  return tracks;
}

async function getAllPlaylistTrackUris(
  spotifyApi: SpotifyWebApi,
  playlistId: string
): Promise<Set<string>> {
  const uris = new Set<string>();
  let offset = 0;
  const limit = 100;

  while (true) {
    const data = await withRetry(() =>
      spotifyApi.getPlaylistTracks(playlistId, {
        fields: "items(track(uri)),next",
        limit,
        offset,
      })
    );

    for (const item of data.body.items) {
      if (item.track) {
        uris.add(item.track.uri);
      }
    }

    if (data.body.next) {
      offset += limit;
    } else {
      break;
    }
  }

  return uris;
}

function isAfterDate(releaseDate: string, minDate: Date): boolean {
  // Spotify dates can be "2025", "2025-03", or "2025-03-15"
  let dateStr = releaseDate;
  if (dateStr.length === 4) dateStr += "-12-31"; // year only → end of year
  else if (dateStr.length === 7) dateStr += "-28"; // month only → end of month

  return new Date(dateStr) >= minDate;
}

function deduplicateByUri(tracks: TrackInfo[]): TrackInfo[] {
  const seen = new Set<string>();
  return tracks.filter((t) => {
    if (seen.has(t.uri)) return false;
    seen.add(t.uri);
    return true;
  });
}

function deduplicateByName(tracks: TrackInfo[]): TrackInfo[] {
  const seen = new Set<string>();
  return tracks.filter((t) => {
    const key = t.name.toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface PlaylistTrackEntry {
  uri: string;
  releaseDate: string;
  name: string;
}
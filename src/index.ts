import { loadConfig } from "./config.js";
import { getAuthenticatedClient } from "./auth.js";
import { updatePlaylist } from "./updater.js";

async function main(): Promise<void> {
  const config = loadConfig();

  console.log(`Configured for ${config.artistIds.length} artist(s)`);
  console.log(`Target playlist: ${config.playlistId}`);
  console.log(`Date filter: >= ${config.dateMin}\n`);

  const spotifyApi = await getAuthenticatedClient(config);
  await updatePlaylist(spotifyApi, config);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

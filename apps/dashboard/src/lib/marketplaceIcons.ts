/** Brand icons for marketplace apps, served from /app-icons/<slug>.svg (generated from simple-icons). */
const WITH_ICON = new Set([
  "affine", "appwrite", "authelia", "bookstack", "borgmatic", "budibase", "excalidraw", "ghost", "grafana", "hoppscotch", "immich", "jellyfin", "joplin-server", "keycloak", "langflow", "matrix-synapse", "mattermost", "meilisearch", "metabase", "minio", "n8n", "nextcloud", "ollama", "phpmyadmin", "pocketbase", "postgresql", "redis", "redis-commander", "searxng", "syncthing", "umami", "uptime-kuma", "vaultwarden", "wordpress", "zulip", "actual-budget", "change-detection", "firefly-iii", "postiz", "rocket-chat", "gitea", "freshrss", "mealie", "vikunja", "netdata", "prometheus", "jenkins"]);

export function appSlugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Returns the local icon URL, or null when the app has no brand icon (the caller shows a letter tile). */
export function localAppIcon(name: string): string | null {
  const key = appSlugOf(name);
  return WITH_ICON.has(key) ? `/app-icons/${key}.svg` : null;
}

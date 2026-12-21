import { route } from '@forge/api';
import { websiteOrigin } from './navigation.mjs';

export async function installationSites(client, context = {}, includeConfluence = false) {
  const trustedSite = websiteOrigin(context.siteUrl);
  if (trustedSite && !includeConfluence) return { jira: trustedSite, confluence: trustedSite };
  try {
    const response = await client.requestJira(route`/rest/api/3/serverInfo`);
    if (response.ok) {
      const info = await response.json();
      const canonical = websiteOrigin(info.baseUrl);
      const jira = trustedSite || websiteOrigin(info.displayUrl) || canonical;
      return { jira, canonical, confluence: websiteOrigin(info.displayUrlConfluence, true) || canonical || jira };
    }
  } catch { /* A site metadata outage must not break an otherwise authorized board read. */ }
  return { jira: trustedSite, confluence: trustedSite };
}

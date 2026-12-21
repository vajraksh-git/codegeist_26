export const jiraIssuePattern = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/i;
export const jiraPath = key => '/browse/' + encodeURIComponent(key);
export const confluencePagePath = id => '/wiki/pages/viewpage.action?pageId=' + encodeURIComponent(id);

// Only use this for trusted Forge installation context or Jira server-info metadata.
export function websiteOrigin(value, confluence = false) {
  try {
    const url = new URL(value);
    const validPath = url.pathname === '/' || (confluence && /^\/wiki\/?$/.test(url.pathname));
    if (url.protocol !== 'https:' || url.username || url.password || !validPath || url.search || url.hash ||
        url.hostname === 'api.atlassian.com' || url.hostname.endsWith('.atlassian-dev.net')) return null;
    return url.origin;
  } catch { return null; }
}

export function websiteLink(origin, path) {
  return origin && path ? origin + path : null;
}

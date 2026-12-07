export const GITHUB_REPO_URL = 'https://github.com/jcrabapple/solarium';

export const APP_COMMIT =
  typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__.trim() ? __APP_COMMIT__.trim() : 'dev';

export function getCommitUrl(commit = APP_COMMIT): string | null {
  if (!commit || commit === 'dev') return null;
  return `${GITHUB_REPO_URL}/commit/${encodeURIComponent(commit)}`;
}

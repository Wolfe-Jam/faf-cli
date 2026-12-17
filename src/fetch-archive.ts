/**
 * `faf-cli/fetch-archive` — `faf git`'s fetch with no git: one download of
 * GitHub's archive, unpacked for authorFafFromRepo. This entry imports no
 * child_process (no git, no shell), so it bundles for a Cloudflare Worker.
 * `faf-cli/fetch` exports the same function beside the git clone.
 */
export { fetchRepoArchive, FetchArchiveError, ARCHIVE_LIMITS } from './interop/fetch-archive.js';
export type { FetchedArchive, FetchArchiveOptions, ArchiveLimits, FillStop } from './interop/fetch-archive.js';

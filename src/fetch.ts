/**
 * `faf-cli/fetch` — the fetch step of `faf git`, for tools that author a .faf
 * from a URL (the MCP servers, fafHub, context.faf.one). Two ways in:
 *  - fetchRepo: a shallow git clone (any git host; needs git, no shell);
 *  - fetchRepoArchive: one download of GitHub's archive, no git at all, so it
 *    runs on a Cloudflare Worker; it also returns the commit it read.
 * The main `faf-cli` import does neither. Author the fetched folder with
 * authorFafFromRepo from `faf-cli`.
 */
export { fetchRepo, FetchRepoError, githubDescription } from './interop/fetch-repo.js';
export type { FetchedRepo, FetchRepoOptions, GithubDescriptionOptions } from './interop/fetch-repo.js';
export { fetchRepoArchive, FetchArchiveError, ARCHIVE_LIMITS } from './interop/fetch-archive.js';
export type { FetchedArchive, FetchArchiveOptions, ArchiveLimits, FillStop } from './interop/fetch-archive.js';

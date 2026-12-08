/**
 * The folder a fetched repo is unpacked into: the repo's own name, as a
 * clone by hand would make it. Detection reads the folder's name (a Cargo
 * workspace's app crate is the member named like the repo), so a fixed name
 * such as `repo` hides it. Anything that isn't a plain name gives `repo`.
 */
export function repoFolderName(url: string): string {
  const last = url.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/i, '').split(/[/:]/).pop() ?? '';
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(last) ? last : 'repo';
}

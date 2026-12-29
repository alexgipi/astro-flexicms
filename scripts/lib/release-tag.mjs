/**
 * Release-tag helpers for publish-beta.mjs.
 *
 * Templates are downloaded from the release tag `v<version>`, so the tag must
 * exist on the remote and point to the exact commit being published.
 */
export function getRemoteTagCommit(run, releaseTag, cwd = process.cwd()) {
  const remote = run('git', ['ls-remote', '--tags', 'origin'], {
    cwd,
    stdio: 'pipe',
    allowFailure: true,
  });
  const entries = String(remote.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/));
  const directRef = `refs/tags/${releaseTag}`;
  const peeled = entries.find(([, ref]) => ref === `${directRef}^{}`);
  const direct = entries.find(([, ref]) => ref === directRef);
  return (peeled ?? direct)?.[0];
}

export function ensureReleaseTag({ dryRun, log = console.log, releaseTag, repoRoot, run, version }) {
  const normalizedTag = releaseTag ?? `v${version}`;
  const head = run('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, stdio: 'pipe' }).stdout.trim();
  const remoteCommit = getRemoteTagCommit(run, normalizedTag, repoRoot);

  if (remoteCommit === head) {
    log(`release tag ${normalizedTag} already at ${remoteCommit}`);
    return;
  }
  if (remoteCommit) {
    throw new Error(
      `Remote tag ${normalizedTag} already points to ${remoteCommit}, not HEAD ${head}. Bump the version or delete/move the tag before releasing.`,
    );
  }
  if (dryRun) {
    log(`warning: remote tag ${normalizedTag} not found (dry-run: not creating it)`);
    return;
  }

  log(`creating and pushing release tag ${normalizedTag} at ${head}`);
  run('git', ['tag', '-f', normalizedTag, head], { cwd: repoRoot, stdio: 'inherit' });
  run('git', ['push', 'origin', `refs/tags/${normalizedTag}`], { cwd: repoRoot, stdio: 'inherit' });

  const pushedCommit = getRemoteTagCommit(run, normalizedTag, repoRoot);
  if (pushedCommit !== head) {
    throw new Error(
      `Release tag ${normalizedTag} was pushed but remote reports ${pushedCommit ?? 'nothing'} instead of ${head}`,
    );
  }
  log(`release tag ${normalizedTag} pushed at ${head}`);
  return head;
}

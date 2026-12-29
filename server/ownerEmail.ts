/**
 * Deployment-owner identity comes from the environment only.
 *
 * The owner email used to be hard-coded as a fallback in several
 * server files, which published a real personal address in a public
 * repo and meant the "owner" checks kept trusting it even on a
 * deployment that never configured it. Now: no DEPLOYMENT_OWNER_EMAIL
 * env var, no owner — owner-only flows (claim-owner first password,
 * first-admin bootstrap, migration export) stay closed and the
 * owner-protection comparisons simply match nobody.
 *
 * Read on every call (not cached at module load) so tests and a
 * redeploy with a corrected value behave predictably.
 */
export function getDeploymentOwnerEmail(): string {
  return (process.env.DEPLOYMENT_OWNER_EMAIL || '').trim().toLowerCase();
}

export function isDeploymentOwnerEmail(email: string | null | undefined): boolean {
  const owner = getDeploymentOwnerEmail();
  if (!owner) return false;
  return String(email || '').trim().toLowerCase() === owner;
}

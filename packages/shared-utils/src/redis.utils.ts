/**
 * Returns a credential-free description of the configured Redis target so
 * boot logs can prove that the API and the worker share the same instance.
 * Never includes the password, username or query string.
 */
export function describeRedisTarget(
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (env.REDIS_URL) {
    try {
      const url = new URL(env.REDIS_URL);
      const db = url.pathname.replace(/^\//, "") || "0";
      return `${url.protocol}//${url.hostname}:${url.port || "6379"}/${db}`;
    } catch {
      return "REDIS_URL=<invalid url>";
    }
  }

  const host = env.REDIS_HOST || "localhost";
  const port = env.REDIS_PORT || "6379";
  const db = env.REDIS_DB || "0";
  return `redis://${host}:${port}/${db}`;
}

export interface RedisTlsOptions {
  tls?: {
    servername: string;
    rejectUnauthorized: boolean;
  };
}

/**
 * Extra ioredis options needed to reach a TLS Redis endpoint.
 *
 * Managed providers (e.g. Northflank's public addon ingress) terminate TLS on
 * a proxy whose certificate does not match the advertised host. ioredis does
 * not send that host as the TLS SNI server name for `rediss://` URLs, and the
 * proxy resets the socket with ECONNRESET when SNI is missing. Sending the
 * explicit servername keeps the connection alive.
 */
export function getRedisTlsOptions(redisUrl?: string): RedisTlsOptions {
  if (!redisUrl || !redisUrl.startsWith("rediss://")) {
    return {};
  }

  try {
    return {
      tls: {
        servername: new URL(redisUrl).hostname,
        rejectUnauthorized: false,
      },
    };
  } catch {
    return {};
  }
}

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

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const UNSAFE_QUERY_PARAMETERS = new Set([
  'host',
  'hostaddr',
  'service',
  'servicefile',
  'passfile',
  'sslcert',
  'sslkey',
  'sslrootcert',
]);

export function validateConnectionString(connectionString: string): string {
  const normalized = connectionString.trim();
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('T-10 E2E requires a valid PostgreSQL DATABASE_URL.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('T-10 E2E requires a PostgreSQL DATABASE_URL.');
  }
  for (const key of parsed.searchParams.keys()) {
    if (UNSAFE_QUERY_PARAMETERS.has(key.toLowerCase())) {
      throw new Error('T-10 E2E refuses unsafe PostgreSQL connection options.');
    }
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error('T-10 E2E refuses non-loopback database hosts.');
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsed.pathname.slice(1));
  } catch {
    throw new Error('T-10 E2E requires a valid database name in DATABASE_URL.');
  }
  if (!/(?:e2e|test)/i.test(databaseName)) {
    throw new Error('T-10 E2E requires an explicitly named loopback test/e2e database.');
  }
  return normalized;
}

export function resolveE2EDatabaseUrl(connectionString: string | undefined): string | null {
  const normalized = connectionString?.trim();
  if (!normalized) return null;
  return validateConnectionString(normalized);
}

export function clearPostgresEnvironment(env: NodeJS.ProcessEnv): void {
  for (const key of Object.keys(env)) {
    const upperKey = key.toUpperCase();
    if (upperKey.startsWith('PG') || upperKey === 'NODE_PG_FORCE_NATIVE') {
      delete env[key];
    }
  }
}

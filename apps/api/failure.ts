const certificate =
  'A server certificate could not be verified. For the database, set LIFEBASE_DATABASE_CA to its CA file.'
const signIn = 'PostgreSQL refused the connection. Check the account, password and TLS requirement.'
const hints: Record<string, string> = {
  INVALID_AUTH_SETTINGS: 'Check the sign-in configuration, identity providers and mounted secrets.',
  AUTH_DEPLOYMENT_CHANGED:
    'Use the same authentication configuration and secret mounts as the migration job.',
  OWNER_LOGIN_REQUIRED:
    'Keep a working owner login. Check HTTPS, linked providers and owner provisioning settings.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: certificate,
  UNABLE_TO_GET_ISSUER_CERT: certificate,
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: certificate,
  SELF_SIGNED_CERT_IN_CHAIN: certificate,
  DEPTH_ZERO_SELF_SIGNED_CERT: certificate,
  CERT_HAS_EXPIRED: 'A server certificate has expired.',
  ERR_TLS_CERT_ALTNAME_INVALID:
    'A server certificate does not cover the hostname. Connect with a name it covers.',
  ENOENT: 'A required file is missing. Check mounted files, such as LIFEBASE_DATABASE_CA.',
  EACCES: 'A required file or directory is not accessible to the application.',
  ENOTFOUND: 'A hostname could not be resolved. Check the database host.',
  ECONNREFUSED: 'A server refused the connection. Check the database host, port and firewall.',
  ETIMEDOUT: 'A connection timed out. Check the database host, port and firewall.',
  CONNECT_TIMEOUT: 'A connection timed out. Check the database host, port and firewall.',
  '28P01': signIn,
  '28000': signIn,
  '3D000': 'The database in DATABASE_URL does not exist.',
  '42501':
    'The database account lacks a privilege. Check the lifebase_runtime grant and that the vector and pg_trgm extensions exist.',
  '53300': 'PostgreSQL has no free connections.',
  '58P01': 'PostgreSQL is missing a file. Check that pgvector is installed on the server.',
  '0A000': 'PostgreSQL does not support a required feature. Check its version and pgvector.',
  DEPLOYMENT_SETTINGS_CHANGED:
    'The public address or a permanent secret differs from the first start. Restore the original values.',
  DATABASE_TOO_NEW: 'The database was upgraded by a newer Lifebase version. Run that version or later.',
}

// Exception messages can hold credentials and input values. Report only codes
// listed above, with fixed text. Drizzle wraps the driver's error in a cause.
export function explain(error: unknown) {
  for (let depth = 0; depth < 5 && error instanceof Error; depth++, error = error.cause) {
    const code = 'code' in error ? error.code : undefined
    if (typeof code === 'string' && Object.hasOwn(hints, code)) return { code, hint: hints[code] }
  }
  return {}
}

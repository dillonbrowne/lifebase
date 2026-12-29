export const scopes = [
  'records:read',
  'records:write',
  'records:create',
  'records:update',
  'records:archive',
  'mcp:code',
  'views:write',
  'schema:read',
  'schema:write',
  'records:delete',
  'objects:read',
  'objects:write',
  'search:read',
  'offline_access',
] as const
export type Scope = (typeof scopes)[number]

const aliases: Partial<Record<Scope, Scope>> = {
  'records:create': 'records:write',
  'records:update': 'records:write',
  'records:delete': 'records:archive',
  'objects:read': 'schema:read',
  'objects:write': 'schema:write',
}
// Advertise the same scope the server accepted, including existing grants
// that use a broader scope rather than an individual permission.
export function scopeFor(scope: Scope, granted?: readonly string[]) {
  const alias = aliases[scope]
  return alias && granted?.includes(alias) && !granted.includes(scope) ? alias : scope
}

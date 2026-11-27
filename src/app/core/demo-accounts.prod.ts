import type { PermissionLevel } from './auth.service';

/** Production stand-in for demo-accounts.ts (angular.json fileReplacements): no accounts, no token generator. */
export const DEMO_ENABLED = false;
export const DEMO_PASSWORD = '';
export const DEMO_ACCOUNTS: Record<string, { perms: Record<string, PermissionLevel> }> = {};
export function makeDemoToken(_key: string, _account: unknown): string {
  throw new Error('Demo sign-in is not available in production.');
}

/**
 * Cloud OS v4 Terminology Constants
 *
 * Single source of truth for user-facing names and plan limits.
 * Updated June 7, 2026 for v4 architecture (per-app streaming, 2 plans).
 *
 * Reference: .kiro/CURRENT_CONTEXT.md
 */

export const TERMS = {
  // The user's environment
  COSMO_SINGULAR: 'Workspace',
  COSMO_PLURAL: 'Workspaces',
  COSMO_SECTION_LABEL: 'Softwares',
  COSMO_NEW_BUTTON: 'New Workspace',
  COSMO_SETTINGS_LABEL: 'Workspace Settings',

  // The user identity layer
  ACCOUNT_SINGULAR: 'Account',
  ACCOUNT_SETTINGS_LABEL: 'Account Settings',
  ACCOUNT_MEMBERS_LABEL: 'Members',

  // Plans (v4 — 2 plans only)
  FREE_PLAN_LABEL: 'Free',
  ENTERPRISE_PREFIX: 'Enterprise',

  // Enterprise tier (single tier, $5/mo)
  TIER_ENTERPRISE: {
    name: 'Enterprise',
    monthlyUsd: 7,
    includedMinutes: 600,
    maxConcurrentApps: 5,
    storageGb: 25,
    unlimitedMembers: true,
    gpuAccess: true,
    adFree: true,
    overageCompute: 0.01,  // $/min
    overageStorage: 0.03,  // $/GB/mo
    overageGpu: 0.04,      // $/min
  },

  // Free tier
  FREE_TIER: {
    name: 'Free',
    dailyMinutes: 120,
    maxConcurrentApps: 1,
    storageGb: 5,
    maxMembers: 3,
    gpuAccess: false,
    adSupported: true,
  },
} as const;

type FreeTier = typeof TERMS.FREE_TIER;
type EnterpriseTier = typeof TERMS.TIER_ENTERPRISE;

/**
 * Backward-compatible array for components that iterate over tiers.
 * v4 has only one enterprise tier, but we keep the array shape.
 */
const ENTERPRISE_TIERS = [TERMS.TIER_ENTERPRISE] as const;

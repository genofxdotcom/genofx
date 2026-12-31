/**
 * Settings Menu Configuration — Credit-Only System (No Subscriptions)
 *
 * GenofX has NO traditional subscription plans. Users load credits.
 * All costs deduct from credit balance. Free tier = item limits, not a plan purchase.
 * When adding new services, add usage/limit display in Usage tab.
 * DO NOT ADD SUBSCRIPTION TABS OR PLAN SELECTION UI.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { CreditCardIcon as CreditCard, HardDriveIcon as HardDrive, Plug01Icon as Plug, UserIcon as User, UserMultipleIcon as Users, AiBrain01Icon as Brain } from '@hugeicons/core-free-icons';

export const settingsMenuItems = [
  { id: "general", label: "Profile", icon: User },
  { id: "members", label: "Members", icon: Users },
  { id: "billing", label: "Billing", icon: CreditCard },
  { id: "usage", label: "Usage", icon: HardDrive },
  { id: "integrations", label: "GitHub", icon: Plug },
  { id: "mcp", label: "MCP", icon: Brain },
];

// Keep for backward compatibility
const userMenuItems = settingsMenuItems;
const workspaceMenuItems = settingsMenuItems;
const menuItems = settingsMenuItems;

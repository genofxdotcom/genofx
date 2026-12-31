import { useAuthFetch } from '@/hooks/useAuthFetch';

interface PlanLimits {
  storage_bytes: number;
  max_concurrent_sessions: number;
  cu_capacity: number;
  cu_refill_per_min: number;
  api_rate_limit: number;
  overage_enabled: boolean;
  features: {
    sso: boolean;
    audit_export: boolean;
    priority_support: boolean;
    ads: boolean;
  };
}

export interface WorkspacePlan {
  plan: 'free' | 'enterprise';
  limits: PlanLimits;
}

class PlanService {
  async getPlan(): Promise<WorkspacePlan> {
    try {
      const response = await fetch('/api/workspaces/plan', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) throw new Error('Failed to fetch plan');
      return response.json();
    } catch (error) {
      console.error('Failed to get workspace plan:', error);
      throw error;
    }
  }

  async getQuotas(): Promise<PlanLimits> {
    try {
      const plan = await this.getPlan();
      return plan.limits;
    } catch (error) {
      console.error('Failed to get quotas:', error);
      throw error;
    }
  }
}

export const planService = new PlanService();

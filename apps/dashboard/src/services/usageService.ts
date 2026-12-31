interface UsageMetric {
  used: number;
  limit: number;
  percentage: number;
}

interface UsageMetricWithPeriod extends UsageMetric {
  period: string;
}

export interface WorkspaceUsage {
  storage: UsageMetricWithPeriod;
  ai_credits: UsageMetricWithPeriod;
  compute_units: UsageMetricWithPeriod;
  api_requests: UsageMetricWithPeriod;
}

class UsageService {
  async getUsage(): Promise<WorkspaceUsage> {
    try {
      const response = await fetch('/api/workspaces/usage', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) throw new Error('Failed to fetch usage');
      return response.json();
    } catch (error) {
      console.error('Failed to get workspace usage:', error);
      throw error;
    }
  }

  getUsagePercentage(metric: UsageMetric): number {
    return Math.round((metric.used / metric.limit) * 100);
  }

  isNearLimit(metric: UsageMetric, threshold: number = 80): boolean {
    return this.getUsagePercentage(metric) >= threshold;
  }

  isLimitExceeded(metric: UsageMetric): boolean {
    return metric.used >= metric.limit;
  }
}

export const usageService = new UsageService();

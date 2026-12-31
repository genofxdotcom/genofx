import { Amplify } from 'aws-amplify';
import { getConfig } from './configLoader';

// Initialize Analytics after config is loaded
export function initializeAnalytics() {
  Amplify.configure({
    Analytics: {
      Pinpoint: {
        appId: getConfig('VITE_AWS_PINPOINT_APP_ID') || '',
        region: getConfig('VITE_AWS_PINPOINT_REGION') || 'ap-south-1',
      },
    },
  });
}

export const recordEvent = async (name: string, attributes?: Record<string, any>) => {
  try {
    const { record } = await import('@aws-amplify/analytics');
    await record({
      name,
      attributes,
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Analytics event error:', error);
  }
};
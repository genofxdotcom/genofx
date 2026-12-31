// ── data-store stub (legacy removed — use RDS via db.query()) ──
const _noopClient = { send: async () => ({}) };
const dataStore = { put: async () => ({}), get: async () => ({}), update: async () => ({}), delete: async () => ({}), query: async () => ({ Items: [] }), scan: async () => ({ Items: [] }) };
const dynamodb = dataStore;
// ML-Based Anomaly Detection Service
// Machine learning algorithms for detecting unusual patterns in workspace usage

const AWS = require('aws-sdk');

const cloudwatch = new AWS.CloudWatch();

// Simple statistics library (no external ML dependencies needed)
class AnomalyDetector {
  
  /**
   * Calculate mean of an array
   */
  static mean(values) {
    if (!values || values.length === 0) return 0;
    return values.reduce((sum, val) => sum + val, 0) / values.length;
  }

  /**
   * Calculate standard deviation
   */
  static stdDev(values) {
    if (!values || values.length === 0) return 0;
    const avg = this.mean(values);
    const squareDiffs = values.map(value => Math.pow(value - avg, 2));
    return Math.sqrt(this.mean(squareDiffs));
  }

  /**
   * Calculate Z-score for anomaly detection
   * Z-score > 3 or < -3 is typically considered an anomaly
   */
  static zScore(value, values) {
    const avg = this.mean(values);
    const std = this.stdDev(values);
    if (std === 0) return 0;
    return (value - avg) / std;
  }

  /**
   * Detect anomalies using Z-score method
   * Returns array of anomaly indices
   */
  static detectZScore(values, threshold = 3) {
    const anomalies = [];
    
    for (let i = 0; i < values.length; i++) {
      const z = this.zScore(values[i], values);
      if (Math.abs(z) > threshold) {
        anomalies.push({
          index: i,
          value: values[i],
          zScore: z,
          severity: Math.abs(z) > 5 ? 'critical' : Math.abs(z) > 4 ? 'high' : 'medium'
        });
      }
    }
    
    return anomalies;
  }

  /**
   * Calculate moving average
   */
  static movingAverage(values, window = 5) {
    const result = [];
    for (let i = 0; i < values.length; i++) {
      const start = Math.max(0, i - window + 1);
      const slice = values.slice(start, i + 1);
      result.push(this.mean(slice));
    }
    return result;
  }

  /**
   * Detect anomalies using Interquartile Range (IQR) method
   */
  static detectIQR(values) {
    if (!values || values.length < 4) return [];
    
    const sorted = [...values].sort((a, b) => a - b);
    const q1Index = Math.floor(sorted.length * 0.25);
    const q3Index = Math.floor(sorted.length * 0.75);
    
    const q1 = sorted[q1Index];
    const q3 = sorted[q3Index];
    const iqr = q3 - q1;
    
    const lowerBound = q1 - (1.5 * iqr);
    const upperBound = q3 + (1.5 * iqr);
    
    const anomalies = [];
    values.forEach((value, index) => {
      if (value < lowerBound || value > upperBound) {
        anomalies.push({
          index,
          value,
          lowerBound,
          upperBound,
          severity: value < q1 - (3 * iqr) || value > q3 + (3 * iqr) ? 'critical' : 'medium'
        });
      }
    });
    
    return anomalies;
  }

  /**
   * Detect sudden changes using rate of change
   */
  static detectRateChange(values, threshold = 0.5) {
    const anomalies = [];
    
    for (let i = 1; i < values.length; i++) {
      if (values[i - 1] === 0) continue;
      
      const rateOfChange = Math.abs((values[i] - values[i - 1]) / values[i - 1]);
      
      if (rateOfChange > threshold) {
        anomalies.push({
          index: i,
          value: values[i],
          previousValue: values[i - 1],
          rateOfChange: rateOfChange * 100, // Percentage
          severity: rateOfChange > 1.0 ? 'critical' : rateOfChange > 0.75 ? 'high' : 'medium'
        });
      }
    }
    
    return anomalies;
  }
}

/**
 * Fetch workspace usage metrics for analysis
 */
async function fetchWorkspaceMetrics(workspaceId, days = 30) {
  const endTime = Date.now();
  const startTime = endTime - (days * 24 * 60 * 60 * 1000);

  // Query DataStore for usage records
  const result = await dataStore.query({
    TableName: 'genofx-app-usage',
    KeyConditionExpression: 'workspaceId = :wsId AND #ts BETWEEN :start AND :end',
    ExpressionAttributeNames: {
      '#ts': 'timestamp'
    },
    ExpressionAttributeValues: {
      ':wsId': workspaceId,
      ':start': new Date(startTime).toISOString(),
      ':end': new Date(endTime).toISOString()
    }
  }).promise();

  return result.Items || [];
}

/**
 * Aggregate metrics by day
 */
function aggregateByDay(metrics) {
  const dailyMetrics = {};

  metrics.forEach(metric => {
    const date = metric.timestamp.split('T')[0]; // Get YYYY-MM-DD
    
    if (!dailyMetrics[date]) {
      dailyMetrics[date] = {
        date,
        apiCalls: 0,
        errors: 0,
        responseTime: [],
        storage: 0,
        users: new Set(),
        databases: new Set()
      };
    }

    if (metric.eventType === 'api_call') dailyMetrics[date].apiCalls += metric.quantity || 1;
    if (metric.eventType === 'error') dailyMetrics[date].errors += 1;
    if (metric.responseTime) dailyMetrics[date].responseTime.push(metric.responseTime);
    if (metric.eventType === 'storage') dailyMetrics[date].storage = Math.max(dailyMetrics[date].storage, metric.quantity || 0);
    if (metric.userId) dailyMetrics[date].users.add(metric.userId);
    if (metric.databaseId) dailyMetrics[date].databases.add(metric.databaseId);
  });

  // Convert to array and calculate averages
  return Object.values(dailyMetrics).map(day => ({
    ...day,
    avgResponseTime: AnomalyDetector.mean(day.responseTime),
    activeUsers: day.users.size,
    activeDatabases: day.databases.size,
    responseTime: undefined, // Remove raw array
    users: undefined,
    databases: undefined
  })).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Detect API usage anomalies
 */
async function detectAPIAnomalies(workspaceId) {
  const metrics = await fetchWorkspaceMetrics(workspaceId, 30);
  const dailyData = aggregateByDay(metrics);
  
  const apiCalls = dailyData.map(d => d.apiCalls);
  
  // Detect using multiple methods
  const zScoreAnomalies = AnomalyDetector.detectZScore(apiCalls, 2.5);
  const iqrAnomalies = AnomalyDetector.detectIQR(apiCalls);
  const rateChangeAnomalies = AnomalyDetector.detectRateChange(apiCalls, 0.5);
  
  const anomalies = [];
  
  // Combine anomalies from different methods
  const anomalyIndices = new Set([
    ...zScoreAnomalies.map(a => a.index),
    ...iqrAnomalies.map(a => a.index),
    ...rateChangeAnomalies.map(a => a.index)
  ]);
  
  anomalyIndices.forEach(index => {
    if (index >= dailyData.length) return;
    
    const zAnomaly = zScoreAnomalies.find(a => a.index === index);
    const iqrAnomaly = iqrAnomalies.find(a => a.index === index);
    const rateAnomaly = rateChangeAnomalies.find(a => a.index === index);
    
    anomalies.push({
      date: dailyData[index].date,
      metric: 'api_calls',
      value: dailyData[index].apiCalls,
      zScore: zAnomaly?.zScore,
      iqrViolation: !!iqrAnomaly,
      rateChange: rateAnomaly?.rateOfChange,
      severity: zAnomaly?.severity || iqrAnomaly?.severity || rateAnomaly?.severity || 'low',
      detectionMethods: [
        zAnomaly && 'z-score',
        iqrAnomaly && 'iqr',
        rateAnomaly && 'rate-change'
      ].filter(Boolean)
    });
  });
  
  return anomalies;
}

/**
 * Detect error rate anomalies
 */
async function detectErrorAnomalies(workspaceId) {
  const metrics = await fetchWorkspaceMetrics(workspaceId, 30);
  const dailyData = aggregateByDay(metrics);
  
  const errorRates = dailyData.map(d => {
    const total = d.apiCalls + d.errors;
    return total > 0 ? (d.errors / total) * 100 : 0; // Percentage
  });
  
  const anomalies = AnomalyDetector.detectZScore(errorRates, 2);
  
  return anomalies.map(a => ({
    date: dailyData[a.index].date,
    metric: 'error_rate',
    value: errorRates[a.index],
    errors: dailyData[a.index].errors,
    apiCalls: dailyData[a.index].apiCalls,
    zScore: a.zScore,
    severity: a.severity
  }));
}

/**
 * Detect response time anomalies
 */
async function detectResponseTimeAnomalies(workspaceId) {
  const metrics = await fetchWorkspaceMetrics(workspaceId, 30);
  const dailyData = aggregateByDay(metrics);
  
  const responseTimes = dailyData.map(d => d.avgResponseTime);
  
  const anomalies = AnomalyDetector.detectZScore(responseTimes, 2.5);
  
  return anomalies.map(a => ({
    date: dailyData[a.index].date,
    metric: 'response_time',
    value: responseTimes[a.index],
    zScore: a.zScore,
    severity: a.severity
  }));
}

/**
 * Detect storage usage anomalies
 */
async function detectStorageAnomalies(workspaceId) {
  const metrics = await fetchWorkspaceMetrics(workspaceId, 30);
  const dailyData = aggregateByDay(metrics);
  
  const storage = dailyData.map(d => d.storage);
  
  const rateChangeAnomalies = AnomalyDetector.detectRateChange(storage, 0.3);
  
  return rateChangeAnomalies.map(a => ({
    date: dailyData[a.index].date,
    metric: 'storage',
    value: storage[a.index],
    previousValue: a.previousValue,
    rateOfChange: a.rateOfChange,
    severity: a.severity
  }));
}

/**
 * Detect user activity anomalies
 */
async function detectUserActivityAnomalies(workspaceId) {
  const metrics = await fetchWorkspaceMetrics(workspaceId, 30);
  const dailyData = aggregateByDay(metrics);
  
  const activeUsers = dailyData.map(d => d.activeUsers);
  
  const anomalies = AnomalyDetector.detectIQR(activeUsers);
  
  return anomalies.map(a => ({
    date: dailyData[a.index].date,
    metric: 'active_users',
    value: activeUsers[a.index],
    severity: a.severity
  }));
}

/**
 * Run comprehensive anomaly detection
 */
async function detectAllAnomalies(workspaceId) {
  const [
    apiAnomalies,
    errorAnomalies,
    responseTimeAnomalies,
    storageAnomalies,
    userActivityAnomalies
  ] = await Promise.all([
    detectAPIAnomalies(workspaceId),
    detectErrorAnomalies(workspaceId),
    detectResponseTimeAnomalies(workspaceId),
    detectStorageAnomalies(workspaceId),
    detectUserActivityAnomalies(workspaceId)
  ]);

  const allAnomalies = [
    ...apiAnomalies,
    ...errorAnomalies,
    ...responseTimeAnomalies,
    ...storageAnomalies,
    ...userActivityAnomalies
  ];

  // Sort by severity and date
  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  allAnomalies.sort((a, b) => {
    const severityDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (severityDiff !== 0) return severityDiff;
    return b.date.localeCompare(a.date);
  });

  return {
    workspaceId,
    analyzedAt: new Date().toISOString(),
    totalAnomalies: allAnomalies.length,
    criticalCount: allAnomalies.filter(a => a.severity === 'critical').length,
    highCount: allAnomalies.filter(a => a.severity === 'high').length,
    mediumCount: allAnomalies.filter(a => a.severity === 'medium').length,
    anomalies: allAnomalies
  };
}

/**
 * Generate anomaly alert
 */
async function generateAnomalyAlert(workspaceId, anomaly) {
  const alertId = `alert_${workspaceId}_${Date.now()}`;
  
  const alert = {
    alertId,
    workspaceId,
    type: 'anomaly_detected',
    severity: anomaly.severity,
    metric: anomaly.metric,
    value: anomaly.value,
    date: anomaly.date,
    message: generateAnomalyMessage(anomaly),
    createdAt: new Date().toISOString(),
    status: 'active'
  };

  // Store alert in DataStore
  await dataStore.put({
    TableName: 'genofx-app-alerts',
    Item: alert
  }).promise();

  // Send to CloudWatch if critical
  if (anomaly.severity === 'critical') {
    await cloudwatch.putMetricData({
      Namespace: 'GenOfX/Anomalies',
      MetricData: [{
        MetricName: `${anomaly.metric}_anomaly`,
        Value: 1,
        Unit: 'Count',
        Dimensions: [
          { Name: 'WorkspaceId', Value: workspaceId },
          { Name: 'Severity', Value: anomaly.severity }
        ]
      }]
    }).promise();
  }

  return alert;
}

/**
 * Generate human-readable anomaly message
 */
function generateAnomalyMessage(anomaly) {
  const messages = {
    api_calls: `Unusual API activity detected: ${Math.round(anomaly.value)} calls on ${anomaly.date}`,
    error_rate: `High error rate detected: ${anomaly.value.toFixed(2)}% on ${anomaly.date}`,
    response_time: `Response time spike detected: ${Math.round(anomaly.value)}ms average on ${anomaly.date}`,
    storage: `Storage usage spike: ${Math.round(anomaly.rateOfChange)}% increase on ${anomaly.date}`,
    active_users: `Unusual user activity: ${anomaly.value} active users on ${anomaly.date}`
  };

  return messages[anomaly.metric] || `Anomaly detected in ${anomaly.metric}`;
}

/**
 * Get anomaly detection summary for workspace
 */
async function getAnomalySummary(workspaceId, days = 7) {
  const result = await detectAllAnomalies(workspaceId);
  
  // Filter to recent anomalies
  const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const recentAnomalies = result.anomalies.filter(a => a.date >= cutoffDate);

  return {
    workspaceId,
    period: `${days} days`,
    totalAnomalies: recentAnomalies.length,
    bySeverity: {
      critical: recentAnomalies.filter(a => a.severity === 'critical').length,
      high: recentAnomalies.filter(a => a.severity === 'high').length,
      medium: recentAnomalies.filter(a => a.severity === 'medium').length,
      low: recentAnomalies.filter(a => a.severity === 'low').length
    },
    byMetric: {
      api_calls: recentAnomalies.filter(a => a.metric === 'api_calls').length,
      error_rate: recentAnomalies.filter(a => a.metric === 'error_rate').length,
      response_time: recentAnomalies.filter(a => a.metric === 'response_time').length,
      storage: recentAnomalies.filter(a => a.metric === 'storage').length,
      active_users: recentAnomalies.filter(a => a.metric === 'active_users').length
    },
    anomalies: recentAnomalies.slice(0, 20) // Top 20 most recent
  };
}

/**
 * Predict future trends (simple linear regression)
 */
function predictTrend(values, periods = 7) {
  const n = values.length;
  if (n < 2) return null;

  // Calculate linear regression: y = mx + b
  const xSum = (n * (n - 1)) / 2;
  const ySum = values.reduce((sum, val) => sum + val, 0);
  const xySum = values.reduce((sum, val, i) => sum + (i * val), 0);
  const xSquaredSum = (n * (n - 1) * (2 * n - 1)) / 6;

  const slope = (n * xySum - xSum * ySum) / (n * xSquaredSum - xSum * xSum);
  const intercept = (ySum - slope * xSum) / n;

  // Predict future values
  const predictions = [];
  for (let i = n; i < n + periods; i++) {
    predictions.push({
      period: i - n + 1,
      predictedValue: slope * i + intercept
    });
  }

  return {
    slope,
    intercept,
    trend: slope > 0 ? 'increasing' : slope < 0 ? 'decreasing' : 'stable',
    predictions
  };
}

/**
 * Detect velocity anomalies in user sending patterns
 * Warns if user sends multiple notifications in rapid succession
 */
async function detectVelocityAnomalies(userId, timeWindowMs = 3600000) {
  try {
    // Fetch recent notifications from this user
    const endTime = Date.now();
    const startTime = endTime - timeWindowMs;

    const logs = await dataStore.query({
      TableName: 'genofx-notification-logs',
      KeyConditionExpression: 'userId = :userId AND #ts BETWEEN :start AND :end',
      ExpressionAttributeNames: { '#ts': 'timestamp' },
      ExpressionAttributeValues: {
        ':userId': userId,
        ':start': new Date(startTime).toISOString(),
        ':end': new Date(endTime).toISOString(),
      },
    });

    if (!logs.Items || logs.Items.length < 3) return { velocity: 'normal' };

    // Calculate inter-event times (seconds between sends)
    const timestamps = logs.Items.map(l => new Date(l.timestamp).getTime()).sort((a, b) => a - b);
    const intervals = [];
    for (let i = 1; i < timestamps.length; i++) {
      intervals.push((timestamps[i] - timestamps[i - 1]) / 1000);
    }

    const meanInterval = AnomalyDetector.mean(intervals);
    const stdDev = AnomalyDetector.stdDev(intervals);

    // Find intervals that are 3+ std devs below mean (rapid sends)
    const rapidIntervals = intervals.filter(i => i < meanInterval - 3 * stdDev);

    if (rapidIntervals.length > 0) {
      return {
        velocity: 'spike',
        severity: rapidIntervals.length > intervals.length * 0.2 ? 'high' : 'medium',
        rapidCount: rapidIntervals.length,
        totalCount: intervals.length,
        fastestInterval: Math.min(...intervals),
      };
    }

    return { velocity: 'normal' };
  } catch (error) {
    console.error('Velocity detection error:', error);
    return { velocity: 'unknown', error: error.message };
  }
}

/**
 * Detect time-of-day anomalies
 * Warns if sending happens outside normal user hours
 */
async function detectTimeOfDayAnomalies(userId, days = 7) {
  try {
    const endTime = Date.now();
    const startTime = endTime - days * 24 * 60 * 60 * 1000;

    const logs = await dataStore.query({
      TableName: 'genofx-notification-logs',
      KeyConditionExpression: 'userId = :userId AND #ts BETWEEN :start AND :end',
      ExpressionAttributeNames: { '#ts': 'timestamp' },
      ExpressionAttributeValues: {
        ':userId': userId,
        ':start': new Date(startTime).toISOString(),
        ':end': new Date(endTime).toISOString(),
      },
    });

    if (!logs.Items || logs.Items.length < 5) return { timeOfDay: 'unknown' };

    // Extract hours from timestamps
    const hours = logs.Items.map(l => {
      const d = new Date(l.timestamp);
      return d.getHours();
    });

    // Calculate hour distribution
    const hourCounts = {};
    for (const hour of hours) {
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    }

    const sortedHours = Object.entries(hourCounts)
      .sort((a, b) => b[1] - a[1])
      .map(e => parseInt(e[0]));

    const currentHour = new Date().getHours();
    const isOffHours = !sortedHours.slice(0, 3).includes(currentHour);

    if (isOffHours && sortedHours.length > 0) {
      return {
        timeOfDay: 'off_hours',
        normalHours: sortedHours.slice(0, 3),
        currentHour,
        severity: 'medium',
      };
    }

    return { timeOfDay: 'normal', normalHours: sortedHours.slice(0, 3) };
  } catch (error) {
    console.error('Time-of-day detection error:', error);
    return { timeOfDay: 'unknown', error: error.message };
  }
}

/**
 * Detect volume anomalies over time
 */
async function detectVolumeAnomalies(userId, timeWindowMs = 3600000) {
  try {
    const endTime = Date.now();
    const startTime = endTime - timeWindowMs;

    const count = await dataStore.query({
      TableName: 'genofx-notification-logs',
      KeyConditionExpression: 'userId = :userId AND #ts BETWEEN :start AND :end',
      ExpressionAttributeNames: { '#ts': 'timestamp' },
      ExpressionAttributeValues: {
        ':userId': userId,
        ':start': new Date(startTime).toISOString(),
        ':end': new Date(endTime).toISOString(),
      },
      Select: 'COUNT',
    });

    const currentVolume = count.Count || 0;
    const threshold = 50; // More than 50 in 1 hour is anomalous

    return {
      volume: currentVolume,
      isAnomaly: currentVolume > threshold,
      severity: currentVolume > (threshold * 2) ? 'critical' : currentVolume > threshold ? 'high' : 'normal',
      threshold,
      percentOfThreshold: ((currentVolume / threshold) * 100).toFixed(1),
    };
  } catch (error) {
    console.error('Volume detection error:', error);
    return { volume: 0, isAnomaly: false, error: error.message };
  }
}

/**
 * Combined abuse likelihood scoring
 * Returns score 0-100 (0=safe, 100=likely abuse)
 */
async function calculateAbuseLikelihood(userId, workspaceId) {
  let abuseScore = 0;
  const signals = [];

  try {
    // Velocity check (40% weight)
    const velocity = await detectVelocityAnomalies(userId);
    if (velocity.velocity === 'spike') {
      abuseScore += 40;
      signals.push(`velocity_spike:${velocity.rapidCount}`);
    }

    // Time-of-day check (20% weight)
    const timeOfDay = await detectTimeOfDayAnomalies(userId);
    if (timeOfDay.timeOfDay === 'off_hours') {
      abuseScore += 20;
      signals.push('off_hours_activity');
    }

    // Volume check (40% weight)
    const volume = await detectVolumeAnomalies(userId);
    if (volume.isAnomaly) {
      abuseScore += volume.severity === 'critical' ? 40 : 30;
      signals.push(`volume_anomaly:${volume.volume}`);
    }

    // Bounce history (from DB) - 10% weight
    try {
      const bounces = await dataStore.get({
        TableName: 'genofx-email-bounces',
        Key: { userId, workspaceId },
      });
      if (bounces.Item && bounces.Item.bounceCount > 5) {
        abuseScore += 10;
        signals.push('high_bounce_rate');
      }
    } catch (e) {
      // Not found is ok
    }

    return {
      score: Math.min(100, abuseScore),
      signals,
      risk:
        abuseScore >= 80 ? 'critical' :
        abuseScore >= 60 ? 'high' :
        abuseScore >= 40 ? 'medium' :
        'low',
    };
  } catch (error) {
    console.error('Abuse likelihood error:', error);
    return { score: 0, signals: [], risk: 'unknown', error: error.message };
  }
}

module.exports = {
  AnomalyDetector,
  fetchWorkspaceMetrics,
  aggregateByDay,
  detectAPIAnomalies,
  detectErrorAnomalies,
  detectResponseTimeAnomalies,
  detectStorageAnomalies,
  detectUserActivityAnomalies,
  detectAllAnomalies,
  generateAnomalyAlert,
  getAnomalySummary,
  predictTrend,
  detectVelocityAnomalies,
  detectTimeOfDayAnomalies,
  detectVolumeAnomalies,
  calculateAbuseLikelihood,
};

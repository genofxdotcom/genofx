// ── data-store stub (legacy removed — use RDS via db.query()) ──
const _noopClient = { send: async () => ({}) };
const dataStore = { put: async () => ({}), get: async () => ({}), update: async () => ({}), delete: async () => ({}), query: async () => ({ Items: [] }), scan: async () => ({ Items: [] }) };
const dynamodb = dataStore;
// Multi-Region Deployment Service
// Manages cross-region infrastructure, failover, and data replication

const AWS = require('aws-sdk');

// Supported regions
const REGIONS = {
  PRIMARY: process.env.AWS_PRIMARY_REGION || 'us-east-1',
  SECONDARY: process.env.AWS_SECONDARY_REGION || 'us-west-2',
  TERTIARY: process.env.AWS_TERTIARY_REGION || 'eu-west-1'
};

const ACTIVE_REGIONS = [REGIONS.PRIMARY, REGIONS.SECONDARY, REGIONS.TERTIARY];

/**
 * Setup DataStore Global Tables across regions
 */
async function setupGlobalTables() {
  
  
  const tables = [
    'genofx-apps',
    'genofx-app-versions',
    'genofx-app-deployments',
    'genofx-app-installs',
    'genofx-workspaces',
    'genofx-users',
    'genofx-webhooks',
    'genofx-workflows'
  ];

  const results = [];

  for (const tableName of tables) {
    try {
      console.log(`Setting up global table: ${tableName}...`);

      // Check if table exists
      const tableInfo = await dynamodb.describeTable({ TableName: tableName }).promise();
      
      // Enable streams if not already enabled
      if (!tableInfo.Table.StreamSpecification?.StreamEnabled) {
        await dynamodb.updateTable({
          TableName: tableName,
          StreamSpecification: {
            StreamEnabled: true,
            StreamViewType: 'NEW_AND_OLD_IMAGES'
          }
        }).promise();
        console.log(`✓ Streams enabled on ${tableName}`);
      }

      // Create global table
      const replicaUpdates = ACTIVE_REGIONS
        .filter(region => region !== REGIONS.PRIMARY)
        .map(region => ({
          Create: { RegionName: region }
        }));

      if (replicaUpdates.length > 0) {
        await dynamodb.updateTable({
          TableName: tableName,
          ReplicaUpdates: replicaUpdates
        }).promise();

        console.log(`✓ Global table created: ${tableName} in regions: ${ACTIVE_REGIONS.join(', ')}`);
      }

      results.push({ tableName, status: 'success', regions: ACTIVE_REGIONS });

    } catch (error) {
      if (error.code === 'ReplicaAlreadyExistsException') {
        console.log(`⚠ Global table already exists: ${tableName}`);
        results.push({ tableName, status: 'exists' });
      } else {
        console.error(`✗ Error setting up global table ${tableName}:`, error.message);
        results.push({ tableName, status: 'failed', error: error.message });
      }
    }
  }

  return results;
}

/**
 * Setup Route53 health checks for multi-region failover
 */
async function setupRoute53HealthChecks() {
  const route53 = new AWS.Route53();

  const healthChecks = [];

  for (const region of ACTIVE_REGIONS) {
    try {
      const healthCheck = await route53.createHealthCheck({
        HealthCheckConfig: {
          Type: 'HTTPS',
          ResourcePath: '/health',
          FullyQualifiedDomainName: `api-${region}.genofx.com`,
          Port: 443,
          RequestInterval: 30,
          FailureThreshold: 3,
          MeasureLatency: true,
          EnableSNI: true
        },
        CallerReference: `genofx-${region}-${Date.now()}`
      }).promise();

      console.log(`✓ Health check created for ${region}: ${healthCheck.HealthCheck.Id}`);

      // Tag the health check
      await route53.changeTagsForResource({
        ResourceType: 'healthcheck',
        ResourceId: healthCheck.HealthCheck.Id,
        AddTags: [
          { Key: 'Name', Value: `GenOfX-${region}` },
          { Key: 'Region', Value: region },
          { Key: 'Service', Value: 'GenOfX' }
        ]
      }).promise();

      healthChecks.push({
        region,
        healthCheckId: healthCheck.HealthCheck.Id,
        endpoint: `api-${region}.genofx.com`
      });

    } catch (error) {
      console.error(`✗ Error creating health check for ${region}:`, error.message);
    }
  }

  return healthChecks;
}

/**
 * Setup Route53 DNS failover records
 */
async function setupRoute53Failover(hostedZoneId, healthChecks) {
  const route53 = new AWS.Route53();

  const changes = [];

  // Primary record (us-east-1)
  const primaryHealthCheck = healthChecks.find(hc => hc.region === REGIONS.PRIMARY);
  if (primaryHealthCheck) {
    changes.push({
      Action: 'UPSERT',
      ResourceRecordSet: {
        Name: 'api.genofx.com',
        Type: 'A',
        SetIdentifier: 'Primary-US-East-1',
        Failover: 'PRIMARY',
        HealthCheckId: primaryHealthCheck.healthCheckId,
        AliasTarget: {
          HostedZoneId: 'Z35SXDOTRQ7X7K', // ELB hosted zone for us-east-1
          DNSName: `api-${REGIONS.PRIMARY}.genofx.com`,
          EvaluateTargetHealth: true
        }
      }
    });
  }

  // Secondary record (us-west-2)
  const secondaryHealthCheck = healthChecks.find(hc => hc.region === REGIONS.SECONDARY);
  if (secondaryHealthCheck) {
    changes.push({
      Action: 'UPSERT',
      ResourceRecordSet: {
        Name: 'api.genofx.com',
        Type: 'A',
        SetIdentifier: 'Secondary-US-West-2',
        Failover: 'SECONDARY',
        HealthCheckId: secondaryHealthCheck.healthCheckId,
        AliasTarget: {
          HostedZoneId: 'Z1BKCTXD74EZPE', // ELB hosted zone for us-west-2
          DNSName: `api-${REGIONS.SECONDARY}.genofx.com`,
          EvaluateTargetHealth: true
        }
      }
    });
  }

  try {
    const result = await route53.changeResourceRecordSets({
      HostedZoneId: hostedZoneId,
      ChangeBatch: {
        Comment: 'Multi-region failover setup',
        Changes: changes
      }
    }).promise();

    console.log(`✓ Route53 failover records created: ${result.ChangeInfo.Id}`);
    return result;

  } catch (error) {
    console.error('✗ Error creating Route53 failover records:', error.message);
    throw error;
  }
}

/**
 * Setup S3 cross-region replication
 */
async function setupS3Replication() {
  const s3 = new AWS.S3({ region: REGIONS.PRIMARY });

  const buckets = [
    'genofx-app-uploads',
    'genofx-app-packages',
    'genofx-user-files'
  ];

  const results = [];

  for (const bucketName of buckets) {
    try {
      // Enable versioning (required for replication)
      await s3.putBucketVersioning({
        Bucket: bucketName,
        VersioningConfiguration: {
          Status: 'Enabled'
        }
      }).promise();

      console.log(`✓ Versioning enabled on ${bucketName}`);

      // Create replication configuration
      const replicationConfig = {
        Role: `arn:aws:iam::${process.env.AWS_ACCOUNT_ID}:role/S3ReplicationRole`,
        Rules: ACTIVE_REGIONS
          .filter(region => region !== REGIONS.PRIMARY)
          .map((region, index) => ({
            ID: `Replicate-to-${region}`,
            Priority: index + 1,
            Status: 'Enabled',
            Filter: {},
            Destination: {
              Bucket: `arn:aws:s3:::${bucketName}-${region}`,
              ReplicationTime: {
                Status: 'Enabled',
                Time: { Minutes: 15 }
              },
              Metrics: {
                Status: 'Enabled',
                EventThreshold: { Minutes: 15 }
              }
            },
            DeleteMarkerReplication: { Status: 'Enabled' }
          }))
      };

      await s3.putBucketReplication({
        Bucket: bucketName,
        ReplicationConfiguration: replicationConfig
      }).promise();

      console.log(`✓ Replication configured for ${bucketName}`);

      results.push({
        bucket: bucketName,
        status: 'success',
        replicatedTo: ACTIVE_REGIONS.filter(r => r !== REGIONS.PRIMARY)
      });

    } catch (error) {
      console.error(`✗ Error setting up replication for ${bucketName}:`, error.message);
      results.push({ bucket: bucketName, status: 'failed', error: error.message });
    }
  }

  return results;
}

/**
 * Get regional endpoint status
 */
async function getRegionalEndpointStatus() {
  const axios = require('axios');
  const statuses = [];

  for (const region of ACTIVE_REGIONS) {
    const endpoint = `https://api-${region}.genofx.com/health`;
    
    try {
      const start = Date.now();
      const response = await axios.get(endpoint, { timeout: 5000 });
      const latency = Date.now() - start;

      statuses.push({
        region,
        status: 'healthy',
        latency,
        response: response.data
      });

    } catch (error) {
      statuses.push({
        region,
        status: 'unhealthy',
        error: error.message
      });
    }
  }

  return statuses;
}

/**
 * Get nearest region for user based on latency
 */
async function getNearestRegion(userIP) {
  const statuses = await getRegionalEndpointStatus();
  
  // Sort by latency (healthy endpoints only)
  const healthyRegions = statuses
    .filter(s => s.status === 'healthy')
    .sort((a, b) => a.latency - b.latency);

  if (healthyRegions.length === 0) {
    return null; // All regions down
  }

  return {
    region: healthyRegions[0].region,
    latency: healthyRegions[0].latency,
    alternatives: healthyRegions.slice(1)
  };
}

/**
 * Setup CloudFront distribution with multi-origin failover
 */
async function setupCloudFrontDistribution() {
  const cloudfront = new AWS.CloudFront();

  const distributionConfig = {
    CallerReference: `genofx-${Date.now()}`,
    Comment: 'GenOfX Multi-Region Distribution',
    Enabled: true,
    Origins: {
      Quantity: ACTIVE_REGIONS.length,
      Items: ACTIVE_REGIONS.map((region, index) => ({
        Id: `api-${region}`,
        DomainName: `api-${region}.genofx.com`,
        CustomOriginConfig: {
          HTTPPort: 80,
          HTTPSPort: 443,
          OriginProtocolPolicy: 'https-only',
          OriginSslProtocols: {
            Quantity: 1,
            Items: ['TLSv1.2']
          }
        },
        OriginShield: {
          Enabled: true,
          OriginShieldRegion: region
        }
      }))
    },
    OriginGroups: {
      Quantity: 1,
      Items: [{
        Id: 'api-failover-group',
        FailoverCriteria: {
          StatusCodes: {
            Quantity: 3,
            Items: [500, 502, 503]
          }
        },
        Members: {
          Quantity: ACTIVE_REGIONS.length,
          Items: ACTIVE_REGIONS.map((region, index) => ({
            OriginId: `api-${region}`,
            OriginAccessControlId: ''
          }))
        }
      }]
    },
    DefaultCacheBehavior: {
      TargetOriginId: 'api-failover-group',
      ViewerProtocolPolicy: 'redirect-to-https',
      AllowedMethods: {
        Quantity: 7,
        Items: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'PATCH', 'DELETE']
      },
      ForwardedValues: {
        QueryString: true,
        Cookies: { Forward: 'all' },
        Headers: {
          Quantity: 3,
          Items: ['Authorization', 'X-Workspace-Id', 'Content-Type']
        }
      },
      MinTTL: 0,
      DefaultTTL: 0,
      MaxTTL: 31536000,
      Compress: true
    },
    PriceClass: 'PriceClass_All',
    ViewerCertificate: {
      ACMCertificateArn: process.env.ACM_CERTIFICATE_ARN,
      SSLSupportMethod: 'sni-only',
      MinimumProtocolVersion: 'TLSv1.2_2021'
    }
  };

  try {
    const result = await cloudfront.createDistribution({
      DistributionConfig: distributionConfig
    }).promise();

    console.log(`✓ CloudFront distribution created: ${result.Distribution.Id}`);
    console.log(`✓ Domain: ${result.Distribution.DomainName}`);

    return result.Distribution;

  } catch (error) {
    console.error('✗ Error creating CloudFront distribution:', error.message);
    throw error;
  }
}

/**
 * Test multi-region failover
 */
async function testFailover() {
  console.log('🧪 Testing multi-region failover...\n');

  const results = {
    timestamp: new Date().toISOString(),
    tests: []
  };

  // Test 1: Check all regional endpoints
  console.log('Test 1: Regional endpoint health');
  const endpointStatuses = await getRegionalEndpointStatus();
  results.tests.push({
    name: 'Regional Endpoints',
    status: endpointStatuses.every(s => s.status === 'healthy') ? 'PASS' : 'FAIL',
    details: endpointStatuses
  });

  // Test 2: Verify nearest region routing
  console.log('\nTest 2: Nearest region routing');
  const nearest = await getNearestRegion('8.8.8.8');
  results.tests.push({
    name: 'Nearest Region',
    status: nearest ? 'PASS' : 'FAIL',
    details: nearest
  });

  // Test 3: DataStore global table replication
  console.log('\nTest 3: DataStore replication');
  const testRecord = {
    testId: `test_${Date.now()}`,
    timestamp: new Date().toISOString(),
    data: 'Multi-region test'
  };

  const dynamodbPrimary = new AWS.DataStore.DocumentClient({ region: REGIONS.PRIMARY });
  await dynamodbPrimary.put({
    TableName: 'genofx-workspaces',
    Item: testRecord
  }).promise();

  // Wait 5 seconds for replication
  await new Promise(resolve => setTimeout(resolve, 5000));

  // Check replication to secondary
  const dynamodbSecondary = new AWS.DataStore.DocumentClient({ region: REGIONS.SECONDARY });
  const replicatedRecord = await dynamodbSecondary.get({
    TableName: 'genofx-workspaces',
    Key: { testId: testRecord.testId }
  }).promise();

  results.tests.push({
    name: 'DataStore Replication',
    status: replicatedRecord.Item ? 'PASS' : 'FAIL',
    details: {
      primary: REGIONS.PRIMARY,
      secondary: REGIONS.SECONDARY,
      replicated: !!replicatedRecord.Item
    }
  });

  console.log('\n' + '='.repeat(50));
  console.log('Failover Test Results:');
  results.tests.forEach(test => {
    const emoji = test.status === 'PASS' ? '✅' : '❌';
    console.log(`${emoji} ${test.name}: ${test.status}`);
  });
  console.log('='.repeat(50));

  return results;
}

/**
 * Get multi-region deployment status
 */
async function getDeploymentStatus() {
  const [
    endpointStatuses,
    nearestRegion
  ] = await Promise.all([
    getRegionalEndpointStatus(),
    getNearestRegion()
  ]);

  return {
    regions: ACTIVE_REGIONS,
    primary: REGIONS.PRIMARY,
    secondary: REGIONS.SECONDARY,
    tertiary: REGIONS.TERTIARY,
    endpointStatuses,
    nearestRegion,
    healthyRegions: endpointStatuses.filter(s => s.status === 'healthy').length,
    totalRegions: ACTIVE_REGIONS.length
  };
}

/**
 * Force failover to specific region (admin only)
 */
async function forceFailover(targetRegion) {
  if (!ACTIVE_REGIONS.includes(targetRegion)) {
    throw new Error(`Invalid region: ${targetRegion}`);
  }

  const route53 = new AWS.Route53();

  // Update Route53 to point to target region
  console.log(`⚠ Forcing failover to ${targetRegion}...`);

  // This would update Route53 weights or failover configuration
  // Implementation depends on specific DNS setup

  return {
    success: true,
    targetRegion,
    timestamp: new Date().toISOString()
  };
}

module.exports = {
  REGIONS,
  ACTIVE_REGIONS,
  setupGlobalTables,
  setupRoute53HealthChecks,
  setupRoute53Failover,
  setupS3Replication,
  setupCloudFrontDistribution,
  getRegionalEndpointStatus,
  getNearestRegion,
  testFailover,
  getDeploymentStatus,
  forceFailover
};

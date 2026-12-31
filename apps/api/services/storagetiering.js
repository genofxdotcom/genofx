// S3 Lifecycle Configuration for GENOFX Workspaces
// Automatic storage tiering to optimize costs per workspace

const AWS = require('aws-sdk');
const s3 = new AWS.S3();

const BUCKET_NAME = process.env.AWS_S3_BUCKET || 'genofx-storage';

/**
 * Configure S3 Lifecycle Policy for Workspace
 * 
 * Tiering Strategy (Per Workspace):
 * - 0-15 days: S3 Standard (frequent access)
 * - 15-60 days: S3 Intelligent-Tiering (optimized access)
 * - 60+ days: Glacier Instant Retrieval (long-term storage, instant access)
 * 
 * No automatic deletion - files are retained indefinitely
 * 
 * @param {string} workspaceId - The workspace ID
 * @param {string} planType - 'free' or 'paid'
 */
const configureWorkspaceStorageTiering = async (workspaceId, planType = 'free') => {
    const workspacePrefix = `workspaces/${planType}/${workspaceId}/`;

    // For free plan, apply aggressive tiering
    // For paid plan, rules TBD by user
    if (planType !== 'free') {
        console.log('⚠️  Paid plan tiering rules not yet configured');
        return false;
    }

    const newRule = {
        Id: `Workspace-${workspaceId}-FreePlanTiering`,
        Status: 'Enabled',
        Filter: {
            Prefix: workspacePrefix
        },
        Transitions: [
            {
                Days: 15,
                StorageClass: 'INTELLIGENT_TIERING'
            },
            {
                Days: 60,
                StorageClass: 'GLACIER_IR' // Glacier Instant Retrieval
            }
        ],
        // No expiration - files are never deleted
        NoncurrentVersionTransitions: [
            {
                NoncurrentDays: 15,
                StorageClass: 'INTELLIGENT_TIERING'
            },
            {
                NoncurrentDays: 60,
                StorageClass: 'GLACIER_IR'
            }
        ]
    };

    try {
        // Get existing lifecycle configuration
        let existingRules = [];
        try {
            const existingConfig = await s3.getBucketLifecycleConfiguration({ Bucket: BUCKET_NAME }).promise();
            existingRules = existingConfig.Rules || [];
        } catch (err) {
            if (err.code !== 'NoSuchLifecycleConfiguration') {
                throw err;
            }
        }

        // Remove any existing rule for this workspace
        existingRules = existingRules.filter(rule => rule.Id !== `Workspace-${workspaceId}-FreePlanTiering`);

        // Add the new rule
        const newRules = [...existingRules, newRule];

        const params = {
            Bucket: BUCKET_NAME,
            LifecycleConfiguration: { Rules: newRules }
        };

        await s3.putBucketLifecycleConfiguration(params).promise();
        console.log(`✅ Storage tiering configured for workspace ${workspaceId} (${planType} plan)`);
        console.log(`   Prefix: ${workspacePrefix}`);
        console.log('   Lifecycle rules:');
        console.log('     - 0-15 days: S3 Standard');
        console.log('     - 15-60 days: S3 Intelligent-Tiering');
        console.log('     - 60+ days: Glacier Instant Retrieval');

        return true;
    } catch (error) {
        console.error('❌ Failed to configure storage tiering:', error);
        throw error;
    }
};

/**
 * Get current lifecycle configuration
 */
const getStorageTieringConfig = async () => {
    try {
        const params = { Bucket: BUCKET_NAME };
        const result = await s3.getBucketLifecycleConfiguration(params).promise();
        return result.Rules;
    } catch (error) {
        if (error.code === 'NoSuchLifecycleConfiguration') {
            return null;
        }
        throw error;
    }
};

/**
 * Upload file for workspace
 * Files are automatically stored with metadata for lifecycle tracking
 * 
 * @param {string} workspaceId - The workspace ID
 * @param {string} planType - 'free' or 'paid'
 * @param {Buffer} file - File buffer
 * @param {string} filename - File name
 */
const uploadFileForWorkspace = async (workspaceId, planType, file, filename) => {
    const key = `workspaces/${planType}/${workspaceId}/${filename}`;

    const params = {
        Bucket: BUCKET_NAME,
        Key: key,
        Body: file,
        StorageClass: 'STANDARD', // Start with Standard
        Metadata: {
            'workspace-id': workspaceId.toString(),
            'plan-type': planType,
            'upload-date': new Date().toISOString()
        },
        // Server-side encryption
        ServerSideEncryption: 'AES256'
    };

    try {
        const result = await s3.upload(params).promise();
        console.log(`File uploaded: ${key} (will transition automatically per workspace policy)`);
        return {
            key: result.Key,
            location: result.Location,
            upload_date: new Date()
        };
    } catch (error) {
        console.error('Upload failed:', error);
        throw error;
    }
};

/**
 * Get storage class for a specific file
 * Useful for displaying current tier to users
 */
const getFileStorageClass = async (key) => {
    try {
        const params = {
            Bucket: BUCKET_NAME,
            Key: key
        };

        const result = await s3.headObject(params).promise();
        return result.StorageClass || 'STANDARD';
    } catch (error) {
        console.error('Failed to get storage class:', error);
        return 'UNKNOWN';
    }
};

/**
 * Calculate estimated storage costs based on storage class
 * Pricing as of 2024 (US East):
 * - Standard: $0.023/GB/month
 * - Intelligent-Tiering: $0.023/GB/month (frequent) + $0.004 monitoring
 * - Glacier IR: $0.004/GB/month
 */
const calculateStorageCost = (sizeGB, daysOld) => {
    let costPerGB;
    let storageClass;

    if (daysOld <= 15) {
        costPerGB = 0.023;
        storageClass = 'S3 Standard';
    } else if (daysOld <= 60) {
        costPerGB = 0.023 + 0.004; // Intelligent-Tiering with monitoring
        storageClass = 'S3 Intelligent-Tiering';
    } else {
        costPerGB = 0.004;
        storageClass = 'Glacier Instant Retrieval';
    }

    const monthlyCost = sizeGB * costPerGB;

    return {
        storageClass,
        costPerGB,
        monthlyCost,
        savings: sizeGB * (0.023 - costPerGB) // vs. keeping in Standard
    };
};

module.exports = {
    configureWorkspaceStorageTiering,
    getStorageTieringConfig,
    uploadFileForWorkspace,
    getFileStorageClass,
    calculateStorageCost
};

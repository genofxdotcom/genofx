/**
 * RDS Security Configuration
 * Sprint C: Infrastructure Improvements
 * 
 * AWS RDS security group configuration for production deployment
 */

// Security Group Configuration for RDS
export const RDS_SECURITY_CONFIG = {
  // Security Group Name
  groupName: 'genofx-rds-sg',
  description: 'Security group for GenOfX RDS MySQL instance',
  
  // Inbound Rules
  inboundRules: [
    {
      // Allow MySQL from backend servers
      protocol: 'tcp',
      port: 3306,
      source: 'backend-server-sg', // Backend server security group
      description: 'MySQL from backend servers',
    },
    {
      // Allow MySQL from bastion host (for maintenance)
      protocol: 'tcp',
      port: 3306,
      source: 'bastion-host-sg', // Bastion host security group
      description: 'MySQL from bastion host',
    },
  ],
  
  // Outbound Rules (default: allow all)
  outboundRules: [
    {
      protocol: 'all',
      port: 'all',
      destination: '0.0.0.0/0',
      description: 'Allow all outbound traffic',
    },
  ],
  
  // VPC Configuration
  vpc: {
    vpcId: process.env.AWS_VPC_ID || 'vpc-xxxxxxxx',
    subnetIds: [
      process.env.AWS_SUBNET_1 || 'subnet-xxxxxxxx', // us-east-1a
      process.env.AWS_SUBNET_2 || 'subnet-yyyyyyyy', // us-east-1b
    ],
    subnetGroupName: 'genofx-rds-subnet-group',
  },
  
  // RDS Instance Configuration
  instance: {
    identifier: 'genofx-production',
    engine: 'mysql',
    engineVersion: '8.0.35',
    instanceClass: 'db.t3.micro', // Adjust based on load
    allocatedStorage: 20, // GB
    maxAllocatedStorage: 100, // GB (auto-scaling)
    storageType: 'gp3', // General Purpose SSD v3
    storageEncrypted: true,
    
    // Database Configuration
    databaseName: 'genofx',
    masterUsername: 'admin',
    port: 3306,
    
    // Backup Configuration
    backupRetentionPeriod: 7, // days
    preferredBackupWindow: '03:00-04:00', // UTC
    preferredMaintenanceWindow: 'sun:04:00-sun:05:00', // UTC
    
    // High Availability
    multiAZ: false, // Set to true for production HA
    
    // Performance
    performanceInsightsEnabled: true,
    performanceInsightsRetentionPeriod: 7, // days
    
    // Monitoring
    enableCloudwatchLogsExports: ['error', 'general', 'slowquery'],
    monitoringInterval: 60, // seconds
    
    // Security
    deletionProtection: true, // Prevent accidental deletion
    publiclyAccessible: false,
    
    // Parameters
    parameterGroupName: 'genofx-mysql-params',
  },
  
  // Parameter Group Settings
  parameterGroup: {
    name: 'genofx-mysql-params',
    family: 'mysql8.0',
    parameters: {
      // Connection settings
      max_connections: 100,
      wait_timeout: 28800, // 8 hours
      interactive_timeout: 28800, // 8 hours
      
      // Performance tuning
      innodb_buffer_pool_size: '{DBInstanceClassMemory*3/4}', // 75% of RAM
      innodb_log_file_size: 134217728, // 128MB
      
      // Character set
      character_set_server: 'utf8mb4',
      collation_server: 'utf8mb4_unicode_ci',
      
      // Binary logging
      binlog_format: 'ROW',
      
      // Slow query log
      slow_query_log: 1,
      long_query_time: 2, // seconds
      log_queries_not_using_indexes: 1,
      
      // General log (disable in production)
      general_log: 0,
      
      // SSL
      require_secure_transport: 'ON',
    },
  },
};

// CloudFormation Template (for automated deployment)
export const RDS_CLOUDFORMATION_TEMPLATE = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description: 'GenOfX RDS MySQL Instance with Security Groups',
  
  Parameters: {
    VpcId: {
      Type: 'AWS::EC2::VPC::Id',
      Description: 'VPC ID for RDS instance',
    },
    SubnetIds: {
      Type: 'List<AWS::EC2::Subnet::Id>',
      Description: 'Subnet IDs for RDS subnet group',
    },
    MasterPassword: {
      Type: 'String',
      NoEcho: true,
      Description: 'Master password for RDS instance',
      MinLength: 8,
    },
  },
  
  Resources: {
    RDSSecurityGroup: {
      Type: 'AWS::EC2::SecurityGroup',
      Properties: {
        GroupName: RDS_SECURITY_CONFIG.groupName,
        GroupDescription: RDS_SECURITY_CONFIG.description,
        VpcId: { Ref: 'VpcId' },
        SecurityGroupIngress: [
          {
            IpProtocol: 'tcp',
            FromPort: 3306,
            ToPort: 3306,
            SourceSecurityGroupId: { Ref: 'BackendSecurityGroup' },
          },
        ],
        Tags: [
          { Key: 'Name', Value: RDS_SECURITY_CONFIG.groupName },
          { Key: 'Environment', Value: 'production' },
          { Key: 'Application', Value: 'genofx' },
        ],
      },
    },
    
    RDSSubnetGroup: {
      Type: 'AWS::RDS::DBSubnetGroup',
      Properties: {
        DBSubnetGroupName: RDS_SECURITY_CONFIG.vpc.subnetGroupName,
        DBSubnetGroupDescription: 'Subnet group for GenOfX RDS',
        SubnetIds: { Ref: 'SubnetIds' },
        Tags: [
          { Key: 'Name', Value: RDS_SECURITY_CONFIG.vpc.subnetGroupName },
          { Key: 'Environment', Value: 'production' },
        ],
      },
    },
    
    RDSParameterGroup: {
      Type: 'AWS::RDS::DBParameterGroup',
      Properties: {
        DBParameterGroupName: RDS_SECURITY_CONFIG.parameterGroup.name,
        Description: 'Custom parameter group for GenOfX MySQL',
        Family: RDS_SECURITY_CONFIG.parameterGroup.family,
        Parameters: RDS_SECURITY_CONFIG.parameterGroup.parameters,
      },
    },
    
    RDSInstance: {
      Type: 'AWS::RDS::DBInstance',
      Properties: {
        DBInstanceIdentifier: RDS_SECURITY_CONFIG.instance.identifier,
        Engine: RDS_SECURITY_CONFIG.instance.engine,
        EngineVersion: RDS_SECURITY_CONFIG.instance.engineVersion,
        DBInstanceClass: RDS_SECURITY_CONFIG.instance.instanceClass,
        AllocatedStorage: RDS_SECURITY_CONFIG.instance.allocatedStorage,
        MaxAllocatedStorage: RDS_SECURITY_CONFIG.instance.maxAllocatedStorage,
        StorageType: RDS_SECURITY_CONFIG.instance.storageType,
        StorageEncrypted: RDS_SECURITY_CONFIG.instance.storageEncrypted,
        DBName: RDS_SECURITY_CONFIG.instance.databaseName,
        MasterUsername: RDS_SECURITY_CONFIG.instance.masterUsername,
        MasterUserPassword: { Ref: 'MasterPassword' },
        Port: RDS_SECURITY_CONFIG.instance.port,
        VPCSecurityGroups: [{ Ref: 'RDSSecurityGroup' }],
        DBSubnetGroupName: { Ref: 'RDSSubnetGroup' },
        DBParameterGroupName: { Ref: 'RDSParameterGroup' },
        BackupRetentionPeriod: RDS_SECURITY_CONFIG.instance.backupRetentionPeriod,
        PreferredBackupWindow: RDS_SECURITY_CONFIG.instance.preferredBackupWindow,
        PreferredMaintenanceWindow: RDS_SECURITY_CONFIG.instance.preferredMaintenanceWindow,
        MultiAZ: RDS_SECURITY_CONFIG.instance.multiAZ,
        PubliclyAccessible: RDS_SECURITY_CONFIG.instance.publiclyAccessible,
        DeletionProtection: RDS_SECURITY_CONFIG.instance.deletionProtection,
        EnablePerformanceInsights: RDS_SECURITY_CONFIG.instance.performanceInsightsEnabled,
        PerformanceInsightsRetentionPeriod: RDS_SECURITY_CONFIG.instance.performanceInsightsRetentionPeriod,
        EnableCloudwatchLogsExports: RDS_SECURITY_CONFIG.instance.enableCloudwatchLogsExports,
        MonitoringInterval: RDS_SECURITY_CONFIG.instance.monitoringInterval,
        Tags: [
          { Key: 'Name', Value: RDS_SECURITY_CONFIG.instance.identifier },
          { Key: 'Environment', Value: 'production' },
          { Key: 'Application', Value: 'genofx' },
        ],
      },
      DeletionPolicy: 'Snapshot',
    },
  },
  
  Outputs: {
    RDSEndpoint: {
      Description: 'RDS instance endpoint',
      Value: { 'Fn::GetAtt': ['RDSInstance', 'Endpoint.Address'] },
      Export: { Name: 'GenOfX-RDS-Endpoint' },
    },
    RDSPort: {
      Description: 'RDS instance port',
      Value: { 'Fn::GetAtt': ['RDSInstance', 'Endpoint.Port'] },
      Export: { Name: 'GenOfX-RDS-Port' },
    },
  },
};

// Export deployment script
export function generateDeploymentScript(): string {
  return `#!/bin/bash
# RDS Deployment Script for GenOfX
# Sprint C: Infrastructure Improvements

set -e

echo "🚀 Deploying RDS infrastructure..."

# Variables
STACK_NAME="genofx-rds-stack"
TEMPLATE_FILE="rds-cloudformation.yaml"
REGION="us-east-1"

# Create CloudFormation stack
aws cloudformation create-stack \\
  --stack-name $STACK_NAME \\
  --template-body file://$TEMPLATE_FILE \\
  --parameters \\
    ParameterKey=VpcId,ParameterValue=$VPC_ID \\
    ParameterKey=SubnetIds,ParameterValue="$SUBNET_ID_1,$SUBNET_ID_2" \\
    ParameterKey=MasterPassword,ParameterValue=$RDS_MASTER_PASSWORD \\
  --region $REGION \\
  --tags \\
    Key=Environment,Value=production \\
    Key=Application,Value=genofx

echo "⏳ Waiting for stack creation..."
aws cloudformation wait stack-create-complete \\
  --stack-name $STACK_NAME \\
  --region $REGION

echo "✅ RDS infrastructure deployed successfully!"

# Get outputs
RDS_ENDPOINT=$(aws cloudformation describe-stacks \\
  --stack-name $STACK_NAME \\
  --query 'Stacks[0].Outputs[?OutputKey==\`RDSEndpoint\`].OutputValue' \\
  --output text \\
  --region $REGION)

echo "📝 RDS Endpoint: $RDS_ENDPOINT"
echo "📝 Add this to your .env file:"
echo "DB_HOST=$RDS_ENDPOINT"
echo "DB_PORT=3306"
echo "DB_USER=admin"
echo "DB_PASSWORD=<your-master-password>"
echo "DB_NAME=genofx"
echo "DB_SSL=true"
`;
}

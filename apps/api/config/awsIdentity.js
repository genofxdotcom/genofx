/**
 * The AWS account id is configuration, not code. Set AWS_ACCOUNT_ID in the environment (or the secret store).
 * It is used to build ARNs and ECR image names.
 */
const ACCOUNT_ID = process.env.AWS_ACCOUNT_ID || '';

module.exports = { ACCOUNT_ID };

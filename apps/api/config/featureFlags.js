// Backend: Feature flags configuration
module.exports = {
  // Icon Upload System
  ICON_UPLOAD_ENABLED: process.env.ICON_UPLOAD_ENABLED === 'true' || true,
  ICON_UPLOAD_SDK_ONLY: process.env.ICON_UPLOAD_SDK_ONLY === 'true' || true,
  ICON_VARIANTS_ENABLED: process.env.ICON_VARIANTS_ENABLED === 'true' || false, // Gradual rollout for Lambda

  // Manual Apps in App Store
  MANUAL_APPS_IN_STORE: process.env.MANUAL_APPS_IN_STORE === 'true' || true,
  MANUAL_APPS_INSTALL_DISABLED: process.env.MANUAL_APPS_INSTALL_DISABLED === 'true' || true,

  // SDK Helpers
  SDK_ICON_UPLOAD_HELPER: process.env.SDK_ICON_UPLOAD_HELPER === 'true' || true,

  // Debug
  DEBUG_ICON_SYSTEM: process.env.DEBUG_ICON_SYSTEM === 'true' || false,
};

function isFeatureEnabled(flagName) {
  return module.exports[flagName] ?? false;
}

module.exports.isFeatureEnabled = isFeatureEnabled;

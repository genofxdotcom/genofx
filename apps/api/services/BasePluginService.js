/**
 * BasePluginService (Minimal Stub)
 * 
 * The full plugin system was removed in Cloud OS Phase 3.
 * This stub remains because DataFlowService extends it.
 * Only the minimal interface needed by DataFlowService is preserved.
 */
class BasePluginService {
  constructor(serviceName) {
    this.serviceName = serviceName;
  }

  async initialize() {
    // No-op stub
  }

  async shutdown() {
    // No-op stub
  }
}

module.exports = BasePluginService;

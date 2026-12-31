/**
 * tableInitService.js — STUB (legacy data store removed)
 * legacy data store table creation is no longer needed. All data is in RDS PostgreSQL.
 */
exports.initializeTables = async () => {
    console.log('[TableInit] legacy data store removed — RDS tables managed via SQL migrations');
    return { success: true };
};
exports.checkTablesExist = async () => ({ exists: true });
exports.ensureTable    = async () => ({ success: true });
exports.waitForTable   = async () => ({ success: true });

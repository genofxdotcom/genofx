/** dynamoService.js — STUB
 * legacy data store has been removed from this project. All callers must be migrated to RDS.
 * This stub returns safe empty responses so the server doesn't crash during migration.
 */
let _warned = false;
function stub(name) {
  return async (...args) => {
    if (!_warned) {
      console.warn('[dynamoService] legacy data store removed — all calls return empty results');
      _warned = true;
    }
    return { Items: [], Count: 0, Item: null };
  };
}

module.exports = {
  put:    stub('put'),
  get:    stub('get'),
  query:  stub('query'),
  scan:   stub('scan'),
  update: stub('update'),
  delete: stub('delete'),
  batchWrite: stub('batchWrite'),
};

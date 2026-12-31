// Redis Cluster — delegates to RedisService (single-instance Valkey)
// For a single Valkey server, all operations go through RedisService.
// When scaling to a cluster, swap this to use ioredis Cluster directly.

const RedisService = require('./RedisService');

async function initializeCluster() { return RedisService.connect(); }
function getClusterClient() { return RedisService.getClient(); }

async function set(key, value, ttl) {
  const client = RedisService.getClient();
  if (!client) return 'OK';
  if (ttl) return client.setex(key, ttl, typeof value === 'string' ? value : JSON.stringify(value));
  return client.set(key, typeof value === 'string' ? value : JSON.stringify(value));
}
async function get(key) {
  const client = RedisService.getClient();
  if (!client) return null;
  return client.get(key);
}
async function incr(key) {
  const client = RedisService.getClient();
  return client ? client.incr(key) : 0;
}
async function incrby(key, n) {
  const client = RedisService.getClient();
  return client ? client.incrby(key, n) : 0;
}
async function expire(key, ttl) {
  const client = RedisService.getClient();
  return client ? client.expire(key, ttl) : 0;
}
async function del(...keys) {
  const client = RedisService.getClient();
  return client ? client.del(...keys) : 0;
}
async function mget(keys) {
  const client = RedisService.getClient();
  return client ? client.mget(...keys) : keys.map(() => null);
}
async function mset(...args) {
  const client = RedisService.getClient();
  return client ? client.mset(...args) : 'OK';
}
async function hset(key, field, value) {
  const client = RedisService.getClient();
  return client ? client.hset(key, field, value) : 0;
}
async function hget(key, field) {
  const client = RedisService.getClient();
  return client ? client.hget(key, field) : null;
}
async function hgetall(key) {
  const client = RedisService.getClient();
  return client ? client.hgetall(key) : {};
}
async function hincrby(key, field, n) {
  const client = RedisService.getClient();
  return client ? client.hincrby(key, field, n) : 0;
}
async function lpush(key, ...vals) {
  const client = RedisService.getClient();
  return client ? client.lpush(key, ...vals) : 0;
}
async function rpush(key, ...vals) {
  const client = RedisService.getClient();
  return client ? client.rpush(key, ...vals) : 0;
}
async function lrange(key, start, stop) {
  const client = RedisService.getClient();
  return client ? client.lrange(key, start, stop) : [];
}
async function zadd(key, ...args) {
  const client = RedisService.getClient();
  return client ? client.zadd(key, ...args) : 0;
}
async function zrange(key, start, stop) {
  const client = RedisService.getClient();
  return client ? client.zrange(key, start, stop) : [];
}
async function zcard(key) {
  const client = RedisService.getClient();
  return client ? client.zcard(key) : 0;
}
async function subscribe(channel, cb) {
  return RedisService.subscribe(channel, cb);
}
async function publish(channel, msg) {
  return RedisService.publish(channel, msg);
}
async function checkClusterHealth() {
  if (!RedisService.connected) {
    return { status: 'disconnected', message: 'Valkey not connected' };
  }
  try {
    const pong = await RedisService.getClient().ping();
    return { status: 'ok', message: pong };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}
async function shutdown() { return RedisService.disconnect(); }
async function executeWithFailover(fn) {
  const client = RedisService.getClient();
  return client ? fn(client) : null;
}

module.exports = {
  initializeCluster,
  getClusterClient,
  set,
  get,
  incr,
  incrby,
  expire,
  del,
  mget,
  mset,
  hset,
  hget,
  hgetall,
  hincrby,
  lpush,
  rpush,
  lrange,
  zadd,
  zrange,
  zcard,
  subscribe,
  publish,
  checkClusterHealth,
  shutdown,
  executeWithFailover
};

const CLUSTER_CONFIG = {
  development: {
    nodes: [
      { host: '127.0.0.1', port: 7000 },
      { host: '127.0.0.1', port: 7001 },
      { host: '127.0.0.1', port: 7002 }
    ],
    options: {
      redisOptions: {
        password: process.env.REDIS_PASSWORD
      },
      enableReadyCheck: true,
      maxRetriesPerRequest: 3
    }
  },
  production: {
    nodes: process.env.REDIS_CLUSTER_NODES 
      ? process.env.REDIS_CLUSTER_NODES.split(',').map(node => {
          const [host, port] = node.split(':');
          return { host, port: parseInt(port, 10) };
        })
      : [
          { host: process.env.REDIS_HOST || 'redis-node-1', port: 6379 },
          { host: process.env.REDIS_HOST_2 || 'redis-node-2', port: 6379 },
          { host: process.env.REDIS_HOST_3 || 'redis-node-3', port: 6379 }
        ],
    options: {
      redisOptions: {
        password: process.env.REDIS_PASSWORD,
        tls: process.env.REDIS_TLS === 'true' ? {} : undefined
      },
      enableReadyCheck: true,
      maxRetriesPerRequest: 3,
      retryDelayOnFailover: 100,
      retryDelayOnClusterDown: 300,
      slotsRefreshTimeout: 10000,
      enableOfflineQueue: true
    }
  }
};

/**
 * Singleton cluster client
 */
let clusterClient = null;
let isClusterMode = false;

/**
 * Initialize Redis cluster
 */
function initializeCluster() {
  if (clusterClient) {
    return clusterClient;
  }

  const env = process.env.NODE_ENV || 'development';
  const useCluster = process.env.REDIS_CLUSTER_MODE === 'true';
  
  if (!useCluster) {
    // Fallback to single Redis instance
    isClusterMode = false;
    clusterClient = new Redis({
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD,
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      enableReadyCheck: true,
      maxRetriesPerRequest: 3
    });

    console.log('✓ Redis single-instance client initialized');
  } else {
    // Cluster mode
    isClusterMode = true;
    const config = CLUSTER_CONFIG[env] || CLUSTER_CONFIG.development;
    
    clusterClient = new Redis.Cluster(config.nodes, config.options);

    // Cluster event handlers
    clusterClient.on('ready', () => {
      console.log('✓ Redis cluster connected and ready');
    });

    clusterClient.on('error', (err) => {
      console.error('Redis cluster error:', err);
    });

    clusterClient.on('node error', (err, address) => {
      console.error(`Redis node error (${address}):`, err);
    });

    clusterClient.on('+node', (node) => {
      console.log('✓ New Redis node added:', node.options.host + ':' + node.options.port);
    });

    clusterClient.on('-node', (node) => {
      console.warn('⚠ Redis node removed:', node.options.host + ':' + node.options.port);
    });

    console.log(`✓ Redis cluster initialized with ${config.nodes.length} nodes`);
  }

  return clusterClient;
}

/**
 * Get cluster client (initialize if needed)
 */
function getClusterClient() {
  if (!clusterClient) {
    return initializeCluster();
  }
  return clusterClient;
}

/**
 * Execute command with automatic failover
 */
async function executeWithFailover(command, args, maxRetries = 3) {
  const client = getClusterClient();
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await client[command](...args);
      return result;
    } catch (error) {
      lastError = error;
      
      if (error.message.includes('CLUSTERDOWN') || error.message.includes('MOVED')) {
        console.warn(`Cluster failover attempt ${attempt}/${maxRetries}`);
        await sleep(attempt * 100);
        continue;
      }
      
      throw error;
    }
  }

  throw new Error(`Redis command failed after ${maxRetries} retries: ${lastError.message}`);
}

/**
 * Set value with replication
 */
async function set(key, value, expirySeconds = null) {
  const args = [key, value];
  if (expirySeconds) {
    args.push('EX', expirySeconds);
  }
  return executeWithFailover('set', args);
}

/**
 * Get value with failover
 */
async function get(key) {
  return executeWithFailover('get', [key]);
}

/**
 * Increment with failover
 */
async function incr(key) {
  return executeWithFailover('incr', [key]);
}

/**
 * Increment by amount
 */
async function incrby(key, amount) {
  return executeWithFailover('incrby', [key, amount]);
}

/**
 * Set expiry on key
 */
async function expire(key, seconds) {
  return executeWithFailover('expire', [key, seconds]);
}

/**
 * Delete key
 */
async function del(key) {
  return executeWithFailover('del', [key]);
}

/**
 * Get multiple keys (pipeline for efficiency)
 */
async function mget(keys) {
  const client = getClusterClient();
  
  if (isClusterMode) {
    // In cluster mode, keys might be on different nodes
    // Use pipeline for same-slot keys, or fetch individually
    const results = await Promise.all(keys.map(key => get(key)));
    return results;
  } else {
    return client.mget(...keys);
  }
}

/**
 * Set multiple keys (pipeline)
 */
async function mset(keyValuePairs) {
  const client = getClusterClient();
  
  if (isClusterMode) {
    // In cluster mode, set each key individually
    const promises = [];
    for (let i = 0; i < keyValuePairs.length; i += 2) {
      promises.push(set(keyValuePairs[i], keyValuePairs[i + 1]));
    }
    await Promise.all(promises);
    return 'OK';
  } else {
    return client.mset(...keyValuePairs);
  }
}

/**
 * Hash operations
 */
async function hset(key, field, value) {
  return executeWithFailover('hset', [key, field, value]);
}

async function hget(key, field) {
  return executeWithFailover('hget', [key, field]);
}

async function hgetall(key) {
  return executeWithFailover('hgetall', [key]);
}

async function hincrby(key, field, amount) {
  return executeWithFailover('hincrby', [key, field, amount]);
}

/**
 * List operations
 */
async function lpush(key, ...values) {
  return executeWithFailover('lpush', [key, ...values]);
}

async function rpush(key, ...values) {
  return executeWithFailover('rpush', [key, ...values]);
}

async function lrange(key, start, stop) {
  return executeWithFailover('lrange', [key, start, stop]);
}

/**
 * Sorted set operations
 */
async function zadd(key, score, member) {
  return executeWithFailover('zadd', [key, score, member]);
}

async function zrange(key, start, stop, withScores = false) {
  const args = [key, start, stop];
  if (withScores) args.push('WITHSCORES');
  return executeWithFailover('zrange', args);
}

async function zcard(key) {
  return executeWithFailover('zcard', [key]);
}

/**
 * Pub/Sub operations
 */
function subscribe(channel, callback) {
  const client = getClusterClient();
  
  // Create dedicated subscriber (Redis requires separate connection for pub/sub)
  const subscriber = client.duplicate();
  
  subscriber.subscribe(channel, (err) => {
    if (err) {
      console.error('Subscribe error:', err);
    }
  });

  subscriber.on('message', (ch, message) => {
    if (ch === channel) {
      callback(message);
    }
  });

  return subscriber;
}

function publish(channel, message) {
  const client = getClusterClient();
  return client.publish(channel, message);
}

/**
 * Cluster health check
 */
async function checkClusterHealth() {
  const client = getClusterClient();
  
  try {
    if (isClusterMode) {
      const clusterInfo = await client.cluster('INFO');
      const clusterNodes = await client.cluster('NODES');
      
      return {
        healthy: clusterInfo.includes('cluster_state:ok'),
        info: clusterInfo,
        nodes: clusterNodes.split('\n').filter(Boolean).length,
        mode: 'cluster'
      };
    } else {
      const ping = await client.ping();
      const info = await client.info();
      
      return {
        healthy: ping === 'PONG',
        info: info,
        nodes: 1,
        mode: 'standalone'
      };
    }
  } catch (error) {
    return {
      healthy: false,
      error: error.message,
      mode: isClusterMode ? 'cluster' : 'standalone'
    };
  }
}

/**
 * Graceful shutdown
 */
async function shutdown() {
  if (clusterClient) {
    console.log('Closing Redis cluster connection...');
    await clusterClient.quit();
    clusterClient = null;
    console.log('✓ Redis connection closed');
  }
}

/**
 * Utility: sleep
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Graceful shutdown on process exit
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = {
  initializeCluster,
  getClusterClient,
  set,
  get,
  incr,
  incrby,
  expire,
  del,
  mget,
  mset,
  hset,
  hget,
  hgetall,
  hincrby,
  lpush,
  rpush,
  lrange,
  zadd,
  zrange,
  zcard,
  subscribe,
  publish,
  checkClusterHealth,
  shutdown,
  executeWithFailover
};

const path = require('path');
const dotenv = require('dotenv');

function parseCsv(v) {
  return (v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function loadConfig() {
  const envFile = process.env.ENV_FILE || path.join(process.cwd(), 'env', '.env.pi_1');
  dotenv.config({ path: envFile });

  const port = Number(process.env.PORT);
  const currentNodeUrl = process.env.CURRENT_NODE_URL;

  if (!port) throw new Error('PORT missing');
  if (!currentNodeUrl) throw new Error('CURRENT_NODE_URL missing');

  return {
    port,
    currentNodeUrl,
    peers: parseCsv(process.env.PEERS),
    nodeUrls: parseCsv(process.env.NODE_URLS),

    autoMining: process.env.AUTO_MINING === '1',
    miningIntervalMs: Number(process.env.MINING_INTERVAL_MS || 7000),

    powTargetBlockTimeMs: Number(process.env.POW_TARGET_BLOCK_TIME_MS || 15000),

    autoConsensus: process.env.AUTO_CONSENSUS === '1',
    autoConsensusIntervalMs: Number(process.env.AUTO_CONSENSUS_INTERVAL_MS || 30000),

    nodeName: process.env.NODE_NAME || '',
  };
}

module.exports = { loadConfig };

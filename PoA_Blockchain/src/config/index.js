const path = require('path');
const dotenv = require('dotenv');

const urlUtils = require('../utils/url');

function parseCsv(s) {
  return (s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function normalizeHex(s) {
  return (s || '').trim().toLowerCase().replace(/^0x/, '');
}

function loadConfig() {
  const envFile = process.env.ENV_FILE || path.join(process.cwd(), 'env', '.env.pi_1');
  dotenv.config({ path: envFile });

  const port = Number(process.env.PORT);
  const currentNodeUrl = urlUtils.normalizeUrl(process.env.CURRENT_NODE_URL);

  if (!port) throw new Error('PORT missing');
  if (!currentNodeUrl) throw new Error('CURRENT_NODE_URL missing');

  const validatorId = normalizeHex(process.env.VALIDATOR_ID || '');
  const validatorPrivKey = normalizeHex(process.env.VALIDATOR_PRIVKEY || '');
  const validatorSet = parseCsv(process.env.VALIDATOR_SET).map(normalizeHex);

  return {
    port,
    currentNodeUrl,
    peers: parseCsv(process.env.PEERS).map(urlUtils.normalizeUrl).filter(Boolean),
    nodeUrls: parseCsv(process.env.NODE_URLS).map(urlUtils.normalizeUrl).filter(Boolean),

    validatorId,
    validatorPrivKey,
    validatorSet,
    blockPeriodMs: Number(process.env.BLOCK_PERIOD_MS || 3000),
    proposeTimeoutMs: Number(process.env.PROPOSE_TIMEOUT_MS || 6000),

    rrPropose: process.env.RR_PROPOSE === '1',
    proposeIntervalMs: Number(process.env.PROPOSE_INTERVAL_MS || 1000),

    autoConsensus: process.env.AUTO_CONSENSUS === '1',
    autoConsensusIntervalMs: Number(process.env.AUTO_CONSENSUS_INTERVAL_MS || 20000),

    poaSigRequired: process.env.POA_SIG_REQUIRED === '1',

    nodeName: process.env.NODE_NAME || '',
  };
}

module.exports = { loadConfig };

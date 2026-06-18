const Blockchain = require('../../lib/blockchain');
const { createHttpClient } = require('../services/httpClient');
const { createNetworkHelperService } = require('../services/network.helper.service');

function createContext(config) {
  const blockchain = new Blockchain(config.currentNodeUrl);
  const http = createHttpClient();

  const loggerPrefix = config.nodeName ? `[${config.nodeName}]` : `[${config.port}]`;
  const logger = {
    info: (...args) => console.log(loggerPrefix, ...args),
    warn: (...args) => console.warn(loggerPrefix, ...args),
    error: (...args) => console.error(loggerPrefix, ...args),
  };

  const networkHelper = createNetworkHelperService({ config, blockchain, http });

  const rawTargetBlockTimeMs = Number(config.powTargetBlockTimeMs);
  if (Number.isFinite(rawTargetBlockTimeMs) && rawTargetBlockTimeMs > 0) {
    blockchain.targetBlockTimeMs = rawTargetBlockTimeMs;
  }

  return {
    config,
    blockchain,
    http,
    networkHelper,
    loggerPrefix,
    logger,
    rawTargetBlockTimeMs,
  };
}

module.exports = { createContext };

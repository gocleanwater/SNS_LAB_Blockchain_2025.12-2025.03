const Blockchain = require('../../lib/blockchain');
const { createHttpClient } = require('../services/httpClient');
const { createNetworkHelperService } = require('../services/network.helper.service');
const { createBlockchainCoreService } = require('../services/blockchain.core.service');

function createContext(config) {
  const blockchain = new Blockchain(config.currentNodeUrl);
  const http = createHttpClient();

  const loggerPrefix = config.nodeName ? `[${config.nodeName}]` : `[${config.port}]`;
  const logger = {
    info: (...args) => console.log(loggerPrefix, ...args),
    warn: (...args) => console.warn(loggerPrefix, ...args),
    error: (...args) => console.error(loggerPrefix, ...args),
  };

  const base = { config, blockchain, http, logger, loggerPrefix };
  const networkHelper = createNetworkHelperService(base);
  const coreService = createBlockchainCoreService({ ...base, networkHelper });

  return { ...base, networkHelper, coreService };
}

module.exports = { createContext };

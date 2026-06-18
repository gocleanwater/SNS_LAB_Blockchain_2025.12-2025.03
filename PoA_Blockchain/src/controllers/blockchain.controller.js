function createBlockchainController(context) {
  const { coreService, blockchain } = context;
  let consensusRunning = false;

  return {
    getBlockchain: (req, res) => res.send(blockchain),

    transactionBroadcast: async (req, res) => {
      const out = await coreService.createAndBroadcastTransaction(req.body);
      res.json(out);
    },

    transactionReceive: (req, res) => {
      res.json(coreService.receiveTransaction(req.body));
    },

    propose: async (req, res) => {
      const out = await coreService.proposeAndBroadcastBlock();
      res.json(out);
    },

    receiveNewBlock: (req, res) => {
      if (!req.body || !req.body.newBlock) {
        return res.status(400).json({ ok: false, error: 'newBlock is required' });
      }
      res.json(coreService.receiveNewBlock(req.body.newBlock));
    },

    registerAndBroadcastNode: async (req, res) => {
      const out = await coreService.registerAndBroadcastNode(req.body.newNodeUrl);
      res.json(out);
    },

    registerNode: (req, res) => {
      res.json(coreService.registerNode(req.body.newNodeUrl));
    },

    registerNodesBulk: (req, res) => {
      res.json(coreService.registerNodesBulk(req.body.allNetworkNodes));
    },

    consensus: async (req, res) => {
      if (consensusRunning) {
        return res.status(429).json({ ok: false, note: 'Consensus already running' });
      }

      consensusRunning = true;
      try {
        const out = await coreService.runConsensus();
        res.json(out);
      } finally {
        consensusRunning = false;
      }
    },
  };
}

module.exports = { createBlockchainController };

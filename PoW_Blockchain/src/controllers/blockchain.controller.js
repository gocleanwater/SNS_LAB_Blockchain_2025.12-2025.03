function createBlockchainController(context) {
  const { coreService, blockchain } = context;

  return {
    getBlockchain: (req, res) => res.send(blockchain),

    transactionBroadcast: async (req, res) => {
      const out = await coreService.createAndBroadcastTransaction(req.body);
      res.json(out);
    },

    transactionReceive: (req, res) => {
      res.json(coreService.receiveTransaction(req.body));
    },

    mine: async (req, res) => {
      const out = await coreService.mineAndBroadcastBlock();
      res.json(out);
    },

    receiveNewBlock: async (req, res) => {
      const out = await coreService.receiveNewBlock(req.body.newBlock);
      res.json(out);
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
      const out = await coreService.runConsensus();
      res.json(out);
    },
  };
}

module.exports = { createBlockchainController };

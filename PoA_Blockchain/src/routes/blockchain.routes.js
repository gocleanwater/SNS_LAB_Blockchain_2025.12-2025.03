const express = require('express');
const { asyncHandler } = require('../middlewares/asyncHandler');

function createBlockchainRouter(controller) {
  const router = express.Router();

  router.get('/blockchain', controller.getBlockchain);

  router.post('/transaction/broadcast', asyncHandler(controller.transactionBroadcast));
  router.post('/transaction', controller.transactionReceive);

  router.get('/propose', asyncHandler(controller.propose));
  router.post('/receive-new-block', controller.receiveNewBlock);

  router.post('/register-and-broadcast-node', asyncHandler(controller.registerAndBroadcastNode));
  router.post('/register-node', controller.registerNode);
  router.post('/register-nodes-bulk', controller.registerNodesBulk);

  router.get('/consensus', asyncHandler(controller.consensus));

  return router;
}

module.exports = { createBlockchainRouter };

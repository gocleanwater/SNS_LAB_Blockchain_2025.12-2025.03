const express = require('express');
const { asyncHandler } = require('../middlewares/asyncHandler');

function createBlockchainRouter(controller) {
  const router = express.Router();

  router.get('/blockchain', controller.getBlockchain);

  router.post('/transaction/broadcast', asyncHandler(controller.transactionBroadcast));
  router.post('/transaction', controller.transactionReceive);

  router.get('/mine', asyncHandler(controller.mine));
  router.post('/receive-new-block', asyncHandler(controller.receiveNewBlock));

  router.post('/register-and-broadcast-node', asyncHandler(controller.registerAndBroadcastNode));
  router.post('/register-node', controller.registerNode);
  router.post('/register-nodes-bulk', controller.registerNodesBulk);

  router.get('/consensus', asyncHandler(controller.consensus));

  return router;
}

module.exports = { createBlockchainRouter };

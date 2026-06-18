const express = require('express');
const { asyncHandler } = require('../middlewares/asyncHandler');

function createUiRouter(ui) {
  const router = express.Router();

  router.get('/', ui.homePage);

  router.get('/status', asyncHandler(ui.statusPage));
  router.get('/api/status', asyncHandler(ui.statusApi));
  router.post('/api/consensus', asyncHandler(ui.consensusButtonApi));

  router.get('/blockList', ui.blockListPage);
  router.get('/api/blocks', ui.blocksApi);

  router.get('/transactionList', ui.transactionListPage);
  router.get('/api/transactions', ui.transactionsApi);

  router.get('/avg', ui.avgPage);
  router.get('/api/avg', ui.avgApi);

  return router;
}

module.exports = { createUiRouter };

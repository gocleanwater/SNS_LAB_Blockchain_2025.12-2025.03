const express = require('express');
const path = require('path');

const { createUiService } = require('./services/ui.service');
const { createBlockchainCoreService } = require('./services/blockchain.core.service');

const { createBlockchainController } = require('./controllers/blockchain.controller');
const { createBlockchainRouter } = require('./routes/blockchain.routes');
const { createUiController } = require('./controllers/ui.controller');
const { createUiRouter } = require('./routes/ui.routes');

const { notFound } = require('./middlewares/notFound');
const { errorHandler } = require('./middlewares/errorHandler');

const { createDebugController } = require('./controllers/debug.controller');
const { createDebugRouter } = require('./routes/debug.routes');

function createApp(context) {
  const { blockchain } = context;

  const uiService = createUiService(context);
  const coreService = createBlockchainCoreService(context);

  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '.', 'views'));

  // controller/router 조립 (blockchain / ui)
  const blockchainController = createBlockchainController({ blockchain, coreService });
  app.use(createBlockchainRouter(blockchainController));

  const uiController = createUiController({ ...context, uiService });
  app.use('/', createUiRouter(uiController));

  const debugController = createDebugController({ blockchain });
  app.use(createDebugRouter(debugController));

  app.use(notFound);
  app.use(errorHandler);

  return { app };
}

module.exports = { createApp };

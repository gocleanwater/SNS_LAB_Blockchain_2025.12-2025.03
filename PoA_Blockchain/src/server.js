const { loadConfig } = require('./config');
const { createContext } = require('./context/createContext');
const { createApp } = require('./app');

const bootstrapPeersJob = require('./jobs/bootstrapPeers.job');
const roundRobinProposeJob = require('./jobs/roundRobinPropose.job');
const autoConsensusJob = require('./jobs/autoConsensus.job');

process.on('unhandledRejection', (reason) => console.error('[unhandledRejection]', reason));
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));

async function main() {
  const config = loadConfig(); // (2) 설정 단일화
  const context = createContext(config); // (3) 의존성 묶기
  const { app } = createApp(context); // (1) app 조립

  app.listen(config.port, '0.0.0.0', async () => {
    console.log(`${context.loggerPrefix} listening on ${config.port}`);
    try {
      await bootstrapPeersJob(context);
    } catch (e) {
      console.error('[bootstrapPeers] failed', e?.message || e);
    }

    roundRobinProposeJob(context).start();
    autoConsensusJob(context);
  });
}

main().catch((e) => {
  console.error('[FATAL]', e);
  process.exit(1);
});

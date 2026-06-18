module.exports = function autoConsensusJob(context) {
  const { config, logger, networkHelper } = context;

  if (!config.autoConsensus) {
    logger?.info?.('[AUTO_CONSENSUS] OFF');
    return { stop() {} };
  }

  const targets = (config.nodeUrls || []).filter((u) => u && u !== config.currentNodeUrl);
  if (!targets.length) {
    logger?.warn?.('[AUTO_CONSENSUS] nodeUrls empty');
    return { stop() {} };
  }

  let running = false;

  const timer = setInterval(async () => {
    if (running) return;
    running = true;

    try {
      const { results } = await networkHelper.broadcastGetSettled(
        '/consensus',
        { timeout: 10000 },
        targets
      );

      const okCount = results.filter((x) => x.ok).length;
      logger?.info?.(`[AUTO_CONSENSUS] ${okCount}/${results.length} ok`);
    } catch (e) {
      logger?.warn?.('[AUTO_CONSENSUS] failed', e.message);
    } finally {
      running = false;
    }
  }, config.autoConsensusIntervalMs);

  logger?.info?.(`[AUTO_CONSENSUS] ON interval=${config.autoConsensusIntervalMs}ms`);

  return {
    stop() {
      clearInterval(timer);
    },
  };
};

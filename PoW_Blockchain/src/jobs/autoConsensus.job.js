module.exports = function autoConsensusJob(context) {
  const { config, logger, networkHelper } = context;

  if (!config.autoConsensus) {
    logger?.info?.('[AUTO_CONSENSUS] OFF');
    return { stop() {} };
  }

  const targets = (config.nodeUrls || []).slice();
  if (!targets.length) {
    logger?.warn?.('[AUTO_CONSENSUS] nodeUrls empty');
    return { stop() {} };
  }

  let running = false;

  const rawIntervalMs = Number(config.autoConsensusIntervalMs);
  const intervalMs = Number.isFinite(rawIntervalMs) && rawIntervalMs > 0 ? rawIntervalMs : 30000;
  const safeIntervalMs = Math.max(250, intervalMs);

  const timer = setInterval(async () => {
    if (running) return;
    running = true;

    try {
      const { results } = await networkHelper.broadcastGetSettled(
        '/consensus',
        { timeout: 10000 },
        targets
      );

      const okCount = results.filter((r) => r.ok).length;
      logger?.info?.(`[AUTO_CONSENSUS] ${okCount}/${results.length} ok`);
    } catch (e) {
      logger?.warn?.('[AUTO_CONSENSUS] failed', e.message);
    } finally {
      running = false;
    }
  }, safeIntervalMs);

  logger?.info?.(`[AUTO_CONSENSUS] ON interval=${safeIntervalMs}ms`);

  return {
    stop() {
      clearInterval(timer);
    },
  };
};

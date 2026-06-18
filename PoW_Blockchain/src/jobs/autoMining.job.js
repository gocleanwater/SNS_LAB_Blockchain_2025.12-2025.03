module.exports = function autoMiningJob(context) {
  const { config, http, blockchain, logger } = context;

  if (!config.autoMining) {
    logger?.info?.('[AUTO_MINE] OFF');
    return { stop() {} };
  }

  const selfUrl = config.currentNodeUrl || blockchain.currentNodeUrl;
  if (!selfUrl) {
    logger?.warn?.('[AUTO_MINE] currentNodeUrl missing');
    return { stop() {} };
  }

  let running = false;

  const rawIntervalMs = Number(config.miningIntervalMs);
  const intervalMs = Number.isFinite(rawIntervalMs) && rawIntervalMs > 0 ? rawIntervalMs : 7000;
  const safeIntervalMs = Math.max(250, intervalMs);

  const timer = setInterval(async () => {
    if (running) return;

    const pendingCount = Array.isArray(blockchain.pendingTransactions)
      ? blockchain.pendingTransactions.length
      : 0;

    if (pendingCount <= 0) return;

    running = true;

    try {
      const res = await http.get(selfUrl + '/mine', { timeout: 0 });
      const ok = res && res.status >= 200 && res.status < 300;

      if (ok) {
        const failedCount = Array.isArray(res.data?.broadcastFailed)
          ? res.data.broadcastFailed.length
          : 0;

        logger?.info?.(`[AUTO_MINE] mined tx=${pendingCount} broadcastFailed=${failedCount}`);
      } else {
        logger?.warn?.(`[AUTO_MINE] failed: status=${res?.status} ${res?.data?.note || 'non-2xx'}`);
      }
    } catch (e) {
      logger?.warn?.(`[AUTO_MINE] failed: ${e.message}`);
    } finally {
      running = false;
    }
  }, safeIntervalMs);

  logger?.info?.(`[AUTO_MINE] ON interval=${safeIntervalMs}ms self=${selfUrl}`);

  return {
    stop() {
      clearInterval(timer);
    },
  };
};

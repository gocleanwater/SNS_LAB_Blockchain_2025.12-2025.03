module.exports = function roundRobinMiningJob(context) {
  const { config, http, logger } = context;

  if (!config.rrMining) {
    logger?.info?.('[RR-MINE] OFF');
    return { stop() {} };
  }

  const nodes = (config.nodeUrls || []).slice();
  if (!nodes.length) {
    logger?.warn?.('[RR-MINE] nodeUrls empty');
    return { stop() {} };
  }

  let rrIndex = 0;
  let running = false;

  const rawIntervalMs = Number(config.miningIntervalMs);
  const intervalMs = Number.isFinite(rawIntervalMs) && rawIntervalMs > 0 ? rawIntervalMs : 7000;
  const safeIntervalMs = Math.max(250, intervalMs);

  const timer = setInterval(async () => {
    if (running) return;
    running = true;

    const target = nodes[rrIndex % nodes.length];
    rrIndex++;

    try {
      const res = await http.get(target + '/mine', { timeout: 15000 });
      const ok = res && res.status >= 200 && res.status < 300;

      if (ok) {
        logger?.info?.(`[RR-MINE] mined at ${target}`);
      } else {
        logger?.warn?.(
          `[RR-MINE] failed at ${target}: status=${res?.status} ${res?.data?.note || 'non-2xx'}`
        );
      }
    } catch (e) {
      logger?.warn?.(`[RR-MINE] failed at ${target}: ${e.message}`);
    } finally {
      running = false;
    }
  }, safeIntervalMs);

  logger?.info?.(`[RR-MINE] ON interval=${safeIntervalMs}ms nodes=${nodes.length}`);

  return {
    stop() {
      clearInterval(timer);
    },
  };
};

module.exports = async function bootstrapPeersJob(context) {
  const { config, blockchain, logger, networkHelper } = context;
  const selfUrl = config.currentNodeUrl || blockchain.currentNodeUrl;

  const targets = (config.peers || []).filter((u) => u && u !== selfUrl);
  if (!targets.length) {
    logger?.info?.('[bootstrapPeers] no targets');
    return { ok: true, attempted: 0, failed: [] };
  }

  const { results } = await networkHelper.broadcastPostSettled(
    '/register-and-broadcast-node',
    { newNodeUrl: selfUrl },
    { timeout: 5000 },
    targets
  );

  const failed = results
    .filter((x) => !x.ok)
    .map((x) => ({ url: x.url, status: x.status, error: x.error || x.data?.note || 'non-2xx' }));

  if (failed.length) logger?.warn?.('[bootstrapPeers] failed', failed);
  else logger?.info?.('[bootstrapPeers] done', targets);

  return { ok: failed.length === 0, attempted: targets.length, failed };
};

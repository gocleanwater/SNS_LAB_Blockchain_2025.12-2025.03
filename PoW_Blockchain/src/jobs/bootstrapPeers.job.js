module.exports = async function bootstrapPeersJob(context) {
  const { config, http, blockchain, logger } = context;
  const selfUrl = config.currentNodeUrl || blockchain.currentNodeUrl;

  const targets = (config.peers || []).filter((u) => u && u !== selfUrl);
  if (!targets.length) {
    logger?.info?.('[bootstrapPeers] no targets');
    return { ok: true, attempted: 0, failed: [] };
  }

  const reqs = targets.map((peerUrl) =>
    http.post(peerUrl + '/register-and-broadcast-node', { newNodeUrl: selfUrl }, { timeout: 5000 })
  );

  const settled = await Promise.allSettled(reqs);

  const failed = settled
    .map((r, i) => ({ r, url: targets[i] }))
    .map((x) => {
      if (x.r.status === 'fulfilled') {
        const res = x.r.value;
        const ok = res && res.status >= 200 && res.status < 300;
        return ok ? null : { url: x.url, status: res?.status, error: res?.data?.note || 'non-2xx' };
      }

      const err = x.r.reason;
      const resp = err?.response;

      if (resp) {
        return {
          url: x.url,
          status: resp.status,
          error: err?.message || resp.data?.note || 'HTTP error',
        };
      }

      return { url: x.url, error: err?.message || String(err) };
    })
    .filter(Boolean);

  if (failed.length) logger?.warn?.('[bootstrapPeers] failed', failed);
  else logger?.info?.('[bootstrapPeers] done', targets);

  return { ok: failed.length === 0, attempted: targets.length, failed };
};

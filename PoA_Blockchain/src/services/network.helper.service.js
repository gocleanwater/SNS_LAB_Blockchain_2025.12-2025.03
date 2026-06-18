const urlUtils = require('../utils/url');

function createNetworkHelperService(context) {
  const { blockchain, http } = context;

  function getTargets(targets) {
    const base = Array.isArray(targets) ? targets : blockchain.networkNodes;
    return base.map(urlUtils.normalizeUrl).filter(Boolean);
  }

  function mapSettled(list, settled) {
    return settled.map((r, idx) => {
      const url = list[idx];

      if (r.status === 'fulfilled') {
        const res = r.value;
        const ok = res.status >= 200 && res.status < 300;

        return {
          url,
          ok,
          status: res.status,
          data: res.data,
          error: ok ? undefined : res.data?.note || 'non-2xx',
        };
      }

      const err = r.reason;
      const resp = err?.response;

      if (resp) {
        return {
          url,
          ok: false,
          status: resp.status,
          data: resp.data,
          error: err?.message || resp.data?.note || 'HTTP error',
        };
      }

      return { url, ok: false, error: err?.message || String(err) };
    });
  }

  async function broadcastGetSettled(path, options, targets) {
    const list = getTargets(targets);
    const reqs = list.map((url) => http.get(url + path, options));
    const settled = await Promise.allSettled(reqs);
    return { results: mapSettled(list, settled) };
  }

  async function broadcastPostSettled(path, body, options, targets) {
    const list = getTargets(targets);
    const reqs = list.map((url) => http.post(url + path, body, options));
    const settled = await Promise.allSettled(reqs);
    return { results: mapSettled(list, settled) };
  }

  return { broadcastGetSettled, broadcastPostSettled };
}

module.exports = { createNetworkHelperService };

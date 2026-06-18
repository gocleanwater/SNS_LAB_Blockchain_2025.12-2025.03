// /transaction/broadcast, /mine, /register-and-broadcast-node 등에서 반복 사용되는 다른 노드에게 http요청을 보내는 네트워크 서비스를 모듈화한 파일
/*
blockchain.networkNodes.map((url) =>
  http.post(url + PATH, BODY, OPTS)
)
위 형식이 반복되기에 이걸 서비스 헬퍼 함수로 생성
*/
function createNetworkHelperService(context) {
  const { blockchain, http } = context;

  async function broadcastGetSettled(path, options, targets = blockchain.networkNodes) {
    const list = (Array.isArray(targets) ? targets : blockchain.networkNodes).slice();
    const reqs = list.map((url) => http.get(url + path, options));

    const settled = await Promise.allSettled(reqs);

    const results = settled.map((r, idx) => {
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
          error: err?.message || 'HTTP error',
        };
      }

      return { url, ok: false, error: err?.message || String(err) };
    });

    return { results };
  }

  async function broadcastPostSettled(path, body, options, targets = blockchain.networkNodes) {
    // mine에서 사용함.
    // 얕은 복사로 현재 blockchain.networkNodes의 새로운 배열을 만듦.
    const list = (Array.isArray(targets) ? targets : blockchain.networkNodes).slice();
    const reqs = list.map((url) => http.post(url + path, body, options));

    const settled = await Promise.allSettled(reqs);

    const results = settled.map((r, idx) => {
      const url = list[idx];

      if (r.status === 'fulfilled') {
        const res = r.value;
        const ok = res.status >= 200 && res.status < 300; // axios가 validateStatus: () => true, 이기 때문에 4xx~5xx도 rejected가 아닌 fulfilled가 되기 때문에
        return { url, ok, status: res.status, data: res.data };
      }

      // rejected 일 때
      const err = r.reason;
      const resp = err?.response;

      if (resp) {
        return {
          url,
          ok: false,
          status: resp.status,
          data: resp.data,
          error: err?.message || 'HTTP error',
        };
      }

      // 진짜 네트워크 레벨 실패(타임아웃/연결거부 등)
      return { url, ok: false, error: err?.message || String(err) };
    });

    return { results };
  }

  return { broadcastGetSettled, broadcastPostSettled };
}

module.exports = { createNetworkHelperService };

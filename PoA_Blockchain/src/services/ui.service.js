// ui를 위해 사용하는 서비스 함수를 모아놓은 js파일
function createUiService(context) {
  const { blockchain, http, networkHelper } = context;

  // 노드들의 상태를 가져오는 함수
  async function fetchNodeStatus(baseUrl) {
    const now = new Date().toLocaleString();

    try {
      const bc = await http.get(baseUrl + '/blockchain', { timeout: 3000 });
      if (bc.status < 200 || bc.status >= 300) throw new Error(`HTTP ${bc.status}`);

      const chain = Array.isArray(bc.data.chain) ? bc.data.chain : [];
      const pending = Array.isArray(bc.data.pendingTransactions) ? bc.data.pendingTransactions : [];
      const lastBlock = chain.length > 0 ? chain[chain.length - 1] : null;

      return {
        url: baseUrl,
        ok: true,
        chainLength: chain.length,
        lastHash: lastBlock && lastBlock.hash ? lastBlock.hash : '(none)',
        pendingCount: pending.length,
        updatedAt: now,
      };
    } catch (e) {
      return {
        url: baseUrl,
        ok: false,
        chainLength: 0,
        lastHash: '(none)',
        pendingCount: 0,
        error: e && e.message ? e.message : String(e),
        updatedAt: now,
      };
    }
  }

  // 블록 정보를 들고옴 (getBlocksForList 를 위한 헬퍼 함수)
  function toBlockRow(b) {
    return {
      index: b.index,
      timestamp: b.timestamp,
      timeStr: new Date(b.timestamp).toLocaleString('ko-KR'),
      hash: b.hash ?? '',
      prevHash: b.previousBlockHash ?? '',
      proposer: b.proposer ?? '',
      txRoot: b.txRoot ?? '',
      signature: typeof b.signature === 'string' ? b.signature.slice(0, 16) + '…' : '',
      txCount: Array.isArray(b.transactions) ? b.transactions.length : 0,
    };
  }

  // 블록 리스트를 표현하기 위한 함수
  function getBlocksForList(limit = 50) {
    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];
    const sliced = chain.slice(-limit).reverse(); // 최신 블록이 위로
    return sliced.map(toBlockRow);
  }

  // 최신 트랜잭션 내부의 측정값을 가져오기 위한 함수 / 최근 블록 값의 최근 트랜잭션부터 가져온다.
  function extractMeasurements(limit = 200) {
    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];
    const rows = [];

    // 최신 블록부터 역순(최근 데이터 먼저)
    for (let i = chain.length - 1; i >= 0; i--) {
      const b = chain[i];
      const txs = Array.isArray(b.transactions) ? b.transactions : [];

      for (let j = txs.length - 1; j >= 0; j--) {
        const tx = txs[j];

        const temp_c = Number.isFinite(tx.temp_c) ? tx.temp_c : null;
        const hum = Number.isFinite(tx.hum) ? tx.hum : null;

        // measuredAt 없으면 블록 시간으로 fallback (데모에서 덜 깨짐)
        const tms =
          typeof tx.measuredAt === 'number'
            ? tx.measuredAt
            : typeof b.timestamp === 'number'
              ? b.timestamp
              : null;

        // 데이터가 깨진 tx는 "스킵" (함수 종료 X)
        if (temp_c === null || hum === null) continue;

        rows.push({
          transactionId: tx.transactionId ?? '(no-id)',
          temp_c,
          hum,
          sender: tx.sender ?? '',
          recipient: tx.recipient ?? '',
          blockIndex: typeof b.index === 'number' ? b.index : i, // genesis 고려해도 OK
          blockTime: typeof b.timestamp === 'number' ? b.timestamp : null,
          blockTimeStr:
            typeof b.timestamp === 'number' ? new Date(b.timestamp).toLocaleString('ko-KR') : '',
          measuredAt: tms,
          measuredAtStr: typeof tms === 'number' ? new Date(tms).toLocaleString('ko-KR') : '',
        });

        if (rows.length >= limit) return rows;
      }
    }

    return rows;
  }

  async function runConsensusOnTargets(targets) {
    const list = targets.slice();
    const { results } = await networkHelper.broadcastGetSettled(
      '/consensus',
      { timeout: 8000 },
      list
    );

    const okCount = results.filter((x) => x.ok).length;

    return {
      ok: okCount === results.length,
      summary: `${okCount}/${results.length} 성공`,
      results,
    };
  }

  return { fetchNodeStatus, getBlocksForList, extractMeasurements, runConsensusOnTargets };
}

module.exports = { createUiService };

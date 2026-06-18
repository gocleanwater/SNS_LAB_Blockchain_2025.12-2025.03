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
        lastHash: lastBlock && lastBlock.hash != null ? lastBlock.hash : '(none)',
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
      nonce: b.nonce ?? 0,
      difficulty: typeof b.difficulty === 'number' ? b.difficulty : null,
      txCount: Array.isArray(b.transactions) ? b.transactions.length : 0,
      miningMs: typeof b.miningMs === 'number' ? b.miningMs : null,
      broadcastMs: typeof b.broadcastMs === 'number' ? b.broadcastMs : null,
      totalMs: typeof b.totalMs === 'number' ? b.totalMs : null,
    };
  }

  function summarizeMining(blocks, meta) {
    const list = Array.isArray(blocks) ? blocks : [];

    const pow = list
      .filter((b) => typeof b?.miningMs === 'number' && Number.isFinite(b.miningMs))
      .map((b) => b.miningMs);
    const broad = list
      .filter((b) => typeof b?.broadcastMs === 'number' && Number.isFinite(b.broadcastMs))
      .map((b) => b.broadcastMs);
    const total = list
      .filter((b) => typeof b?.totalMs === 'number' && Number.isFinite(b.totalMs))
      .map((b) => b.totalMs);

    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

    const avgMiningMs = avg(pow);
    const avgBroadcastMs = avg(broad);
    const avgTotalMs = avg(total);

    return {
      ...meta,
      total: list.length,

      count: pow.length,
      avgMiningMs,
      avgMiningSec: typeof avgMiningMs === 'number' ? avgMiningMs / 1000 : null,

      broadcastCount: broad.length,
      avgBroadcastMs,
      avgBroadcastSec: typeof avgBroadcastMs === 'number' ? avgBroadcastMs / 1000 : null,

      totalCount: total.length,
      avgTotalMs,
      avgTotalSec: typeof avgTotalMs === 'number' ? avgTotalMs / 1000 : null,
    };
  }

  function getMiningStatsByMinutes(minutes = 10) {
    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];
    const m = Number.isFinite(minutes) ? Math.max(1, Math.floor(minutes)) : 10;

    const now = Date.now();
    const from = now - m * 60 * 1000;

    const blocks = chain.filter((b) => {
      if (!b || typeof b.index !== 'number' || b.index <= 1) return false;
      if (typeof b.timestamp !== 'number' || !Number.isFinite(b.timestamp)) return false;
      return b.timestamp >= from && b.timestamp <= now;
    });

    return summarizeMining(blocks, {
      minutes: m,
      from,
      now,
      fromStr: new Date(from).toLocaleString('ko-KR'),
      nowStr: new Date(now).toLocaleString('ko-KR'),
    });
  }

  function getMiningBuckets(rangeMinutes = 60, bucketMinutes = 10) {
    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];
    const rangeMs = Math.max(1, Math.floor(rangeMinutes)) * 60 * 1000;
    const bucketMs = Math.max(1, Math.floor(bucketMinutes)) * 60 * 1000;

    const now = Date.now();
    const from = now - rangeMs;

    const buckets = new Map();

    for (const b of chain) {
      if (!b || typeof b.index !== 'number' || b.index <= 1) continue;
      if (typeof b.timestamp !== 'number' || !Number.isFinite(b.timestamp)) continue;
      if (b.timestamp < from || b.timestamp > now) continue;

      const bucketStart = Math.floor(b.timestamp / bucketMs) * bucketMs;
      const key = String(bucketStart);

      const cur = buckets.get(key) || { bucketStart, total: 0, count: 0, sum: 0 };
      cur.total += 1;

      if (typeof b.miningMs === 'number' && Number.isFinite(b.miningMs)) {
        cur.count += 1;
        cur.sum += b.miningMs;
      }
      buckets.set(key, cur);
    }

    const rows = Array.from(buckets.values())
      .map((r) => ({
        bucketStart: r.bucketStart,
        bucketStartStr: new Date(r.bucketStart).toLocaleString('ko-KR'),
        bucketEnd: r.bucketStart + bucketMs,
        bucketEndStr: new Date(r.bucketStart + bucketMs).toLocaleString('ko-KR'),
        total: r.total,
        count: r.count,
        avgMiningMs: r.count ? r.sum / r.count : null,
        avgMiningSec: r.count ? r.sum / r.count / 1000 : null,
      }))
      .sort((a, b) => a.bucketStart - b.bucketStart);

    return { rangeMinutes, bucketMinutes, from, now, rows };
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

        const temp_c = typeof tx.temp_c === 'number' ? tx.temp_c : null;
        const hum = typeof tx.hum === 'number' ? tx.hum : null;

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

  return {
    fetchNodeStatus,
    getBlocksForList,
    extractMeasurements,
    runConsensusOnTargets,
    getMiningStatsByMinutes,
    getMiningBuckets,
  };
}

module.exports = { createUiService };

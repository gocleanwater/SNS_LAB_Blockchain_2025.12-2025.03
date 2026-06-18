function roundRobinProposeJob(context) {
  const { config, coreService, blockchain } = context;

  let lastTriedHeight = 0; // 같은 높이(라운드)에서 무한히 제안되는 것을 막음
  let lastTriedAt = 0; // 같은 높이에서 재시도 간격 제어
  const nodeStartedAt = Date.now();

  const getMyIndex = () => {
    const i = config.validatorSet.indexOf(config.validatorId);
    return i; // -1이면 validator가 아님
  };

  const getInTurn = (nextHeight) => {
    const N = config.validatorSet.length;
    const slot = nextHeight <= 1 ? 0 : (nextHeight - 2) % N;
    return config.validatorSet[slot];
  };

  async function tick() {
    if (!config.rrPropose) return;
    if (!config.validatorId) return;
    if (!config.validatorSet || config.validatorSet.length === 0) return;

    const myIdx = getMyIndex();
    if (myIdx < 0) return; // validatorSet에 없으면 propose 금지

    const lastBlock = blockchain.getLastBlock();
    const nextHeight = lastBlock.index + 1;
    const inTurn = getInTurn(nextHeight);

    const now = Date.now();
    const baseTs = lastBlock.timestamp === 0 ? nodeStartedAt : lastBlock.timestamp;
    const elapsed = now - baseTs;

    // 1) in-turn이 정상 제안 (blockPeriod 이후)
    const inTurnOk = config.validatorId === inTurn && elapsed >= config.blockPeriodMs;

    // 2) 오프라인 대응: timeout 이후엔 out-of-turn 허용
    // 동시에 다 덤비면 fork나니까 '결정적 지연'을 조금 주는 게 좋음
    const backoffMs = myIdx * 200; // 0ms, 200ms, 400ms
    const outOfTurnOk = elapsed >= config.proposeTimeoutMs + backoffMs;

    const canPropose = inTurnOk || outOfTurnOk;

    // 중복 제안 방지: 같은 높이에 대해 너무 자주 propose하지 않기
    const retryOk = lastTriedHeight !== nextHeight || now - lastTriedAt >= config.proposeTimeoutMs;
    if (canPropose && retryOk) {
      lastTriedHeight = nextHeight;
      lastTriedAt = now;
      try {
        await coreService.proposeAndBroadcastBlock(); // 또는 /propose HTTP 호출
      } catch (e) {
        context.logger?.warn?.('[RR-PROPOSE] propose failed', e?.message || String(e));
      }
    }
  }

  return {
    start() {
      setInterval(tick, config.proposeIntervalMs);
    },
  };
}

module.exports = roundRobinProposeJob;

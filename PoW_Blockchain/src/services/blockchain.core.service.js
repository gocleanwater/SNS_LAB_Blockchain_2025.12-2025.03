// 블록체인 엔드포인트 내의 핵심 비지니스 로직들을 모아둔 파일 (mining, consensus, transactions, node rgister, ... etc)
function createBlockchainCoreService(context) {
  const { blockchain, http, networkHelper } = context;
  if (!networkHelper) throw new Error('networkHelper is required');

  let consensusRunning = false;

  function toFailed(results) {
    const arr = Array.isArray(results) ? results : [];
    return arr
      .filter((x) => !x.ok)
      .map((x) => ({
        url: x.url,
        status: x.status,
        error: x.error || x.data?.note || 'non-2xx',
      }));
  }

  // -----------------------------
  // (A) Transaction
  // -----------------------------
  async function createAndBroadcastTransaction({ temp_c, hum, sender, recipient, measuredAt }) {
    const newTx = blockchain.createNewTransaction(temp_c, hum, sender, recipient, measuredAt);
    blockchain.addTransactionToPendingTransactions(newTx);

    const { results } = await networkHelper.broadcastPostSettled('/transaction', newTx, {
      timeout: 5000,
    });

    const failed = toFailed(results);

    return {
      note: failed.length
        ? 'Transaction created and broadcast (best-effort).'
        : 'Transaction created and broadcast successfully.',
      transaction: newTx,
      broadcastFailed: failed,
    };
  }

  function receiveTransaction(newTransaction) {
    const id = blockchain.getTransactionId(newTransaction);

    if (id) {
      const inPending = blockchain.pendingTransactions.some(
        (tx) => blockchain.getTransactionId(tx) === id
      );
      if (inPending) {
        return {
          note: 'Duplicate transaction ignored (already pending).',
          blockIndex: blockchain.getLastBlock().index + 1,
        };
      }

      const included = blockchain.collectTransactionIdSetFromChain(blockchain.chain).has(id);
      if (included) {
        return {
          note: 'Duplicate transaction ignored (already in chain).',
          blockIndex: blockchain.getLastBlock().index + 1,
        };
      }
    }

    const blockIndex = blockchain.addTransactionToPendingTransactions(newTransaction);
    return { note: `Transaction will be added in block${blockIndex}.`, blockIndex };
  }

  // -----------------------------
  // (B) Mining + broadcast new block
  // -----------------------------
  async function mineAndBroadcastBlock() {
    const totalStart = process.hrtime.bigint();

    const startTip = blockchain.getLastBlock();
    const startHash = startTip.hash;
    const startIndex = startTip.index;
    const difficulty = blockchain.getNextDifficulty(blockchain.chain);

    const timestamp = Date.now();
    const txSnapshot = blockchain.pendingTransactions.slice();
    const merkleRoot = blockchain.getMerkleRoot(txSnapshot);

    const headerData = { merkleRoot, index: startIndex + 1, timestamp, difficulty };

    const miningStart = process.hrtime.bigint();
    const nonce = blockchain.proofOfWork(startHash, headerData, difficulty);
    const blockHash = blockchain.hashBlock(startHash, headerData, nonce);
    const miningEnd = process.hrtime.bigint();
    const miningMs = Number((miningEnd - miningStart) / 1000000n);

    const endTip = blockchain.getLastBlock();
    if (endTip.hash !== startHash || endTip.index !== startIndex) {
      const totalEnd = process.hrtime.bigint();
      const totalMs = Number((totalEnd - totalStart) / 1000000n);
      return {
        note: 'Mining aborted: tip changed during mining.',
        aborted: true,
        miningMs,
        totalMs,
      };
    }

    const newBlock = blockchain.createNewBlock(
      nonce,
      startHash,
      blockHash,
      difficulty,
      txSnapshot,
      merkleRoot,
      timestamp
    );

    newBlock.miningMs = miningMs;

    const broadcastStart = process.hrtime.bigint();
    const { results } = await networkHelper.broadcastPostSettled(
      '/receive-new-block',
      { newBlock },
      { timeout: 5000 }
    );
    const broadcastEnd = process.hrtime.bigint();
    const broadcastMs = Number((broadcastEnd - broadcastStart) / 1000000n);

    const totalEnd = process.hrtime.bigint();
    const totalMs = Number((totalEnd - totalStart) / 1000000n);

    newBlock.broadcastMs = broadcastMs;
    newBlock.totalMs = totalMs;

    const failed = toFailed(results);

    return {
      note: 'New block mined successfully',
      block: newBlock,
      miningMs,
      broadcastMs,
      totalMs,
      broadcastFailed: failed,
    };
  }

  // -----------------------------
  // (C) Receive new block
  // -----------------------------
  async function receiveNewBlock(newBlock) {
    const lastBlock = blockchain.getLastBlock();

    const correctHash = lastBlock.hash === newBlock.previousBlockHash;
    const correctIndex = lastBlock.index + 1 === newBlock.index;
    const attaches = correctHash && correctIndex;

    if (typeof newBlock.difficulty !== 'number' || !Number.isFinite(newBlock.difficulty)) {
      return { note: 'New block rejected (invalid difficulty).', newBlock };
    }

    const d = blockchain.normalizeDifficulty(newBlock.difficulty);
    if (newBlock.difficulty !== d) {
      return { note: 'New block rejected (invalid difficulty).', newBlock };
    }

    if (attaches) {
      const expectedDifficulty = blockchain.getNextDifficulty(blockchain.chain);
      if (d !== expectedDifficulty) {
        return { note: 'New block rejected (unexpected difficulty).', newBlock };
      }
    }

    if (typeof newBlock.merkleRoot !== 'string' || !newBlock.merkleRoot) {
      return { note: 'New block rejected (missing merkleRoot).', newBlock };
    }

    if (typeof newBlock.timestamp !== 'number' || !Number.isFinite(newBlock.timestamp)) {
      return { note: 'New block rejected (invalid timestamp).', newBlock };
    }

    const recomputedMerkleRoot = blockchain.getMerkleRoot(newBlock.transactions);
    const correctMerkleRoot = recomputedMerkleRoot === newBlock.merkleRoot;

    const recomputedHash = blockchain.hashBlock(
      newBlock.previousBlockHash,
      {
        merkleRoot: recomputedMerkleRoot,
        index: newBlock.index,
        timestamp: newBlock.timestamp,
        difficulty: d,
      },
      newBlock.nonce
    );

    const correctBlockHash = recomputedHash === newBlock.hash;
    const correctPoW = String(recomputedHash).startsWith('0'.repeat(d));

    const structurallyValid = correctMerkleRoot && correctBlockHash && correctPoW;
    const accepted = correctHash && correctIndex && structurallyValid;

    if (accepted) {
      blockchain.chain.push(newBlock);
      blockchain.removeTransactionsFromPendingTransactions(newBlock.transactions);
      blockchain.difficulty = blockchain.getNextDifficulty(blockchain.chain);
      return { note: 'New block received and accepted.', newBlock };
    }

    if (!structurallyValid) {
      return { note: 'New block rejected', newBlock };
    }

    if (newBlock.index <= lastBlock.index) {
      return { note: 'Stale block ignored (does not attach to tip).', newBlock };
    }

    const consensusResult = await runConsensus();
    return {
      note: 'New block does not attach to tip → ran consensus.',
      newBlock,
      consensus: consensusResult?.note || '',
    };
  }

  // -----------------------------
  // (D) Node register flows
  // -----------------------------
  async function registerAndBroadcastNode(newNodeUrl) {
    if (!newNodeUrl) {
      const err = new Error('newNodeUrl is required.');
      err.statusCode = 400;
      throw err;
    }

    // 중복/자기 자신 방지
    if (
      newNodeUrl !== blockchain.currentNodeUrl &&
      blockchain.networkNodes.indexOf(newNodeUrl) === -1
    ) {
      blockchain.networkNodes.push(newNodeUrl);
    }

    // 1) 기존 노드들에게 /register-node
    const targets = blockchain.networkNodes.filter((url) => url !== newNodeUrl);
    const step1 = await networkHelper.broadcastPostSettled(
      '/register-node',
      { newNodeUrl },
      { timeout: 5000 },
      targets
    );

    const registerNodeFailed = toFailed(step1.results);

    const step2 = await networkHelper.broadcastPostSettled(
      '/register-nodes-bulk',
      { allNetworkNodes: [...blockchain.networkNodes, blockchain.currentNodeUrl] },
      { timeout: 5000 },
      [newNodeUrl]
    );

    const bulkRegisterFailed = toFailed(step2.results);

    const ok = bulkRegisterFailed.length === 0;

    return {
      ok,
      note: ok
        ? 'New node registered with network successfully (best-effort).'
        : 'Join failed: bulk registration to new node failed (best-effort).',
      registerNodeFailed,
      bulkRegisterFailed,
    };
  }

  function registerNode(newNodeUrl) {
    const nodeNotAlreadyPresent = blockchain.networkNodes.indexOf(newNodeUrl) === -1;
    const notCurrentNode = blockchain.currentNodeUrl !== newNodeUrl;

    if (nodeNotAlreadyPresent && notCurrentNode) {
      blockchain.networkNodes.push(newNodeUrl);
    }

    return { note: 'New node registered successfully.' };
  }

  function registerNodesBulk(allNetworkNodes) {
    allNetworkNodes.forEach((networkNodeUrl) => {
      const nodeNotAlreadyPresent = blockchain.networkNodes.indexOf(networkNodeUrl) === -1;
      const notCurrentNode = blockchain.currentNodeUrl !== networkNodeUrl;

      if (nodeNotAlreadyPresent && notCurrentNode) {
        blockchain.networkNodes.push(networkNodeUrl);
      }
    });

    return { note: 'Bulk registration successful.' };
  }

  // -----------------------------
  // (E) Consensus
  // -----------------------------
  async function runConsensus() {
    if (consensusRunning) {
      return { note: 'Consensus already running. Skipped.', chain: blockchain.chain };
    }
    consensusRunning = true; // 락 걸기 (consensus 과부하를 방지한다.)
    try {
      const oldChain = blockchain.chain.slice(); // 기존 체인 스냅샷 (동기화 시 사라지는 데이터 방지)
      const oldPending = blockchain.pendingTransactions.slice(); // 기존 체인의 pendingTransactions 스냅샷 (동기화 시 사라지는 데이터 방지)

      const { results } = await networkHelper.broadcastGetSettled(
        '/blockchain',
        { timeout: 5000 },
        blockchain.networkNodes
      );

      const peerChains = results
        .filter((r) => r.ok)
        .map((r) => r.data)
        .filter((data) => data && Array.isArray(data.chain));

      const currentValid = blockchain.chainIsValid(blockchain.chain);
      const currentWork = blockchain.getChainWork(blockchain.chain);

      let bestChain = null;
      let bestPending = null;
      let bestWork = -1n;
      let bestLen = -1;

      for (const bc of peerChains) {
        const candidateChain = bc.chain;
        if (!blockchain.chainIsValid(candidateChain)) continue;

        const w = blockchain.getChainWork(candidateChain);
        const len = candidateChain.length;

        if (w > bestWork || (w === bestWork && len > bestLen)) {
          bestWork = w;
          bestLen = len;
          bestChain = candidateChain;
          bestPending = bc.pendingTransactions;
        }
      }

      if (!bestChain) {
        return { note: 'No valid peer chain found. Kept current chain.', chain: blockchain.chain };
      }

      const shouldReplace =
        !currentValid ||
        bestWork > currentWork ||
        (bestWork === currentWork && bestLen > blockchain.chain.length);

      if (!shouldReplace) {
        return { note: 'Current chain is already best. Not replaced.', chain: blockchain.chain };
      }

      const includedInNew = blockchain.collectTransactionIdSetFromChain(bestChain);

      const orphaned = blockchain.collectTransactionsFromChain(oldChain).filter((tx) => {
        const id = blockchain.getTransactionId(tx);
        return id && !includedInNew.has(id);
      });

      const nextPending = new Map();

      const addList = (list) => {
        const arr = Array.isArray(list) ? list : [];
        for (const tx of arr) {
          const id = blockchain.getTransactionId(tx);
          if (!id) continue;
          if (includedInNew.has(id)) continue;
          if (!nextPending.has(id)) nextPending.set(id, tx);
        }
      };

      addList(bestPending); // peer pending
      addList(oldPending); // 내 pending
      addList(orphaned); // orphan tx 복구

      blockchain.chain = bestChain;
      blockchain.pendingTransactions = Array.from(nextPending.values());
      blockchain.difficulty = blockchain.getNextDifficulty(blockchain.chain);

      return {
        note: currentValid
          ? 'Replaced with longer valid chain.'
          : 'Current chain was INVALID → replaced by valid chain.',
        chain: blockchain.chain,
      };
    } finally {
      consensusRunning = false;
    }
  }

  return {
    // tx
    createAndBroadcastTransaction,
    receiveTransaction,

    // mining / receive
    mineAndBroadcastBlock,
    receiveNewBlock,

    // node register
    registerAndBroadcastNode,
    registerNode,
    registerNodesBulk,

    // consensus
    runConsensus,
  };
}

module.exports = { createBlockchainCoreService };

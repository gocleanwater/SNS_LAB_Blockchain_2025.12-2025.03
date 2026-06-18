// 블록체인 엔드포인트 내의 핵심 비지니스 로직들을 모아둔 파일 (Propose, consensus, transactions, node rgister, ... etc)
const urlUtils = require('../utils/url');
const poaSig = require('../utils/poaSig');

function createBlockchainCoreService(context) {
  const { blockchain, networkHelper, config } = context;

  if (!networkHelper) throw new Error('networkHelper is required');

  function summarizeBroadcastFailures(results) {
    return (results || [])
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

    const failed = summarizeBroadcastFailures(results);

    const okCount = results.length - failed.length;

    return {
      note:
        okCount > 0
          ? 'Transaction created and broadcast (best-effort).'
          : 'Transaction created, but broadcast to peers failed (best-effort).',
      transaction: newTx,
      broadcastOk: okCount,
      broadcastFailed: failed,
    };
  }

  function receiveTransaction(newTransaction) {
    const blockIndex = blockchain.addTransactionToPendingTransactions(newTransaction);
    return { note: `Transaction will be added in block${blockIndex}.`, blockIndex };
  }

  // -----------------------------
  // (B) Propose + broadcast new block
  // -----------------------------
  async function proposeAndBroadcastBlock() {
    const startedAt = Date.now();

    const lastBlock = blockchain.getLastBlock();
    const previousBlockHash = lastBlock.hash;

    const pubFromPriv = config.validatorPrivKey
      ? poaSig.getPublicKeyHex(config.validatorPrivKey, true)
      : '';
    const proposer =
      pubFromPriv || config.validatorId || config.nodeName || blockchain.currentNodeUrl;

    const prepareStartAt = Date.now();
    const newBlock = blockchain.prepareNewBlock(previousBlockHash, proposer, null);
    const prepareMs = Date.now() - prepareStartAt;

    let signMs = 0;
    if (config.validatorPrivKey) {
      const signStartAt = Date.now();
      newBlock.signature = poaSig.signHashHex(newBlock.hash, config.validatorPrivKey);
      signMs = Date.now() - signStartAt;
    }

    const targets = blockchain.networkNodes.length
      ? blockchain.networkNodes
      : (config.peers || []).filter((u) => u && u !== blockchain.currentNodeUrl);

    const commitStartAt = Date.now();
    blockchain.commitPreparedBlock(newBlock);
    const commitMs = Date.now() - commitStartAt;

    // totalMs: 해시/서명/로컬 커밋까지 걸린 시간
    const totalMs = Date.now() - startedAt;
    newBlock.perf = { startedAt, prepareMs, signMs, commitMs, totalMs };

    const broadcastStartAt = Date.now();
    const { results } = await networkHelper.broadcastPostSettled(
      '/receive-new-block',
      { newBlock },
      { timeout: 5000 },
      targets
    );
    const broadcastMs = Date.now() - broadcastStartAt;

    const acceptedPeers = results.filter((x) => x.ok && x.data && x.data.accepted === true).length;
    const failed = summarizeBroadcastFailures(results);

    return {
      note: 'New block proposed successfully',
      block: newBlock,
      broadcastAccepted: acceptedPeers,
      broadcastMs,
      broadcastFailed: failed,
      committed: true,
    };
  }

  // -----------------------------
  // (C) Receive new block
  // -----------------------------
  function receiveNewBlock(newBlock) {
    if (!newBlock || typeof newBlock !== 'object') {
      return {
        note: 'New block rejected',
        accepted: false,
        why: { invalidPayload: true },
      };
    }

    const lastBlock = blockchain.getLastBlock();

    if (lastBlock.index === newBlock.index && lastBlock.hash === newBlock.hash) {
      return { note: 'Duplicate block ignored.', accepted: true, newBlock };
    }

    const correctPrev = lastBlock.hash === newBlock.previousBlockHash;
    const correctIndex = lastBlock.index + 1 === newBlock.index;

    // txRoot/헤더해시 재계산
    const recomputedTxRoot = blockchain.getMerkleRoot(newBlock.transactions || []);
    const recomputedHash = blockchain.hashBlockHeader({
      index: newBlock.index,
      timestamp: newBlock.timestamp,
      previousBlockHash: newBlock.previousBlockHash,
      txRoot: recomputedTxRoot,
      proposer: newBlock.proposer,
    });

    const correctTxRoot = newBlock.txRoot === recomputedTxRoot;
    const correctHash = newBlock.hash === recomputedHash;

    const validatorSet = config.validatorSet || [];
    const authorized = validatorSet.length ? validatorSet.includes(newBlock.proposer) : true;

    const sigRequired = config.poaSigRequired === true;
    const sigProvided = typeof newBlock.signature === 'string' && newBlock.signature.length > 0;
    const signatureOk =
      !sigRequired && !sigProvided
        ? true
        : sigProvided
          ? blockchain.verifyBlockHashSignature(
              newBlock.hash,
              newBlock.signature,
              newBlock.proposer
            )
          : false;

    const accepted =
      correctPrev && correctIndex && correctTxRoot && correctHash && authorized && signatureOk;

    if (!accepted) {
      return {
        note: 'New block rejected',
        accepted,
        why: { correctPrev, correctIndex, correctTxRoot, correctHash, authorized, signatureOk },
      };
    }

    blockchain.commitPreparedBlock(newBlock);
    return { note: 'New block received and accepted.', accepted: true, newBlock };
  }

  // -----------------------------
  // (D) Node register flows
  // -----------------------------
  async function registerAndBroadcastNode(newNodeUrl) {
    const newNodeURL = urlUtils.normalizeUrl(newNodeUrl);
    if (!newNodeURL) {
      const err = new Error('newNodeURL is required.');
      err.statusCode = 400;
      throw err;
    }

    if (
      newNodeURL !== blockchain.currentNodeUrl &&
      blockchain.networkNodes.indexOf(newNodeURL) === -1
    ) {
      blockchain.networkNodes.push(newNodeURL);
    }

    const targets = blockchain.networkNodes.filter((url) => url !== newNodeURL);

    const step1 = await networkHelper.broadcastPostSettled(
      '/register-node',
      { newNodeUrl: newNodeURL },
      { timeout: 5000 },
      targets
    );

    const step1Failed = summarizeBroadcastFailures(step1.results);

    const step2 = await networkHelper.broadcastPostSettled(
      '/register-nodes-bulk',
      { allNetworkNodes: [...blockchain.networkNodes, blockchain.currentNodeUrl] },
      { timeout: 5000 },
      [newNodeURL]
    );

    const step2Failed = summarizeBroadcastFailures(step2.results);

    const joinOk = step2Failed.length === 0;

    return {
      ok: joinOk,
      note: joinOk
        ? 'New node registered with network successfully (best-effort).'
        : 'Join failed: bulk registration to new node failed (best-effort).',
      registerNodeFailed: step1Failed,
      bulkRegisterFailed: step2Failed,
    };
  }

  function registerNode(newNodeUrl) {
    const newNodeURL = urlUtils.normalizeUrl(newNodeUrl);
    if (!newNodeURL) return { note: 'ignored empty newNodeUrl' };

    const nodeNotAlreadyPresent = blockchain.networkNodes.indexOf(newNodeURL) === -1;
    const notCurrentNode = blockchain.currentNodeUrl !== newNodeURL;

    if (nodeNotAlreadyPresent && notCurrentNode) {
      blockchain.networkNodes.push(newNodeURL);
    }

    return { note: 'New node registered successfully.' };
  }

  function registerNodesBulk(allNetworkNodes) {
    const list = Array.isArray(allNetworkNodes) ? allNetworkNodes : [];
    list.forEach((networkNodeUrl) => {
      const networkNodeURL = urlUtils.normalizeUrl(networkNodeUrl);
      if (!networkNodeURL) return;

      const nodeNotAlreadyPresent = blockchain.networkNodes.indexOf(networkNodeURL) === -1;
      const notCurrentNode = blockchain.currentNodeUrl !== networkNodeURL;

      if (nodeNotAlreadyPresent && notCurrentNode) {
        blockchain.networkNodes.push(networkNodeURL);
      }
    });

    return { note: 'Bulk registration successful.' };
  }

  // -----------------------------
  // (E) Consensus
  // -----------------------------
  async function runConsensus() {
    const validatorSet = config.validatorSet || [];
    const sigRequired = config.poaSigRequired === true;

    const { results } = await networkHelper.broadcastGetSettled(
      '/blockchain',
      { timeout: 5000 },
      blockchain.networkNodes
    );

    const currentValid = blockchain.chainIsValid(blockchain.chain, validatorSet, sigRequired);

    let bestChain = null;
    let bestPending = null;
    let bestLen = -1;

    for (const r of results) {
      if (!r.ok) continue;
      const candidateChain = r.data && r.data.chain;
      const candidatePending = r.data && r.data.pendingTransactions;
      if (!blockchain.chainIsValid(candidateChain, validatorSet, sigRequired)) continue;

      if (candidateChain.length > bestLen) {
        bestLen = candidateChain.length;
        bestChain = candidateChain;
        bestPending = candidatePending;
      }
    }

    if (!bestChain) {
      return { note: 'No valid peer chain found. Kept current chain.', chain: blockchain.chain };
    }

    const shouldReplace = !currentValid || bestChain.length > blockchain.chain.length;

    if (!shouldReplace) {
      return { note: 'Current chain is already best. Not replaced.', chain: blockchain.chain };
    }

    blockchain.chain = bestChain;
    const inChain = new Set();
    for (const b of bestChain) {
      const txs = (b && b.transactions) || [];
      for (const t of txs) {
        if (t && t.transactionId) inChain.add(t.transactionId);
      }
    }

    const merged = [];
    const seen = new Set();
    const pushUnique = (arr) => {
      const txs = Array.isArray(arr) ? arr : [];
      for (const t of txs) {
        const id = t && t.transactionId;
        if (!id) continue;
        if (inChain.has(id)) continue;
        if (seen.has(id)) continue;
        seen.add(id);
        merged.push(t);
      }
    };

    pushUnique(bestPending);
    pushUnique(blockchain.pendingTransactions);

    blockchain.pendingTransactions = merged;

    return {
      note: currentValid
        ? 'Replaced with longer valid chain.'
        : 'Current chain was INVALID → replaced by valid chain.',
      chain: blockchain.chain,
    };
  }

  return {
    // tx
    createAndBroadcastTransaction,
    receiveTransaction,

    // Propose / receive
    proposeAndBroadcastBlock,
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

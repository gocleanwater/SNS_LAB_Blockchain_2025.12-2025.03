const sha256 = require('sha256');
const { v1: uuidv1 } = require('uuid');

function Blockchain(currentNodeUrl) {
  if (!currentNodeUrl) throw Error('currentNodeUrl is required');
  this.chain = []; // 채굴한 블록들이 체인으로 저장됨
  this.pendingTransactions = []; // 아직 저장되지 않은 모든 트랜잭션들을 저장

  this.currentNodeUrl = currentNodeUrl;

  this.difficulty = 4;
  this.difficultyAdjustmentInterval = 10;
  this.targetBlockTimeMs = 15000;
  this.minDifficulty = 1;
  this.maxDifficulty = 32;

  this.createNewBlock(100, 0, 0, this.difficulty); // 제네시스 블록
  this.networkNodes = []; // 네트워크 내 다른 노드들응 인식하기 위해!!
}

// ==============================================================================================
Blockchain.prototype.getBlockWork = function (block) {
  const d = this.normalizeDifficulty(block?.difficulty);
  return 1n << BigInt(4 * d);
};

Blockchain.prototype.getChainWork = function (chain) {
  const blocks = Array.isArray(chain) ? chain : this.chain;
  let w = 0n;
  for (let i = 1; i < blocks.length; i++) w += this.getBlockWork(blocks[i]); // genesis 제외
  return w;
};

Blockchain.prototype.normalizeDifficulty = function (raw, base) {
  const b =
    typeof base === 'number' && Number.isFinite(base)
      ? Math.max(this.minDifficulty, Math.min(this.maxDifficulty, Math.floor(base)))
      : Math.max(this.minDifficulty, Math.min(this.maxDifficulty, Math.floor(this.difficulty)));

  if (typeof raw !== 'number' || !Number.isFinite(raw)) return b;
  return Math.max(this.minDifficulty, Math.min(this.maxDifficulty, Math.floor(raw)));
};

Blockchain.prototype.getNextDifficulty = function (chain) {
  const blocks = Array.isArray(chain) ? chain : this.chain;
  if (!blocks.length) return this.normalizeDifficulty(this.difficulty);

  const last = blocks[blocks.length - 1];
  const lastD = this.normalizeDifficulty(last?.difficulty);

  const intervalRaw = this.difficultyAdjustmentInterval;
  const interval = Number.isFinite(intervalRaw) ? Math.max(1, Math.floor(intervalRaw)) : 10;

  // “다음 블록”부터 바뀌도록: tip이 interval의 끝일 때만 retarget
  if (last.index % interval !== 0) return lastD;
  if (blocks.length <= interval) return lastD;

  const start = blocks[blocks.length - interval];
  const end = last;

  const startTs = typeof start.timestamp === 'number' ? start.timestamp : NaN;
  const endTs = typeof end.timestamp === 'number' ? end.timestamp : NaN;
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs)) return lastD;

  const actual = endTs - startTs;
  if (actual <= 0) return lastD;

  const targetRaw = this.targetBlockTimeMs;
  const target = Number.isFinite(targetRaw) ? Math.max(1, Math.floor(targetRaw)) : 15000;
  const expected = interval * target;

  if (actual < expected / 2) return this.normalizeDifficulty(lastD + 1);
  if (actual > expected * 2) return this.normalizeDifficulty(lastD - 1);
  return lastD;
};
// ==============================================================================================

Blockchain.prototype.createNewBlock = function (
  nonce,
  previousBlockHash,
  hash,
  difficulty,
  transactions,
  merkleRoot,
  timestamp
) {
  const txs = Array.isArray(transactions) ? transactions.slice() : this.pendingTransactions.slice();
  const ts = typeof timestamp === 'number' ? timestamp : Date.now();
  const mr = typeof merkleRoot === 'string' ? merkleRoot : this.getMerkleRoot(txs);
  const d = this.normalizeDifficulty(difficulty);

  const newBlock = {
    // BlockChain 안의 새로운 블록임. 모든 관련 데이터가 저장.
    index: this.chain.length + 1, // 블록 식별자
    timestamp: ts, // 블록의 생성 시점
    transactions: txs,
    merkleRoot: mr,
    nonce, // nonce는 PoW 해시퍼즐을 풀기 위해 바뀌는 값이다.
    hash, // newTransaction를 해싱함수에 매개변수로 전달해서 하나의 문자열로 압축한 값
    previousBlockHash, // 현재 블록이 아닌 이전 블록 또는 이전부터 현재까지의 데이터를 해싱한 값
    difficulty: d,
  };

  this.removeTransactionsFromPendingTransactions(txs); // 새로운 블록을 만들 때,스냅샷으로 찍은 pendingTransations만 넣기
  this.chain.push(newBlock); // 체인에 추가

  this.difficulty = this.getNextDifficulty(this.chain); // 난이도 상태 갱신

  return newBlock;
};

Blockchain.prototype.getLastBlock = function () {
  return this.chain[this.chain.length - 1];
};

Blockchain.prototype.hashTransaction = function (tx) {
  const id = this.getTransactionId(tx);
  return sha256(id || JSON.stringify(tx || {}));
};

Blockchain.prototype.getMerkleRoot = function (transactions) {
  const txs = Array.isArray(transactions) ? transactions : [];
  if (!txs.length) return sha256(''); // empty tree root

  let level = txs.map((tx) => this.hashTransaction(tx));

  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left; // odd이면 마지막 복제
      next.push(sha256(left + right));
    }
    level = next;
  }

  return level[0];
};

Blockchain.prototype.createNewTransaction = function (temp_c, hum, sender, recipient, measuredAt) {
  const t =
    typeof measuredAt === 'number'
      ? measuredAt
      : typeof measuredAt === 'string'
        ? Number(measuredAt)
        : NaN;

  const newTransaction = {
    temp_c: temp_c,
    hum: hum,
    sender: sender,
    recipient: recipient,
    measuredAt: Number.isFinite(t) ? t : Date.now(),
    transactionId: uuidv1().split('-').join(''),
  };
  return newTransaction;
};

Blockchain.prototype.addTransactionToPendingTransactions = function (transactionObj) {
  this.pendingTransactions.push(transactionObj); // pendingTransactions 배열에 넣는다.
  return this.getLastBlock()['index'] + 1;
};

Blockchain.prototype.getTransactionId = function (tx) {
  if (!tx) return null;
  if (tx.transactionId == null) return null;
  return String(tx.transactionId);
};

Blockchain.prototype.removeTransactionsFromPendingTransactions = function (transactions) {
  const ids = new Set();
  for (const tx of transactions || []) {
    const id = this.getTransactionId(tx);
    if (id) ids.add(id);
  }

  if (!ids.size) return;

  this.pendingTransactions = this.pendingTransactions.filter((tx) => {
    const id = this.getTransactionId(tx);
    return !id || !ids.has(id);
  });
};

Blockchain.prototype.collectTransactionIdSetFromChain = function (chain) {
  const set = new Set();
  const blocks = Array.isArray(chain) ? chain : this.chain;

  for (const b of blocks) {
    const txs = b && Array.isArray(b.transactions) ? b.transactions : [];
    for (const tx of txs) {
      const id = this.getTransactionId(tx);
      if (id) set.add(id);
    }
  }

  return set;
};

Blockchain.prototype.collectTransactionsFromChain = function (chain) {
  const out = [];
  const blocks = Array.isArray(chain) ? chain : this.chain;

  for (const b of blocks) {
    const txs = b && Array.isArray(b.transactions) ? b.transactions : [];
    for (const tx of txs) out.push(tx);
  }

  return out;
};

Blockchain.prototype.hashBlock = function (previousBlockHash, currentBlockData, nonce) {
  const index = currentBlockData.index;
  const timestamp = currentBlockData.timestamp;
  const difficulty = currentBlockData.difficulty;
  const merkleRoot = currentBlockData.merkleRoot;

  const dataString =
    String(previousBlockHash) +
    String(nonce) +
    String(index) +
    String(timestamp) +
    String(difficulty) +
    String(merkleRoot);

  return sha256(dataString);
};

Blockchain.prototype.proofOfWork = function (previousBlockHash, currentBlockData, difficulty) {
  const d = this.normalizeDifficulty(difficulty);
  const prefix = '0'.repeat(d);

  let nonce = 0; // 일단 nonce값 0으로 세팅
  let hash = this.hashBlock(previousBlockHash, currentBlockData, nonce);

  while (hash.substring(0, d) !== prefix) {
    // 계산이 많이 요구됨.
    nonce++;
    hash = this.hashBlock(previousBlockHash, currentBlockData, nonce);
  }
  return nonce;
};

Blockchain.prototype.chainIsValid = function (blockchain) {
  const chain = Array.isArray(blockchain) ? blockchain : [];
  if (!chain.length) return false;

  for (let i = 1; i < chain.length; i++) {
    const currentBlock = chain[i];
    const prevBlock = chain[i - 1];

    const d = this.normalizeDifficulty(currentBlock?.difficulty);
    if (currentBlock?.difficulty !== d) return false;

    const expectedDifficulty = this.getNextDifficulty(chain.slice(0, i));
    if (d !== expectedDifficulty) return false;

    const recomputedMerkleRoot = this.getMerkleRoot(currentBlock.transactions);

    const recomputedHash = this.hashBlock(
      prevBlock.hash,
      {
        merkleRoot: recomputedMerkleRoot,
        index: currentBlock.index,
        timestamp: currentBlock.timestamp,
        difficulty: d,
      },
      currentBlock.nonce
    );

    const ok =
      currentBlock.previousBlockHash === prevBlock.hash &&
      currentBlock.index === prevBlock.index + 1 &&
      currentBlock.merkleRoot === recomputedMerkleRoot &&
      recomputedHash === currentBlock.hash &&
      String(recomputedHash).startsWith('0'.repeat(d));

    if (!ok) return false;
  }

  const genesisBlock = chain[0];
  const okGenesis =
    genesisBlock.nonce === 100 &&
    genesisBlock.previousBlockHash === 0 &&
    genesisBlock.hash === 0 &&
    Array.isArray(genesisBlock.transactions) &&
    genesisBlock.transactions.length === 0;

  return okGenesis;
};

module.exports = Blockchain;

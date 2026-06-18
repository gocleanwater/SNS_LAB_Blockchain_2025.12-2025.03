const sha256 = require("sha256");
const stableStringify = require("json-stable-stringify");
const { v1: uuidv1 } = require("uuid");
const poaSig = require("../src/utils/poaSig");

function Blockchain(currentNodeUrl) {
  if (!currentNodeUrl) throw Error("currentNodeUrl is required");
  this.chain = []; // 채굴한 블록들이 체인으로 저장됨
  this.pendingTransactions = []; // 아직 저장되지 않은 모든 트랜잭션들을 저장

  this.currentNodeUrl = currentNodeUrl;
  this.networkNodes = []; // 네트워크 내 다른 노드들을 인식하기 위해!!

  this.createGenesisBlock(); // PoA에서는 genesis를 고정 생성
}

Blockchain.prototype.getMerkleRoot = function (transactions) {
  const txs = Array.isArray(transactions) ? transactions : [];
  if (txs.length === 0) return sha256(stableStringify([])).toString();

  let layer = txs.map((t) => sha256(stableStringify(t)).toString());
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = layer[i + 1] || left;
      next.push(sha256(left + right).toString());
    }
    layer = next;
  }
  return layer[0];
};

Blockchain.prototype.hashBlockHeader = function ({
  index,
  timestamp,
  previousBlockHash,
  txRoot,
  proposer,
}) {
  // 순서 고정 + 구분자 필수 (노드마다 동일 결과)
  const headerStr = `${index}|${timestamp}|${previousBlockHash}|${txRoot}|${proposer}`;
  return sha256(headerStr).toString();
};

Blockchain.prototype.createGenesisBlock = function () {
  const index = 1;
  const timestamp = 0;
  const transactions = [];
  const txRoot = this.getMerkleRoot(transactions);
  const proposer = "GENESIS";
  const previousBlockHash = "0";
  const signature = null;

  const hash = this.hashBlockHeader({
    index,
    timestamp,
    previousBlockHash,
    txRoot,
    proposer,
  });

  this.chain = [
    {
      index,
      timestamp,
      transactions,
      txRoot,
      proposer,
      signature,
      hash,
      previousBlockHash,
    },
  ];
};

Blockchain.prototype.removeTransactionsFromPending = function (transactions) {
  const txs = Array.isArray(transactions) ? transactions : [];
  if (!txs.length) return;

  const ids = new Set();
  for (const t of txs) {
    if (t && t.transactionId) ids.add(t.transactionId);
  }

  if (!ids.size) return;

  this.pendingTransactions = (this.pendingTransactions || []).filter(
    (t) => !(t && t.transactionId && ids.has(t.transactionId)),
  );
};

Blockchain.prototype.prepareNewBlock = function (
  previousBlockHash,
  proposer,
  signature = null,
) {
  const index = this.chain.length + 1;
  const timestamp = Date.now();
  const transactions = JSON.parse(JSON.stringify(this.pendingTransactions));

  const txRoot = this.getMerkleRoot(transactions);

  const hash = this.hashBlockHeader({
    index,
    timestamp,
    previousBlockHash,
    txRoot,
    proposer,
  });

  return {
    index,
    timestamp,
    transactions,
    txRoot,
    proposer,
    signature,
    hash,
    previousBlockHash,
  };
};

Blockchain.prototype.commitPreparedBlock = function (block) {
  this.chain.push(block);
  this.removeTransactionsFromPending(block && block.transactions);
  return block;
};

Blockchain.prototype.createNewBlock = function (
  previousBlockHash,
  proposer,
  signature = null,
) {
  const newBlock = this.prepareNewBlock(previousBlockHash, proposer, signature);
  return this.commitPreparedBlock(newBlock);
};

Blockchain.prototype.getLastBlock = function () {
  return this.chain[this.chain.length - 1];
};

Blockchain.prototype.createNewTransaction = function (
  temp_c,
  hum,
  sender,
  recipient,
  measuredAt,
) {
  const t =
    typeof measuredAt === "number"
      ? measuredAt
      : typeof measuredAt === "string"
        ? Number(measuredAt)
        : NaN;

  const newTransaction = {
    temp_c: temp_c,
    hum: hum,
    sender: sender,
    recipient: recipient,
    measuredAt: Number.isFinite(t) ? t : Date.now(),
    transactionId: uuidv1().split("-").join(""),
  };
  return newTransaction;
};

Blockchain.prototype.addTransactionToPendingTransactions = function (
  transactionObj,
) {
  const tx = transactionObj;
  const id = tx && tx.transactionId;
  if (id) {
    const exists = (this.pendingTransactions || []).some(
      (t) => t && t.transactionId === id,
    );
    if (!exists) this.pendingTransactions.push(tx);
  } else {
    this.pendingTransactions.push(tx);
  }
  return this.getLastBlock()["index"] + 1;
};

Blockchain.prototype.chainIsValid = function (
  chain,
  validatorSet = null,
  sigRequired = false,
) {
  if (!Array.isArray(chain) || chain.length === 0) return false;

  // 1) genesis 체크 (고정 규칙)
  const g = chain[0];
  const gTxRoot = this.getMerkleRoot(g.transactions || []);
  const gHash = this.hashBlockHeader({
    index: g.index,
    timestamp: g.timestamp,
    previousBlockHash: g.previousBlockHash,
    txRoot: gTxRoot,
    proposer: g.proposer,
  });

  const genesisOk =
    g.index === 1 &&
    g.timestamp === 0 &&
    g.previousBlockHash === "0" &&
    g.proposer === "GENESIS" &&
    g.txRoot === gTxRoot &&
    g.hash === gHash;

  if (!genesisOk) return false;

  // 2) 나머지 블록 체크
  for (let i = 1; i < chain.length; i++) {
    const b = chain[i];
    const prev = chain[i - 1];

    if (b.previousBlockHash !== prev.hash) return false;
    if (b.index !== prev.index + 1) return false;

    const txRoot = this.getMerkleRoot(b.transactions || []);
    if (b.txRoot !== txRoot) return false;

    const expectedHash = this.hashBlockHeader({
      index: b.index,
      timestamp: b.timestamp,
      previousBlockHash: b.previousBlockHash,
      txRoot,
      proposer: b.proposer,
    });
    if (b.hash !== expectedHash) return false;

    // ✅ 권한 체크(Phase 2~): proposer가 validatorSet에 있어야 함
    if (validatorSet && validatorSet.length) {
      if (!validatorSet.includes(b.proposer)) return false;
    }

    // ✅ 서명 검증(Phase 3): signature가 있으면 항상 검증, sigRequired면 없으면 실패
    const sigProvided =
      typeof b.signature === "string" && b.signature.length > 0;
    if (sigRequired && !sigProvided) return false;
    if (sigProvided) {
      if (!this.verifyBlockHashSignature(b.hash, b.signature, b.proposer))
        return false;
    }
  }

  return true;
};

// 서명 검증
Blockchain.prototype.verifyBlockHashSignature = function (
  hashHex,
  signatureHex,
  proposerPubKeyHex,
) {
  return poaSig.verifySigHex(hashHex, signatureHex, proposerPubKeyHex);
};

module.exports = Blockchain;

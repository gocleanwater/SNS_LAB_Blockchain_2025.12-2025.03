const sha256 = require('sha256');
const currentNodeUrl = process.argv[3]; // 이걸로 url 주소를 가져올 수 있다.(package.json)
const { v1: uuidv1 } = require('uuid');

function Blockchain() {
  this.chain = []; // 채굴한 블록들이 체인으로 저장됨
  this.pendingTransactions = []; // 아직 저장되지 않은 모든 트랜잭션들을 저장

  this.currentNodeUrl = currentNodeUrl;
  this.createNewBlock(100, 0, 0); // 제네시스 블록
  this.networkNodes = []; // 네트워크 내 다른 노드들응 인식하기 위해!!
}

Blockchain.prototype.createNewBlock = function (nonce, previousBlockHash, hash) {
  // 여기서 nonce는 트랜잭션의 ID값이다. (unique하다.)
  const newBlock = {
    // BlockChain 안의 새로운 블록임. 모든 관련 데이터가 저장.
    index: this.chain.length + 1, // 블록 식별자
    timestamp: Date.now(), // 블록의 생성 시점
    transactions: this.pendingTransactions,
    nonce: nonce,
    hash: hash, // newTransaction를 해싱함수에 매개변수로 전달해서 하나의 문자열로 압축한 값
    previousBlockHash: previousBlockHash, // 현재 블록이 아닌 이전 블록 또는 이전부터 현재까지의 데이터를 해싱한 값
  };
  this.pendingTransactions = []; // 새로운 블록을 만들 때, 모든 새로운 트랜잭션들을 해당 블록에 추가하기 때문.
  this.chain.push(newBlock); // 체인에 추가
  return newBlock;
};

Blockchain.prototype.getLastBlock = function () {
  return this.chain[this.chain.length - 1];
};

Blockchain.prototype.createNewTransaction = function (temp_c, hum, sender, recipient, measuredAt) {
    const t =
    typeof measuredAt === 'number'
      ? measuredAt
      : (typeof measuredAt === 'string' ? Number(measuredAt) : NaN);

  const newTransaction = {
    temp_c: temp_c,
    hum: hum,
    sender: sender,
    recipient: recipient,
    measuredAt: Date.now(),
    transactionId: uuidv1().split('-').join(''),
  };
  return newTransaction;
};

Blockchain.prototype.addTransactionToPendingTransactions = function (transactionObj) {
  this.pendingTransactions.push(transactionObj); // pendingTransactions 배열에 넣는다.
  return this.getLastBlock()['index'] + 1;
};

Blockchain.prototype.hashBlock = function (previousBlockHash, currentBlockData, nonce) {
  const dataString = previousBlockHash + nonce.toString() + JSON.stringify(currentBlockData); // 모든 데이터를 단일 문자열로!
  const hash = sha256(dataString); // 그리고 이걸 해싱함
  return hash;
};

Blockchain.prototype.proofOfWork = function (previousBlockHash, currentBlockData) {
  let nonce = 0; // 일단 nonce값 0으로 세팅
  let hash = this.hashBlock(previousBlockHash, currentBlockData, nonce);
  while (hash.substring(0, 4) !== '0000') {
    // 계산이 많이 요구됨.
    nonce++;
    hash = this.hashBlock(previousBlockHash, currentBlockData, nonce);
    // console.log(hash);
  }
  return nonce;
};

Blockchain.prototype.chainIsValid = function (blockchain) {
  let validChain = true;
  //chainIsValid메소드를 구현하기 위해서눈 블록체인 내의 모든 블록을 순회하며
  // 해당 블록의 previousBlockHash 속성이 이전 블록의 hash와 정확히 일치함을 확인해야 한다
  // 또한 모든 블록의 해시값이 '0000...'인지 체크한다.
  for (let i = 1; i < blockchain.length; i++) {
    // 0번째는 제네시스 블록이므로 제외(이전 블록이 없어서 비교할 필요가 없음)
    const currentBlock = blockchain[i];
    const prevBlock = blockchain[i - 1];

    const blockHash = this.hashBlock(
      prevBlock['hash'],
      { transactions: currentBlock['transactions'], index: currentBlock['index'] },
      currentBlock['nonce']
    );

    if (blockHash.substring(0, 4) !== '0000') validChain = false;

    if (currentBlock['previousBlockHash'] !== prevBlock['hash']) {
      validChain = false;
    }
  }
  // 제네시스 블록이 초기값과 같은지 체크
  const genesisBlock = blockchain[0];
  const correctNonce = genesisBlock['nonce'] === 100;
  const correctPreviousBlockHash = genesisBlock['previousBlockHash'] === 0;
  const correctHash = genesisBlock['hash'] === 0;
  const correctTransactions = genesisBlock['transactions'].length === 0;
  if (!correctNonce || !correctPreviousBlockHash || !correctHash || !correctTransactions)
    validChain = false;

  return validChain;
};

module.exports = Blockchain;

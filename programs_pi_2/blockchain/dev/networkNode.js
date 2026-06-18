const port = process.argv[2]; // process.argv는 Node가 실행될 때 받은  인자 배열이다. [node경로, 실행파일경로, 인자1, 인자2, …] 거기서 2번째 인덱스를 가져오는 것이다.
const express = require('express');
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
const { v1: uuidv1 } = require('uuid'); // uuid의 version1 유일한 무작위 문자열을 만들어내는데 이를 네트워크 노드의 주소로 사용
const nodeAddress = uuidv1().split('-').join(''); // uuid에서 받은 주소의 '-'을 다 없애는 코드. -대로 나누고, 나눈 조각들을 join해서 뭉침.
const rp = require('request-promise');

const Blockchain = require('./blockchain');
const bitcoin = new Blockchain();

const path = require('path');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// 에러 감지 코드
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});
// 에러 감지 코드 끝

app.get('/blockchain', (req, res) => {
  res.send(bitcoin);
});

app.post('/transaction/broadcast', (req, res) => {
const newTransaction = bitcoin.createNewTransaction(
  req.body.temp_c,
  req.body.hum,
  req.body.sender,
  req.body.recipient,
  req.body.measuredAt
);
  bitcoin.addTransactionToPendingTransactions(newTransaction); // pendingTransactions 배열에 추가
  const requestPromises = [];
  bitcoin.networkNodes.forEach((networkNodeUrl) => {
    const requestOptions = {
      uri: networkNodeUrl + '/transaction',
      method: 'POST',
      body: newTransaction,
      json: true,
    }; // /transaction http 요청 객체 생성
    requestPromises.push(rp(requestOptions)); // 각 노드들에게 요청 객체 전송
  }); // 네트워크 내의 모든 노드에 브로드캐스트
  Promise.all(requestPromises).then((data) => {
    res.json({ note: 'Transaction created and broadcast successfully.' });
  });
});

app.post('/transaction', (req, res) => {
  const newTransaction = req.body;
  const blockIndex = bitcoin.addTransactionToPendingTransactions(newTransaction); // 요청 받은 새로운 트랜잭션을 pendingTransactions 배열에 추가하고 그 인덱스를 뽑음.
  res.json({ note: `Transaction will be added in block${blockIndex}.` });
});

app.get('/mine', async (req, res) => {
  const lastBlock = bitcoin.getLastBlock();
  const previousBlockHash = lastBlock.hash;
  const currentBlockData = {
    transactions: bitcoin.pendingTransactions,
    index: lastBlock.index + 1,
  };

  const nonce = bitcoin.proofOfWork(previousBlockHash, currentBlockData);
  const blockHash = bitcoin.hashBlock(previousBlockHash, currentBlockData, nonce);
  const newBlock = bitcoin.createNewBlock(nonce, previousBlockHash, blockHash);

  const requestPromises = bitcoin.networkNodes.map((networkNodeUrl) => {
    return rp({
      uri: networkNodeUrl + '/receive-new-block',
      method: 'POST',
      body: { newBlock },
      json: true,
      timeout: 5000,      // ✅ 반드시
      simple: false,      // ✅ 4xx/5xx여도 throw 덜 함(안전)
      resolveWithFullResponse: true,
    });
  });

  const results = await Promise.allSettled(requestPromises);

  const failed = results
    .map((r, idx) => ({ r, url: bitcoin.networkNodes[idx] }))
    .filter(x => x.r.status === 'rejected')
    .map(x => ({ url: x.url, error: x.r.reason?.message || String(x.r.reason) }));

  if (failed.length) console.log('[mine broadcast failed]', failed);

  res.json({
    note: 'New block mined successfully',
    block: newBlock,
    broadcastFailed: failed,
  });
});

app.post('/receive-new-block', (req, res) => {
  const newBlock = req.body.newBlock;
  // 새 블록 수신 시 실제 블록이닞 체인에 적법한 지 체크 (newBlock의 previousBlockHash가 체인의 마지막 블록의 해시와 맞는 지 체크)
  const lastBlock = bitcoin.getLastBlock();
  const correctHash = lastBlock.hash === newBlock.previousBlockHash;
  const correctIndex = lastBlock['index'] + 1 === newBlock['index']; // newBlock의 올바른 인덱스가 있는지 확인
  // recieve한 새 블록 자체가 적법한지 체크
  const blockHash = bitcoin.hashBlock(
    newBlock.previousBlockHash,
    { transactions: newBlock.transactions, index: newBlock.index },
    newBlock.nonce
  );

  const correctBlockHash = blockHash === newBlock.hash;
  const correctPoW = blockHash.substring(0, 4) === '0000';

  if (correctHash && correctIndex && correctBlockHash && correctPoW) {
    bitcoin.chain.push(newBlock); // 적법하면 네트워크 내 다른 노드들도 그 블록을 체인에 추가
    bitcoin.pendingTransactions = []; // 미처리 트랜잭션이 새로 생긴 블록으로 들어가 확정됐으므로 pendingTransactions 배열 초기화
    res.json({
      note: 'New block received and accepted.',
      newBlock: newBlock,
    });
  } else {
    // 부적합한 경우
    res.json({
      note: 'New block rejected',
      newBlock: newBlock,
    });
  }
});

app.post('/register-and-broadcast-node', (req, res) => {
  const newNodeUrl = req.body.newNodeUrl; // 새로운 url을 받음.
  if (bitcoin.networkNodes.indexOf(newNodeUrl) == -1)
    // netsorkNodes에 newNodeUrl이 없을 때만! (존재 유무 검사)
    bitcoin.networkNodes.push(newNodeUrl); // 새롭게 받은 url을 networkNodes 배열에 추가 -> 등록

  // 브로드캐스트 과정
  const regNodesPromises = [];
  bitcoin.networkNodes.forEach((networkNodeUrl) => {
    // 모든 노드들에게
    const requestOptions = {
      uri: networkNodeUrl + '/register-node',
      method: 'POST',
      body: { newNodeUrl: newNodeUrl }, // or newTransaction
      json: true,
    }; // /register-node http 요청 객체
    regNodesPromises.push(rp(requestOptions)); // 위 요청 객체를 보냄.
  });
  // 새로 등록, 브로드 캐스트 이후에는 새롭게 생긴 노드에 원래 있던 노드들을 등록해야 한다.
  Promise.all(regNodesPromises) // 브로드 캐스트가 끝난 이후에는
    .then((data) => {
      const bulkRegisterOptions = {
        uri: newNodeUrl + '/register-nodes-bulk',
        method: 'POST',
        body: { allNetworkNodes: [...bitcoin.networkNodes, bitcoin.currentNodeUrl] },
        json: true,
      }; // /register-nodes-bulk http 객체를 만들고
      return rp(bulkRegisterOptions); // 자기 자신에게 반환.(등록)
    })
    .then((data) => {
      res.json({ note: 'New node registered with network successfully.' });
    }); // 위의 모든 노드들을 등록이 끝나면, 메세지 전송
});

app.post('/register-node', (req, res) => {
  const newNodeUrl = req.body.newNodeUrl; // 새로운 노드의 URL값이 들어감.
  const nodeNotAlreadyPresent = bitcoin.networkNodes.indexOf(newNodeUrl) == -1; // netsorkNodes에 newNodeUrl이 없을 때만! (존재 유무 검사)
  const notCurrentNode = bitcoin.currentNodeUrl !== newNodeUrl; // newNodeUrl이 현재 노드의 URL인 경우에는 추가하면 안된다.
  if (nodeNotAlreadyPresent && notCurrentNode) bitcoin.networkNodes.push(newNodeUrl);
  res.json({ note: 'New node registered successfully.' });
});

app.post('/register-nodes-bulk', (req, res) => {
  const allNetworkNodes = req.body.allNetworkNodes;
  allNetworkNodes.forEach((networkNodeUrl) => {
    const nodeNotAlreadyPresent = bitcoin.networkNodes.indexOf(networkNodeUrl) == -1;
    const notCurrentNode = bitcoin.currentNodeUrl !== networkNodeUrl;
    if (nodeNotAlreadyPresent && notCurrentNode) bitcoin.networkNodes.push(networkNodeUrl);
  });
  res.json({ note: 'Bulk registration successful.' });
});
app.get('/consensus', (req, res) => {
  const requestPromises = bitcoin.networkNodes.map((networkNodeUrl) =>
    rp({
      uri: networkNodeUrl + '/blockchain',
      method: 'GET',
      json: true,
      timeout: 5000,
      simple: false,
    })
  );

  Promise.allSettled(requestPromises).then((results) => {
    const peerChains = results
      .filter(r => r.status === 'fulfilled' && r.value && Array.isArray(r.value.chain))
      .map(r => r.value);

    const currentValid = bitcoin.chainIsValid(bitcoin.chain);

    let bestChain = null;
    let bestPending = null;
    let bestLen = -1;

    for (const bc of peerChains) {
      const candidateChain = bc.chain;
      if (!bitcoin.chainIsValid(candidateChain)) continue;

      if (candidateChain.length > bestLen) {
        bestLen = candidateChain.length;
        bestChain = candidateChain;
        bestPending = bc.pendingTransactions;
      }
    }

    if (!bestChain) {
      return res.json({
        note: 'No valid peer chain found. Kept current chain.',
        chain: bitcoin.chain,
      });
    }

    const shouldReplace =
      (!currentValid) || (bestChain.length > bitcoin.chain.length);

    if (!shouldReplace) {
      return res.json({
        note: 'Current chain is already best. Not replaced.',
        chain: bitcoin.chain,
      });
    }

    bitcoin.chain = bestChain;
    bitcoin.pendingTransactions = Array.isArray(bestPending) ? bestPending : [];

    return res.json({
      note: currentValid
        ? 'Replaced with longer valid chain.'
        : 'Current chain was INVALID → replaced by valid chain.',
      chain: bitcoin.chain,
    });
  });
});

app.listen(port, '0.0.0.0', () => {
  console.log(`listening on port ${port}...`);
});

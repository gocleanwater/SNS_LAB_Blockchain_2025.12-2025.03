const port = process.argv[2]; // process.argv는 Node가 실행될 때 받은  인자 배열이다. [node경로, 실행파일경로, 인자1, 인자2, …] 거기서 2번째 인덱스를 가져오는 것이다.
const express = require('express');
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
const { v1: uuidv1 } = require('uuid'); // uuid의 version1 유일한 무작위 문자열을 만들어내는데 이를 네트워크 노드의 주소로 사용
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
      timeout: 5000, // ✅ 반드시
      simple: false, // ✅ 4xx/5xx여도 throw 덜 함(안전)
      resolveWithFullResponse: true,
    });
  });

  const results = await Promise.allSettled(requestPromises);

  const failed = results
    .map((r, idx) => ({ r, url: bitcoin.networkNodes[idx] }))
    .filter((x) => x.r.status === 'rejected')
    .map((x) => ({ url: x.url, error: x.r.reason?.message || String(x.r.reason) }));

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
      .filter((r) => r.status === 'fulfilled' && r.value && Array.isArray(r.value.chain))
      .map((r) => r.value);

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

    const shouldReplace = !currentValid || bestChain.length > bitcoin.chain.length;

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

// ================================================================================================
// round-robin 방식으로 블록 채굴 코드
const MINING_INTERVAL_MS = 7000;
let rrIndex = 0;
let mining = false;

async function roundRobinMine() {
  if (mining) return; // 겹치기 방지
  mining = true;

  try {
    // 후보 노드 리스트: "다른 노드들 + 자기 자신" 중에서 고를 수 있음
    const candidates = [...bitcoin.networkNodes, bitcoin.currentNodeUrl];

    if (candidates.length === 0) return;

    const target = candidates[rrIndex % candidates.length];
    rrIndex++;

    // target 노드에게 채굴 요청
    // (target이 자기 자신이면 그냥 localhost로 /mine 호출해도 됨)
    await rp({
      uri: target + '/mine',
      method: 'GET',
      json: true,
      timeout: 20000, // 채굴이 좀 걸릴 수 있어서 넉넉히
    });

    console.log('[RR-MINE] mined at:', target);
  } catch (e) {
    console.log('[RR-MINE] failed:', e.message);
  } finally {
    mining = false;
  }
}

// PI1에서만 실행하도록 “스위치”를 두는 게 깔끔
const ENABLE_RR_MINING = process.env.RR_MINING === '1';

if (ENABLE_RR_MINING) {
  setInterval(roundRobinMine, MINING_INTERVAL_MS);
  console.log('[RR-MINE] scheduler ON');
}

// ================================================================================================
// 여기부터는 ui를 위한 라우팅 코드

app.get('/', (req, res) => {
  res.status(200).sendFile(path.join(__dirname, 'index.html'));
});

const NODE_URLS = [
  'http://172.25.85.121:60001',
  'http://172.25.81.51:60002',
  'http://172.25.85.119:60003',
];


// ====== 서버 자동 consensus (페이지 상관없이 항상 동작) ======
const AUTO_CONSENSUS_MS = 30000;               // 30초마다
const AUTO_CONSENSUS_LEADER_PORT = '60001';    // ✅ pi1만 자동 실행 (env 없이도 고정)
let consensusRunning = false;

async function runConsensusOnTargets(targets) {
  const results = await Promise.all(
    targets.map(async (baseUrl) => {
      try {
        const r = await rp({
          uri: baseUrl + '/consensus',
          method: 'GET',
          json: true,
          timeout: 8000,
          simple: false,
        });
        return { url: baseUrl, ok: true, note: r.note || 'ok' };
      } catch (e) {
        return { url: baseUrl, ok: false, error: e.message };
      }
    })
  );

  const okCount = results.filter((x) => x.ok).length;

  return {
    ok: true,
    summary: `${okCount}/${results.length} 성공`,
    results,
  };
}

// 노드 상태 조회 함수
async function fetchNodeStatus(baseUrl) {
  const now = new Date().toLocaleString();

  try {
    const bc = await rp({
      uri: baseUrl + '/blockchain',
      method: 'GET',
      json: true,
      timeout: 3000,
    });

    const chain = Array.isArray(bc.chain) ? bc.chain : [];
    const pending = Array.isArray(bc.pendingTransactions) ? bc.pendingTransactions : [];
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

// ====== (라우트들 근처) ======

// A 방식: /status는 "초기 화면"을 서버에서 렌더링
app.get('/status', async (req, res) => {
  const statuses = await Promise.all(NODE_URLS.map(fetchNodeStatus));
  res.render('status', { nodes: statuses, title: 'SNS연구실-노드 상태' });
});

// 폴링용 JSON API: 화면 깜빡임 없이 데이터만 갱신
app.get('/api/status', async (req, res) => {
  const statuses = await Promise.all(NODE_URLS.map(fetchNodeStatus));
  res.json({ nodes: statuses });
});

// 버튼(status.ejs)에서 누르는 수동 동기화 API (서버 로직 재사용)
app.post('/api/consensus', async (req, res) => {
  try {
    const data = await runConsensusOnTargets(NODE_URLS);
    res.json(data);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 서버 자체 자동 스케줄러 시작(페이지/브라우저랑 무관)
function startAutoConsensusScheduler() {
  if (String(port) !== AUTO_CONSENSUS_LEADER_PORT) {
    console.log('[AUTO_CONSENSUS] skip (not leader). port=', port);
    return;
  }

  setInterval(async () => {
    if (consensusRunning) return;
    consensusRunning = true;

    try {
      const data = await runConsensusOnTargets(NODE_URLS);
      console.log('[AUTO_CONSENSUS]', data.summary);
    } catch (e) {
      console.log('[AUTO_CONSENSUS] failed:', e.message);
    } finally {
      consensusRunning = false;
    }
  }, AUTO_CONSENSUS_MS);

  console.log('[AUTO_CONSENSUS] ON', AUTO_CONSENSUS_MS, 'ms');
}

// 블록 정보를 들고옴
function toBlockRow(b) {
  return {
    index: b.index,
    timestamp: b.timestamp,
    timeStr: new Date(b.timestamp).toLocaleString('ko-KR'),
    hash: b.hash ?? '',
    prevHash: b.previousBlockHash ?? '',
    nonce: b.nonce ?? 0,
    txCount: Array.isArray(b.transactions) ? b.transactions.length : 0,
  };
}

function getBlocks(limit = 50) {
  const chain = Array.isArray(bitcoin.chain) ? bitcoin.chain : [];
  const sliced = chain.slice(-limit).reverse(); // 최신 블록이 위로
  return sliced.map(toBlockRow);
}

// ===== 페이지 =====
app.get('/blockList', (req, res) => {
  const blocks = getBlocks(50);
  res.render('blockList', { blocks });
});

// ===== JSON API =====
app.get('/api/blocks', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
  const blocks = getBlocks(limit);
  res.json({ blocks, updatedAt: new Date().toLocaleString('ko-KR') });
});

function extractMeasurements(limit = 200) {
  const chain = Array.isArray(bitcoin.chain) ? bitcoin.chain : [];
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

// ===== 페이지 =====
app.get('/transactionList', (req, res) => {
  const txs = extractMeasurements(200);
  res.render('transactionList', { txs });
});

// ===== JSON API =====
app.get('/api/transactions', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '200', 10), 1000);
  const txs = extractMeasurements(limit);
  res.json({ txs, updatedAt: new Date().toLocaleString('ko-KR') });
});

app.get('/avg', (req, res) => {
  const allowed = new Set([5, 10, 20]);
  const windowMin = parseInt(req.query.window || '10', 10);
  const minutes = allowed.has(windowMin) ? windowMin : 10;

  const now = Date.now();
  const from = now - minutes * 60 * 1000;

  // 최신 데이터부터 뽑히도록 extractMeasurements가 이미 역순 추출
  const all = extractMeasurements(2000);

  // measuredAt(없으면 blockTime fallback)이 extractMeasurements에서 이미 들어있음
  const windowRows = all.filter((r) => {
    return typeof r.measuredAt === 'number' && r.measuredAt >= from && r.measuredAt <= now;
  });

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

  const temps = windowRows.map((r) => r.temp_c).filter((v) => typeof v === 'number');
  const hums = windowRows.map((r) => r.hum).filter((v) => typeof v === 'number');

  res.render('avg', {
    minutes,
    count: windowRows.length,
    avgTemp: avg(temps),
    avgHum: avg(hums),
    fromStr: new Date(from).toLocaleString('ko-KR'),
    nowStr: new Date(now).toLocaleString('ko-KR'),
    rows: windowRows.slice(0, 200), // 화면 표는 200개 정도면 충분
  });
});

app.get('/api/avg', (req, res) => {
  const allowed = new Set([5, 10, 20]);
  const windowMin = parseInt(req.query.window || '10', 10);
  const minutes = allowed.has(windowMin) ? windowMin : 10;

  const limit = Math.min(parseInt(req.query.limit || '200', 10), 500);

  const now = Date.now();
  const from = now - minutes * 60 * 1000;

  const all = extractMeasurements(2000);
  const windowRows = all.filter((r) => {
    return typeof r.measuredAt === 'number' && r.measuredAt >= from && r.measuredAt <= now;
  });

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const temps = windowRows.map((r) => r.temp_c).filter((v) => typeof v === 'number');
  const hums = windowRows.map((r) => r.hum).filter((v) => typeof v === 'number');

  res.json({
    minutes,
    count: windowRows.length,
    avgTemp: avg(temps),
    avgHum: avg(hums),
    from,
    now,
    fromStr: new Date(from).toLocaleString('ko-KR'),
    nowStr: new Date(now).toLocaleString('ko-KR'),
    rows: windowRows.slice(0, limit),
  });
});

async function bootstrapPeers() {
  const peersRaw = process.env.PEERS || '';
  const peers = peersRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  // 자기 자신 URL이 peers에 들어있으면 제거
  const selfUrl = bitcoin.currentNodeUrl;
  const targets = peers.filter((url) => url !== selfUrl);

  if (!targets.length) return;

  const reqs = targets.map((peerUrl) =>
    rp({
      uri: selfUrl + '/register-and-broadcast-node',
      method: 'POST',
      body: { newNodeUrl: peerUrl },
      json: true,
      timeout: 5000,
      simple: false,
    })
  );

  const results = await Promise.allSettled(reqs);
  const failed = results
    .map((r, i) => ({ r, peer: targets[i] }))
    .filter((x) => x.r.status === 'rejected')
    .map((x) => ({ peer: x.peer, error: x.r.reason?.message || String(x.r.reason) }));

  if (failed.length) console.log('[bootstrapPeers failed]', failed);
  else console.log('[bootstrapPeers] done:', targets);
}

// pi_3에서 특정 블록의 트랜잭션을 조작하는 시나리오
app.post('/tamper-block', (req, res) => {
  const { blockIndex = 129, txIndex = 0, temp_c = -10, hum = 5 } = req.body || {};

  const b = bitcoin.chain.find((x) => x && x.index === Number(blockIndex));
  if (!b) {
    return res.status(404).json({ ok: false, error: `block index ${blockIndex} not found` });
  }

  if (!Array.isArray(b.transactions) || b.transactions.length === 0) {
    return res.status(400).json({ ok: false, error: `block ${blockIndex} has no transactions` });
  }

  if (!b.transactions[txIndex]) {
    return res.status(400).json({ ok: false, error: `txIndex ${txIndex} out of range` });
  }

  // ✅ 변조 (해시/nonce는 절대 다시 계산하지 않음!)
  b.transactions[txIndex].temp_c = Number(temp_c);
  b.transactions[txIndex].hum = Number(hum);

  res.json({
    ok: true,
    note: `tampered block=${blockIndex}, txIndex=${txIndex}`,
    tamperedTx: b.transactions[txIndex],
    warning: 'chain is now INVALID unless re-mined from this block onward',
  });
});

// 악의적 행위 판별 (확장: txid 단위 검사 지원)
app.get('/audit', (req, res) => {
  const chain = Array.isArray(bitcoin.chain) ? bitcoin.chain : [];

  // ---------- (A) txid 단위 검사 ----------
  const txid = (req.query.txid || '').toString().trim();
  const checkPrefix = (req.query.prefix || '1').toString() === '1'; // 기본: prefix 검사 ON

  if (txid) {
    // 1) tx 위치 찾기 (강한 방식: 체인 전체 스캔)
    let found = null;

    for (let bi = 0; bi < chain.length; bi++) {
      const b = chain[bi];
      const txs = Array.isArray(b.transactions) ? b.transactions : [];

      for (let ti = 0; ti < txs.length; ti++) {
        if (txs[ti] && txs[ti].transactionId === txid) {
          found = { bi, ti, block: b, tx: txs[ti] };
          break;
        }
      }
      if (found) break;
    }

    if (!found) {
      return res.status(404).json({
        ok: false,
        txFound: false,
        txid,
        reason: 'tx not found in current chain',
      });
    }

    const { bi, ti, block } = found;

    // genesis 예외
    if (bi === 0) {
      return res.json({
        ok: true,
        txFound: true,
        txid,
        blockIndex: block.index,
        txIndex: ti,
        note: 'tx is in genesis block (no prev-link check).',
        checks: { link: true, hashMatch: true, pow: true, prefixValid: true },
      });
    }

    // 2) 해당 블록 단독 검사 (링크/해시/PoW)
    const prev = chain[bi - 1];

    const linkOk = block.previousBlockHash === prev.hash;

    const recomputed = bitcoin.hashBlock(
      block.previousBlockHash,
      { transactions: block.transactions, index: block.index },
      block.nonce
    );

    const hashMatch = recomputed === block.hash;
    const powOk = String(block.hash).startsWith('0000');

    // 3) (선택) 그 블록까지 체인 prefix 검사
    let prefixOk = true;
    let prefixFailAt = null;

    if (checkPrefix) {
      for (let i = 1; i <= bi; i++) {
        const cur = chain[i];
        const p = chain[i - 1];

        if (cur.previousBlockHash !== p.hash) {
          prefixOk = false;
          prefixFailAt = { atBlockIndex: cur.index, reason: 'previousBlockHash mismatch' };
          break;
        }

        const re = bitcoin.hashBlock(
          cur.previousBlockHash,
          { transactions: cur.transactions, index: cur.index },
          cur.nonce
        );

        if (re !== cur.hash) {
          prefixOk = false;
          prefixFailAt = { atBlockIndex: cur.index, reason: 'block hash mismatch' };
          break;
        }

        if (!String(cur.hash).startsWith('0000')) {
          prefixOk = false;
          prefixFailAt = { atBlockIndex: cur.index, reason: 'PoW invalid' };
          break;
        }
      }
    }

    const ok = linkOk && hashMatch && powOk && prefixOk;

    return res.json({
      ok,
      txFound: true,
      txid,
      blockIndex: block.index,
      txIndex: ti,
      note: ok ? 'tx is intact (consistent with chain+PoW)' : 'tx integrity FAILED',
      checks: {
        link: linkOk,
        hashMatch,
        pow: powOk,
        prefixValid: prefixOk,
      },
      prefixFailAt,
    });
  }

  // ---------- (B) 전체 체인 검사 (txid 없을 때) ----------
  for (let i = 1; i < chain.length; i++) {
    const cur = chain[i];
    const prev = chain[i - 1];

    if (cur.previousBlockHash !== prev.hash) {
      return res.json({
        ok: false,
        atBlockIndex: cur.index,
        reason: 'previousBlockHash mismatch',
        expectedPrevHash: prev.hash,
        gotPrevHash: cur.previousBlockHash,
      });
    }

    const recomputed = bitcoin.hashBlock(
      cur.previousBlockHash,
      { transactions: cur.transactions, index: cur.index },
      cur.nonce
    );

    if (recomputed !== cur.hash) {
      return res.json({
        ok: false,
        atBlockIndex: cur.index,
        reason: 'block hash mismatch (tx tampered or nonce wrong)',
        storedHash: cur.hash,
        recomputedHash: recomputed,
      });
    }

    if (!String(cur.hash).startsWith('0000')) {
      return res.json({
        ok: false,
        atBlockIndex: cur.index,
        reason: 'PoW invalid',
        hash: cur.hash,
      });
    }
  }

  res.json({ ok: true, note: 'chain valid' });
});

app.listen(port, '0.0.0.0', async () => {
  console.log(`listening on port ${port}...`);
  await bootstrapPeers();
  startAutoConsensusScheduler();
});

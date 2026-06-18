// 실험용 엔드포인트용 컨트롤러 (트랜잭션 무결성 검증하기 위한 실험용 코드이다. 고의적으로 데이터를 변경하고 확인한 후에 제대로 복구되는가를 보는 코드임.)
function createDebugController(context) {
  const { blockchain, config } = context;

  function tamperBlock(req, res) {
    const { blockIndex = 129, txIndex = 0, temp_c = -10, hum = 5 } = req.body || {};

    const b = blockchain.chain.find((x) => x && x.index === Number(blockIndex));
    if (!b) {
      return res.status(404).json({ ok: false, error: `block index ${blockIndex} not found` });
    }

    if (!Array.isArray(b.transactions) || b.transactions.length === 0) {
      return res.status(400).json({ ok: false, error: `block ${blockIndex} has no transactions` });
    }

    if (!b.transactions[txIndex]) {
      return res.status(400).json({ ok: false, error: `txIndex ${txIndex} out of range` });
    }

    // 변조 (txRoot/헤더해시/서명은 절대 다시 계산하지 않음!)
    b.transactions[txIndex].temp_c = Number(temp_c);
    b.transactions[txIndex].hum = Number(hum);

    return res.json({
      ok: true,
      note: `tampered block=${blockIndex}, txIndex=${txIndex}`,
      tamperedTx: b.transactions[txIndex],
      warning: 'chain is now INVALID unless re-proposed from this block onward',
    });
  }

  function audit(req, res) {
    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];

    // ---------- (A) txid 단위 검사 ----------
    const txid = (req.query.txid || '').toString().trim();
    const checkPrefix = (req.query.prefix || '1').toString() === '1'; // 기본: prefix 검사 ON

    const validatorSet = (config && config.validatorSet) || [];
    const sigRequired = config && config.poaSigRequired === true;

    function checkBlock(cur, prev) {
      const linkOk = cur.previousBlockHash === prev.hash;
      const indexOk = cur.index === prev.index + 1;

      const recomputedTxRoot = blockchain.getMerkleRoot(cur.transactions || []);
      const txRootOk = cur.txRoot === recomputedTxRoot;

      const recomputedHash = blockchain.hashBlockHeader({
        index: cur.index,
        timestamp: cur.timestamp,
        previousBlockHash: cur.previousBlockHash,
        txRoot: recomputedTxRoot,
        proposer: cur.proposer,
      });
      const hashMatch = recomputedHash === cur.hash;

      const authorized = validatorSet.length ? validatorSet.includes(cur.proposer) : true;

      const sigProvided = typeof cur.signature === 'string' && cur.signature.length > 0;
      const signatureOk =
        !sigRequired && !sigProvided
          ? true
          : sigProvided
            ? typeof blockchain.verifyBlockHashSignature === 'function'
              ? blockchain.verifyBlockHashSignature(cur.hash, cur.signature, cur.proposer)
              : false
            : false;

      return {
        linkOk,
        indexOk,
        txRootOk,
        hashMatch,
        authorized,
        signatureOk,
        recomputedTxRoot,
        recomputedHash,
      };
    }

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
          checks: {
            link: true,
            indexOk: true,
            txRootOk: true,
            hashMatch: true,
            authorized: true,
            signatureOk: true,
            prefixValid: true,
          },
        });
      }

      // 2) 해당 블록 단독 검사 (링크/txRoot/헤더해시/권한자/서명)
      const prev = chain[bi - 1];
      const checks = checkBlock(block, prev);

      // 3) (선택) 그 블록까지 체인 prefix 검사
      let prefixOk = true;
      let prefixFailAt = null;

      if (checkPrefix) {
        for (let i = 1; i <= bi; i++) {
          const cur = chain[i];
          const p = chain[i - 1];

          const c = checkBlock(cur, p);

          if (!c.linkOk) {
            prefixOk = false;
            prefixFailAt = { atBlockIndex: cur.index, reason: 'previousBlockHash mismatch' };
            break;
          }
          if (!c.indexOk) {
            prefixOk = false;
            prefixFailAt = { atBlockIndex: cur.index, reason: 'index mismatch' };
            break;
          }
          if (!c.txRootOk) {
            prefixOk = false;
            prefixFailAt = { atBlockIndex: cur.index, reason: 'txRoot mismatch' };
            break;
          }
          if (!c.hashMatch) {
            prefixOk = false;
            prefixFailAt = { atBlockIndex: cur.index, reason: 'header hash mismatch' };
            break;
          }
          if (!c.authorized) {
            prefixOk = false;
            prefixFailAt = { atBlockIndex: cur.index, reason: 'unauthorized proposer' };
            break;
          }
          if (!c.signatureOk) {
            prefixOk = false;
            prefixFailAt = { atBlockIndex: cur.index, reason: 'signature mismatch' };
            break;
          }
        }
      }

      const ok =
        checks.linkOk &&
        checks.indexOk &&
        checks.txRootOk &&
        checks.hashMatch &&
        checks.authorized &&
        checks.signatureOk &&
        prefixOk;

      return res.json({
        ok,
        txFound: true,
        txid,
        blockIndex: block.index,
        txIndex: ti,
        note: ok ? 'tx is intact (consistent with chain+PoA)' : 'tx integrity FAILED',
        checks: {
          link: checks.linkOk,
          indexOk: checks.indexOk,
          txRootOk: checks.txRootOk,
          hashMatch: checks.hashMatch,
          authorized: checks.authorized,
          signatureOk: checks.signatureOk,
          prefixValid: prefixOk,
        },
        prefixFailAt,
      });
    }

    // ---------- (B) 전체 체인 검사 (txid 없을 때) ----------
    for (let i = 1; i < chain.length; i++) {
      const cur = chain[i];
      const prev = chain[i - 1];

      const c = checkBlock(cur, prev);

      if (!c.linkOk) {
        return res.json({
          ok: false,
          atBlockIndex: cur.index,
          reason: 'previousBlockHash mismatch',
          expectedPrevHash: prev.hash,
          gotPrevHash: cur.previousBlockHash,
        });
      }

      if (!c.indexOk) {
        return res.json({
          ok: false,
          atBlockIndex: cur.index,
          reason: 'index mismatch',
          expectedIndex: prev.index + 1,
          gotIndex: cur.index,
        });
      }

      if (!c.txRootOk) {
        return res.json({
          ok: false,
          atBlockIndex: cur.index,
          reason: 'txRoot mismatch (tx tampered)',
          storedTxRoot: cur.txRoot,
          recomputedTxRoot: c.recomputedTxRoot,
        });
      }

      if (!c.hashMatch) {
        return res.json({
          ok: false,
          atBlockIndex: cur.index,
          reason: 'header hash mismatch',
          storedHash: cur.hash,
          recomputedHash: c.recomputedHash,
        });
      }

      if (!c.authorized) {
        return res.json({
          ok: false,
          atBlockIndex: cur.index,
          reason: 'unauthorized proposer',
          proposer: cur.proposer,
        });
      }

      if (!c.signatureOk) {
        return res.json({
          ok: false,
          atBlockIndex: cur.index,
          reason: 'signature mismatch',
        });
      }
    }

    return res.json({ ok: true, note: 'chain valid' });
  }

  return { tamperBlock, audit };
}

module.exports = { createDebugController };

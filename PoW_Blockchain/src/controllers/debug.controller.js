// 실험용 엔드포인트용 컨트롤러 (트랜잭션 무결성 검증하기 위한 실험용 코드이다. 고의적으로 데이터를 변경하고 확인한 후에 제대로 복구되는가를 보는 코드임.)
function createDebugController(context) {
  const { blockchain } = context;

  function computeHeaderHash(prevHash, block) {
    const d = blockchain.normalizeDifficulty(block?.difficulty);
    const merkleRoot = blockchain.getMerkleRoot(block?.transactions);

    const headerData = {
      merkleRoot,
      index: block?.index,
      timestamp: block?.timestamp,
      difficulty: d,
    };

    const recomputedHash = blockchain.hashBlock(prevHash, headerData, block?.nonce);

    return { d, merkleRoot, recomputedHash };
  }

  function tamperBlock(req, res) {
    const body = req.body || {};
    const blockIndex = Number.parseInt(String(body.blockIndex ?? ''), 10);
    const txIndex = Number.parseInt(String(body.txIndex ?? '0'), 10);

    const temp_c = Number(body.temp_c);
    const hum = Number(body.hum);

    if (!Number.isFinite(blockIndex)) {
      return res.status(400).json({ ok: false, error: 'blockIndex is required (number)' });
    }
    if (!Number.isFinite(txIndex) || txIndex < 0) {
      return res.status(400).json({ ok: false, error: 'txIndex must be >= 0' });
    }

    const b = (Array.isArray(blockchain.chain) ? blockchain.chain : []).find(
      (x) => x && x.index === blockIndex
    );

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
    if (Number.isFinite(temp_c)) b.transactions[txIndex].temp_c = temp_c;
    if (Number.isFinite(hum)) b.transactions[txIndex].hum = hum;

    return res.json({
      ok: true,
      note: `tampered block=${blockIndex}, txIndex=${txIndex}`,
      tamperedTx: b.transactions[txIndex],
    });
  }

  function audit(req, res) {
    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];
    if (!chain.length) return res.json({ ok: false, reason: 'empty chain' });

    // ---------- (A) txid 단위 검사 ----------
    const txid = String(req.query.txid ?? '').trim();
    const checkPrefix = String(req.query.prefix ?? '1') === '1'; // 기본: prefix 검사 ON
    const verifyAt = (i) => {
      const cur = chain[i];
      const prev = chain[i - 1];

      if (!cur || !prev) {
        return { ok: false, at: i, reason: 'missing block' };
      }

      if (cur.previousBlockHash !== prev.hash) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'previousBlockHash mismatch',
          expectedPrevHash: prev.hash,
          gotPrevHash: cur.previousBlockHash,
        };
      }

      if (cur.index !== prev.index + 1) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'index mismatch',
          expectedIndex: prev.index + 1,
          gotIndex: cur.index,
        };
      }

      if (typeof cur.timestamp !== 'number' || !Number.isFinite(cur.timestamp)) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'invalid timestamp',
          timestamp: cur.timestamp,
        };
      }

      if (typeof cur.merkleRoot !== 'string' || !cur.merkleRoot) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'missing merkleRoot',
          merkleRoot: cur.merkleRoot,
        };
      }

      const { d, merkleRoot, recomputedHash } = computeHeaderHash(prev.hash, cur);

      if (cur.difficulty !== d) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'invalid difficulty',
          storedDifficulty: cur.difficulty,
          normalizedDifficulty: d,
        };
      }

      if (cur.merkleRoot !== merkleRoot) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'merkleRoot mismatch',
          storedMerkleRoot: cur.merkleRoot,
          recomputedMerkleRoot: merkleRoot,
        };
      }

      if (recomputedHash !== cur.hash) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'block hash mismatch',
          storedHash: cur.hash,
          recomputedHash,
        };
      }

      if (!String(recomputedHash).startsWith('0'.repeat(d))) {
        return {
          ok: false,
          atBlockIndex: cur.index,
          reason: 'PoW invalid',
          difficulty: d,
          hash: recomputedHash,
        };
      }

      return { ok: true };
    };

    if (txid) {
      let found = null;

      for (let bi = 0; bi < chain.length; bi++) {
        const b = chain[bi];
        const txs = Array.isArray(b?.transactions) ? b.transactions : [];
        for (let ti = 0; ti < txs.length; ti++) {
          if (txs[ti] && String(txs[ti].transactionId) === txid) {
            found = { bi, ti, block: b };
            break;
          }
        }
        if (found) break;
      }

      if (!found) {
        return res.status(404).json({ ok: false, txFound: false, txid, reason: 'tx not found' });
      }

      const { bi, ti, block } = found;

      let prefixOk = true;
      let prefixFailAt = null;

      if (checkPrefix) {
        for (let i = 1; i <= bi; i++) {
          const r = verifyAt(i);
          if (!r.ok) {
            prefixOk = false;
            prefixFailAt = r;
            break;
          }
        }
      } else if (bi > 0) {
        const r = verifyAt(bi);
        if (!r.ok) {
          prefixOk = false;
          prefixFailAt = r;
        }
      }

      const ok = prefixOk;

      return res.json({
        ok,
        txFound: true,
        txid,
        blockIndex: block.index,
        txIndex: ti,
        prefixChecked: checkPrefix,
        prefixFailAt,
      });
    }

    for (let i = 1; i < chain.length; i++) {
      const r = verifyAt(i);
      if (!r.ok) return res.json(r);
    }

    return res.json({ ok: true, note: 'chain valid (header+merkle+difficulty)' });
  }

  return { tamperBlock, audit };
}

module.exports = { createDebugController };

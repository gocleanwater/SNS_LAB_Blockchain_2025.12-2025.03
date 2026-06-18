// src/controllers/ui.controller.js
const path = require('path');

function createUiController(context) {
  const { config, uiService, blockchain } = context;

  function getNodeUrls() {
    if (Array.isArray(config.nodeUrls) && config.nodeUrls.length) return config.nodeUrls;
    if (config.currentNodeUrl) return [config.currentNodeUrl];
    return [`http://127.0.0.1:${config.port}`];
  }

  function homePage(req, res) {
    // controller 파일 위치: src/controllers
    // public 위치: src/public
    res.status(200).sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  }

  async function statusPage(req, res) {
    const nodeUrls = getNodeUrls();
    const nodes = await Promise.all(nodeUrls.map(uiService.fetchNodeStatus));
    res.render('status', { nodes, title: 'SNS연구실-노드 상태' });
  }

  async function statusApi(req, res) {
    const nodeUrls = getNodeUrls();
    const nodes = await Promise.all(nodeUrls.map(uiService.fetchNodeStatus));
    res.json({ nodes });
  }

  async function consensusButtonApi(req, res) {
    const nodeUrls = getNodeUrls();
    const data = await uiService.runConsensusOnTargets(nodeUrls);
    res.json(data);
  }

  function blockListPage(req, res) {
    const blocks = uiService.getBlocksForList(50);
    res.render('blockList', { blocks });
  }

  function blocksApi(req, res) {
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
    const blocks = uiService.getBlocksForList(limit);
    res.json({ blocks, updatedAt: new Date().toLocaleString('ko-KR') });
  }

  function transactionListPage(req, res) {
    const txs = uiService.extractMeasurements(200);
    res.render('transactionList', { txs });
  }

  function transactionsApi(req, res) {
    const limit = Math.min(parseInt(req.query.limit || '200', 10), 1000);
    const txs = uiService.extractMeasurements(limit);
    res.json({ txs, updatedAt: new Date().toLocaleString('ko-KR') });
  }

  function buildAvgPayload(minutes, rowLimit) {
    const now = Date.now();
    const from = now - minutes * 60 * 1000;

    const all = uiService.extractMeasurements(2000);
    const windowRows = all.filter((r) => {
      return typeof r.measuredAt === 'number' && r.measuredAt >= from && r.measuredAt <= now;
    });

    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

    const chain = Array.isArray(blockchain.chain) ? blockchain.chain : [];
    const blocksInWindow = chain.filter((b) => {
      return typeof b?.timestamp === 'number' && b.timestamp >= from && b.timestamp <= now;
    });

    const blockTotals = blocksInWindow
      .map((b) => (b && b.perf && typeof b.perf.totalMs === 'number' ? b.perf.totalMs : null))
      .filter((v) => typeof v === 'number' && Number.isFinite(v));

    const temps = windowRows.map((r) => r.temp_c).filter((v) => typeof v === 'number');
    const hums = windowRows.map((r) => r.hum).filter((v) => typeof v === 'number');

    return {
      minutes,
      count: windowRows.length,
      avgTemp: avg(temps),
      avgHum: avg(hums),

      blockCount: blocksInWindow.length,
      blockPerfCount: blockTotals.length,
      avgBlockTotalMs: avg(blockTotals),

      from,
      now,
      fromStr: new Date(from).toLocaleString('ko-KR'),
      nowStr: new Date(now).toLocaleString('ko-KR'),
      rows: windowRows.slice(0, rowLimit),
    };
  }

  function avgPage(req, res) {
    const windowMin = parseInt(req.query.window || '10', 10);
    const minutes = Number.isFinite(windowMin) && windowMin > 0 ? Math.min(windowMin, 120) : 10;

    const payload = buildAvgPayload(minutes, 200);
    res.render('avg', payload);
  }

  function avgApi(req, res) {
    const windowMin = parseInt(req.query.window || '10', 10);
    const minutes = Number.isFinite(windowMin) && windowMin > 0 ? Math.min(windowMin, 120) : 10;

    const limit = Math.min(parseInt(req.query.limit || '200', 10), 500);

    const payload = buildAvgPayload(minutes, limit);
    res.json(payload);
  }

  return {
    homePage,
    statusPage,
    statusApi,
    consensusButtonApi,
    blockListPage,
    blocksApi,
    transactionListPage,
    transactionsApi,
    avgPage,
    avgApi,
  };
}

module.exports = { createUiController };

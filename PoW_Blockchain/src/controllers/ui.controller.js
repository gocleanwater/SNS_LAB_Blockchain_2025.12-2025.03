const path = require('path');

function createUiController(context) {
  const { config, uiService } = context;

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

  function parseLimit(v, fallback, max) {
    const n = Number.parseInt(String(v ?? ''), 10);
    const safe = Number.isFinite(n) && n > 0 ? n : fallback;
    return Math.min(safe, max);
  }

  function blocksApi(req, res) {
    const limit = parseLimit(req.query.limit, 50, 200);
    const blocks = uiService.getBlocksForList(limit);
    res.json({ blocks, updatedAt: new Date().toLocaleString('ko-KR') });
  }

  function transactionListPage(req, res) {
    const txs = uiService.extractMeasurements(200);
    res.render('transactionList', { txs });
  }

  function transactionsApi(req, res) {
    const limit = parseLimit(req.query.limit, 200, 1000);
    const txs = uiService.extractMeasurements(limit);
    res.json({ txs, updatedAt: new Date().toLocaleString('ko-KR') });
  }

  function buildAvgPayload(minutes, rowLimit) {
    const miningStats = uiService.getMiningStatsByMinutes(minutes);
    const now = Date.now();
    const from = now - minutes * 60 * 1000;

    // extractMeasurements가 최신부터 뽑아주므로 그대로 필터링하면 됨
    const all = uiService.extractMeasurements(2000);

    const windowRows = all.filter((r) => {
      return typeof r.measuredAt === 'number' && r.measuredAt >= from && r.measuredAt <= now;
    });

    const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

    const temps = windowRows.map((r) => r.temp_c).filter((v) => typeof v === 'number');
    const hums = windowRows.map((r) => r.hum).filter((v) => typeof v === 'number');

    return {
      minutes,
      count: windowRows.length,
      avgTemp: avg(temps),
      avgHum: avg(hums),
      from,
      now,
      fromStr: new Date(from).toLocaleString('ko-KR'),
      nowStr: new Date(now).toLocaleString('ko-KR'),
      rows: windowRows.slice(0, rowLimit),
      miningStats,
    };
  }

  function avgPage(req, res) {
    const allowed = new Set([5, 10, 20]);
    const windowMin = parseInt(req.query.window || '10', 10);
    const minutes = allowed.has(windowMin) ? windowMin : 10;

    const payload = buildAvgPayload(minutes, 200);
    res.render('avg', payload);
  }

  function avgApi(req, res) {
    const allowed = new Set([5, 10, 20]);
    const windowMin = parseInt(req.query.window || '10', 10);
    const minutes = allowed.has(windowMin) ? windowMin : 10;

    const limit = parseLimit(req.query.limit, 200, 500);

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

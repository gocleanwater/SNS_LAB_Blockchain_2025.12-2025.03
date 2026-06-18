// 어떤 라우트에도 매칭되지 않은 요청을 잡아서 404를 보내는 에러 처리기
function notFound(req, res, next) {
  res.status(404);

  const uiPages = new Set(['/', '/status', '/blockList', '/transactionList', '/avg']);
  const isUiPage = req.method === 'GET' && uiPages.has(req.path);

  if (isUiPage) return res.send('Not Found');

  res.json({ ok: false, note: 'Not Found', path: req.originalUrl });
}

module.exports = { notFound };

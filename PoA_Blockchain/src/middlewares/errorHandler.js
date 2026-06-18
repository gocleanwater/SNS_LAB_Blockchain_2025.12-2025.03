// 라우터/컨트롤러에서 터진 에러를 잡아서 통일된 형태로 응답해주는 전역 에러 처리기
function errorHandler(err, req, res, next) {
  const status = err.statusCode || err.status || 500;

  // UI 페이지이면 JSON이 아닌 텍스트 메시지를 보여줌.
  const uiPages = new Set(['/', '/status', '/blockList', '/transactionList', '/avg']);
  const isUiPage = req.method === 'GET' && uiPages.has(req.path);

  if (isUiPage) {
    return res.status(status).send(`Error: ${err.message}`); // 이렇게!
  }

  // UI가 아니면 그냥 JSON 형태로 보여줌.
  return res.status(status).json({
    ok: false,
    note: 'Request failed',
    error: err.message,
  });
}

module.exports = { errorHandler };

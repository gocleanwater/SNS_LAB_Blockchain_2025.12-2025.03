// 실험용 엔드포인트용 라우터 (트랜잭션 무결성 검증하기 위한 실험용 코드이다. 고의적으로 데이터를 변경하고 확인한 후에 제대로 복구되는가를 보는 코드임.)
const express = require('express');

function createDebugRouter(debug) {
  const router = express.Router();

  router.post('/tamper-block', debug.tamperBlock);
  router.get('/audit', debug.audit);

  return router;
}

module.exports = { createDebugRouter };

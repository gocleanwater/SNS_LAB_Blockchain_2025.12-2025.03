const axios = require('axios');

function createHttpClient() {
  return axios.create({
    timeout: 8000, // 8초 동안 요청에 대한 응답이 오지 않으면, 에러를 throw
    validateStatus: () => true, // 404, 500 이어도 throw하지 않고 응답 객체를 따로 받음 res.status로 상태를 알 수 있음. 중간에 /mine하다가 멈추는 것을 방지
  });
}

module.exports = { createHttpClient };

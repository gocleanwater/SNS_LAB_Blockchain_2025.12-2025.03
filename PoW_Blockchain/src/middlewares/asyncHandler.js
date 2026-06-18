// express-async-handler를 받아서 써도 되지만, 코드가 길지 않기에 그냥 구현
function asyncHandler(fn) {
  return function (req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = { asyncHandler };

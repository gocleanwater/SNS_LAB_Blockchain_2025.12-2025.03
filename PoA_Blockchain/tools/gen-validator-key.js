// 각 pi에서 1번씩 실행 후 .env 파일에 적기
// node tools/gen-validator-key.js
const crypto = require('crypto');

const { secp256k1 } = require('ethereum-cryptography/secp256k1');
const { bytesToHex } = require('ethereum-cryptography/utils');

(() => {
  let priv;
  while (true) {
    priv = crypto.randomBytes(32);
    if (secp256k1.utils.isValidPrivateKey(priv)) break;
  }

  const pubCompressed = secp256k1.getPublicKey(priv, true);

  console.log('VALIDATOR_PRIVKEY=' + bytesToHex(priv));
  console.log('VALIDATOR_ID=' + bytesToHex(pubCompressed));
})();

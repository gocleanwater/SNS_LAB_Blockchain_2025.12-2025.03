let secpModule;

function loadSecp() {
  if (secpModule) return secpModule;

  // ethereum-cryptography가 설치된 환경에서 아래 둘 중 하나로 로딩됨
  try {
    secpModule = require('ethereum-cryptography/secp256k1');
  } catch (e1) {
    secpModule = require('ethereum-cryptography/secp256k1.js');
  }
  return secpModule;
}

function toBytes(hex) {
  const v = (hex || '').trim().replace(/^0x/, '');
  if (!v) return Buffer.from([]);
  return Buffer.from(v, 'hex');
}

function toHex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

function getSecp() {
  const m = loadSecp();
  return m.secp256k1 || m;
}

function getPublicKeyHex(privateKeyHex, compressed = true) {
  const secp = getSecp();
  const priv = toBytes(privateKeyHex);
  if (!priv.length) return '';
  const pub = secp.getPublicKey(priv, compressed);
  return toHex(pub);
}

function signHashHex(hashHex, privateKeyHex) {
  const secp = getSecp();
  const msg = toBytes(hashHex);
  const priv = toBytes(privateKeyHex);
  if (msg.length !== 32) throw new Error('hashHex must be 32 bytes');
  if (!priv.length) return '';

  const sig = secp.sign(msg, priv);

  if (sig instanceof Uint8Array) return toHex(sig);
  if (sig && typeof sig.toCompactRawBytes === 'function') return toHex(sig.toCompactRawBytes());
  if (sig && typeof sig.toRawBytes === 'function') return toHex(sig.toRawBytes());

  throw new Error('Unknown signature type');
}

function verifySigHex(hashHex, signatureHex, publicKeyHex) {
  const secp = getSecp();
  const msg = toBytes(hashHex);
  const sig = toBytes(signatureHex);
  const pub = toBytes(publicKeyHex);

  if (msg.length !== 32) return false;
  if (!sig.length || !pub.length) return false;

  try {
    return secp.verify(sig, msg, pub) === true;
  } catch (e) {
    return false;
  }
}

module.exports = { getPublicKeyHex, signHashHex, verifySigHex };

function normalizeUrl(s) {
  const v = (s || '').trim();
  if (!v) return '';
  return v.endsWith('/') ? v.slice(0, -1) : v;
}

module.exports = { normalizeUrl };

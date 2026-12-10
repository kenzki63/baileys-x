// CommonJS bridge for legacy bot code.
// The canonical ESM implementation remains in tc-token-utils.js.
const TC_TOKEN_BUCKET_DURATION = 604800;

function shouldSendNewTcToken(senderTimestamp) {
  if (senderTimestamp === undefined) return true;
  const now = Math.floor(Date.now() / 1000);
  const currentBucket = Math.floor(now / TC_TOKEN_BUCKET_DURATION);
  const senderBucket = Math.floor(senderTimestamp / TC_TOKEN_BUCKET_DURATION);
  return currentBucket > senderBucket;
}

module.exports = { shouldSendNewTcToken };

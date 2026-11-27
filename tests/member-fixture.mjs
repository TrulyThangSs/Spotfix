import { createHash, randomBytes } from 'node:crypto';

// These integration tests exercise the real session lookup. Login verification
// itself runs against a signed test credential in access.test.mjs.
export function completedMember(database, memberId, {hostId = '', secure = true} = {}) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const subject = 'test-' + memberId;
  database.prepare('INSERT INTO forum_profiles(user_id, name) VALUES(?, ?)').run(memberId, memberId);
  database.prepare('INSERT INTO access_members(google_sub, member_id, onboarding_complete) VALUES(?, ?, 1)').run(subject, memberId);
  database.prepare('INSERT INTO access_sessions(token_hash, host_id, google_sub, expires_at) VALUES(?, ?, ?, ?)')
    .run(tokenHash, hostId, subject, Math.floor(Date.now() / 1000) + 3600);
  return (secure ? '__Host-' : 'dev_') + 'snap311_session=' + token;
}

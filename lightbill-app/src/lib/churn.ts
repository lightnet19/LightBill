/**
 * Disconnects and offline time from sessions in connection order: each gap
 * runs from one session's disconnect to the next session's connect, and a
 * last session that ended counts as offline until now. (The old loop compared
 * a session's own connect and disconnect times, so downtime was always 0.)
 */
export function sessionDowntime(
  sessions: { connectedAt: Date; disconnectedAt: Date | null }[],
  now: Date,
): { disconnectCount: number; totalDowntimeMinutes: number } {
  const sorted = [...sessions].sort((x, y) => x.connectedAt.getTime() - y.connectedAt.getTime());
  let disconnectCount = 0;
  let downMs = 0;
  sorted.forEach((sess, i) => {
    if (!sess.disconnectedAt) return;
    disconnectCount++;
    const until = sorted[i + 1]?.connectedAt ?? now;
    downMs += Math.max(0, until.getTime() - sess.disconnectedAt.getTime());
  });
  return { disconnectCount, totalDowntimeMinutes: Math.round(downMs / 60000) };
}

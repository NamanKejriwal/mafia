import { beforeEach, describe, expect, it } from 'vitest';
import { ClockSync } from '../../packages/client/src/net/clockSync.js';

describe('ClockSync', () => {
  let sync: ClockSync;

  beforeEach(() => {
    sync = new ClockSync();
  });

  it('starts at zero offset before any sample', () => {
    expect(sync.getOffsetMs()).toBe(0);
    expect(sync.getServerNow(1_000)).toBe(1_000);
  });

  it('snaps to midpoint RTT offset on the first sample', () => {
    // sent=1000, received=1200 => midpoint=1100, server=2100 => offset=+1000
    expect(sync.recordRttSample(1_000, 1_200, 2_100)).toBe(1_000);
    expect(sync.getOffsetMs()).toBe(1_000);
    expect(sync.getServerNow(5_000)).toBe(6_000);
  });

  it('smooths subsequent small RTT samples (0.7 prev + 0.3 sample)', () => {
    sync.recordRttSample(1_000, 1_100, 2_050); // +1000
    // next midpoint=2000, server=3200 => sample=+1200 => 0.7*1000 + 0.3*1200 = 1060
    expect(sync.recordRttSample(1_950, 2_050, 3_200)).toBe(1_060);
    expect(sync.getOffsetMs()).toBe(1_060);
  });

  it('snaps immediately on large RTT clock jumps (> 5000ms)', () => {
    sync.recordRttSample(1_000, 1_000, 2_000); // +1000
    // device woke from sleep: sample = +10000 (delta = 9000 > 5000)
    expect(sync.recordRttSample(5_000, 5_000, 15_000)).toBe(10_000);
    expect(sync.getOffsetMs()).toBe(10_000);
  });

  it('snaps first snapshot time and smooths subsequent small snapshot samples (0.8 / 0.2)', () => {
    expect(sync.recordSnapshotTime(5_500, 5_000)).toBe(500);
    // sample = 1000 => 0.8*500 + 0.2*1000 = 600
    expect(sync.recordSnapshotTime(11_000, 10_000)).toBe(600);
  });

  it('snaps immediately on large snapshot jumps (> 5000ms)', () => {
    sync.recordSnapshotTime(5_500, 5_000); // +500
    expect(sync.recordSnapshotTime(20_000, 5_000)).toBe(15_000);
  });

  it('computes clamped remaining ms and ceiling seconds left using offset', () => {
    sync.recordRttSample(0, 0, 1_000); // offset = +1000
    // local=4000 => serverNow=5000; target=7100 => remaining=2100 => secondsLeft=3
    expect(sync.computeRemainingMs(7_100, 4_000)).toBe(2_100);
    expect(sync.computeSecondsLeft(7_100, 4_000)).toBe(3);

    // past target clamps to 0
    expect(sync.computeRemainingMs(4_500, 4_000)).toBe(0);
    expect(sync.computeSecondsLeft(4_500, 4_000)).toBe(0);

    // null target returns 0
    expect(sync.computeRemainingMs(null, 4_000)).toBe(0);
    expect(sync.computeSecondsLeft(null, 4_000)).toBe(0);
  });

  it('resets back to unsynced zero state', () => {
    sync.recordRttSample(0, 0, 2_500);
    sync.reset();
    expect(sync.getOffsetMs()).toBe(0);
    expect(sync.recordSnapshotTime(4_200, 4_000)).toBe(200);
  });
});

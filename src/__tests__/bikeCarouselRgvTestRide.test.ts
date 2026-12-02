import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BIKES } from '../config/gameConfig.ts';
import {
  TEST_RIDE_DURATION_SECONDS,
  advanceToNextStage,
  completeCurrentStage,
  pauseGame,
  resumeGame,
  startNewGame,
  tickTestRideTimer
} from '../core/gameState.ts';
import {
  buildSeamlessLoopSamples,
  findSteadiestRevWindow
} from '../core/rgvAudioPrep.ts';
import { AudioManager } from '../gameplay/audioManager.ts';

const ROOT_DIR = fileURLToPath(new URL('../../', import.meta.url));

describe('RGV 2-Stroke Audio Prep Helpers & AudioManager', () => {
  it('builds a seamless equal-power loop with matching start/end phase & amplitude and RMS normalization', () => {
    const sampleRate = 8000;
    const freq = 200; // exact integer cycles per 0.05s
    const durSec = 1.0;
    const len = Math.floor(sampleRate * durSec);
    const src = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      src[i] = 0.25 * Math.sin((2 * Math.PI * freq * i) / sampleRate);
    }

    const loop = buildSeamlessLoopSamples(src, sampleRate, 0.1, 0.6, 0.08, 0.2);
    expect(loop.length).toBeGreaterThan(sampleRate * 0.35);

    const wrapDiff = Math.abs(loop[loop.length - 1] - loop[0]);
    const maxStep = Math.max(
      ...Array.from({ length: loop.length - 1 }, (_, idx) => Math.abs(loop[idx + 1] - loop[idx]))
    );
    expect(wrapDiff).toBeLessThanOrEqual(maxStep * 1.15);

    let sumSq = 0;
    for (let i = 0; i < loop.length; i++) sumSq += loop[i] * loop[i];
    const outRms = Math.sqrt(sumSq / loop.length);
    expect(outRms).toBeCloseTo(0.2, 1);
  });

  it('finds the steadiest high-RPM window while avoiding quiet gaps between throttle blips', () => {
    const sampleRate = 4000;
    const durSec = 4.0;
    const src = new Float32Array(sampleRate * durSec);

    // 0.2s..1.4s: choppy intermittent blips with quiet gaps
    for (let i = Math.floor(0.2 * sampleRate); i < Math.floor(1.4 * sampleRate); i++) {
      const t = i / sampleRate;
      const pulse = Math.sin(2 * Math.PI * 3.5 * t) > 0.35 ? 0.45 : 0.02;
      src[i] = pulse * Math.sin(2 * Math.PI * 160 * t);
    }

    // 2.0s..3.2s: steady sustained high-RPM 2-stroke rev tone
    for (let i = Math.floor(2.0 * sampleRate); i < Math.floor(3.2 * sampleRate); i++) {
      const t = i / sampleRate;
      src[i] = 0.42 * Math.sin(2 * Math.PI * 240 * t);
    }

    const best = findSteadiestRevWindow(src, sampleRate, 0.2, 3.6, 0.36, 0.04);
    expect(best.startSec).toBeGreaterThanOrEqual(1.95);
    expect(best.endSec).toBeLessThanOrEqual(3.25);
    expect(best.rms).toBeGreaterThan(0.25);
    expect(best.stability).toBeGreaterThan(0.9);
  });

  it('steps through 6 gears on two_stroke profile with throttle & braking telemetry', () => {
    const audio = new AudioManager();
    audio.setEngineProfile('two_stroke');

    const idle = (() => {
      audio.updateEngine(0, true, { speed: 0, isBraking: false, isAccelerating: false });
      return audio.getEngineTelemetry();
    })();
    expect(idle.profile).toBe('two_stroke');
    expect(idle.gear).toBe(1);
    expect(idle.estimatedGain).toBeGreaterThan(0.03);

    const gears: number[] = [];
    for (const ratio of [0.1, 0.25, 0.42, 0.6, 0.78, 0.95]) {
      audio.updateEngine(ratio, true, {
        speed: ratio * BIKES.suzuki_rgv.maxSpeed,
        isBraking: false,
        isAccelerating: true
      });
      const t = audio.getEngineTelemetry();
      gears.push(t.gear);
      expect(t.estimatedGain).toBeGreaterThan(0.05);
    }
    expect(gears).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('1-Minute Unowned Test Ride Timer & State Transitions', () => {
  it('enforces exact 60s countdown, pauses cleanly, preserves across stage_clear, and ends at test_ride_over', () => {
    expect(TEST_RIDE_DURATION_SECONDS).toBe(60);

    let state = startNewGame('suzuki_rgv', 'medium', 1, true);
    expect(state.isTestRide).toBe(true);
    expect(state.testRideRemainingSeconds).toBe(60);
    expect(state.testRideExpired).toBe(false);

    // Tick 25s while playing
    const t1 = tickTestRideTimer(state, 25);
    state = t1.state;
    expect(t1.expiredNow).toBe(false);
    expect(state.screen).toBe('playing');
    expect(state.testRideRemainingSeconds).toBe(35);

    // Pause immunity: timer must NOT tick while paused
    state = pauseGame(state);
    const pausedTick = tickTestRideTimer(state, 20);
    expect(pausedTick.expiredNow).toBe(false);
    expect(pausedTick.state.testRideRemainingSeconds).toBe(35);
    state = resumeGame(pausedTick.state);

    // Clear stage 1 -> advance to stage 2 preserves remaining test-ride time
    const cleared = completeCurrentStage(state);
    expect(cleared.completed).toBe(true);
    expect(cleared.state.screen).toBe('stage_clear');
    expect(cleared.state.testRideRemainingSeconds).toBe(35);
    state = advanceToNextStage(cleared.state);
    expect(state.screen).toBe('playing');
    expect(state.stageId).toBe(2);
    expect(state.isTestRide).toBe(true);
    expect(state.testRideRemainingSeconds).toBe(35);

    // Remaining 35s expires cleanly into 'test_ride_over' with speed = 0
    const finalTick = tickTestRideTimer(state, 35);
    expect(finalTick.expiredNow).toBe(true);
    expect(finalTick.state.screen).toBe('test_ride_over');
    expect(finalTick.state.testRideExpired).toBe(true);
    expect(finalTick.state.testRideRemainingSeconds).toBe(0);
    expect(finalTick.state.speed).toBe(0);
  });

  it('does not start a countdown timer on owned-bike normal runs', () => {
    const owned = startNewGame('honda', 'medium', 1, false);
    expect(owned.isTestRide).toBe(false);
    expect(owned.testRideRemainingSeconds).toBe(0);
    const ticked = tickTestRideTimer(owned, 30);
    expect(ticked.expiredNow).toBe(false);
    expect(ticked.state.screen).toBe('playing');
  });
});

describe('Single-Bike Sliding Carousel & Test-Ride DOM Contracts', () => {
  it('replaces fixed 2-bike .bike-grid with dynamic single-bike carousel and test-ride overlay DOM', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

    expect(html).not.toContain('class="bike-grid"');
    expect(html).toContain('id="bike-carousel"');
    expect(html).toContain('id="bike-carousel-viewport"');
    expect(html).toContain('id="bike-carousel-track"');
    expect(html).toContain('id="bike-carousel-counter"');
    expect(html).toContain('id="btn-bike-prev"');
    expect(html).toContain('id="btn-bike-next"');
    expect(html).toContain('id="bike-carousel-dots"');
    expect(html).toContain('id="hud-test-ride-badge"');
    expect(html).toContain('id="screen-test-ride-over"');
    expect(html).toContain('id="btn-test-over-shop"');
    expect(html).toContain('id="btn-test-over-retry"');
    expect(html).toContain('id="btn-test-over-menu"');
    expect(Object.keys(BIKES).length).toBeGreaterThanOrEqual(4);
  });
});

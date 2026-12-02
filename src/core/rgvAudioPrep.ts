/**
 * Pure PCM audio helpers for preparing seamless equal-power loops and finding
 * the steadiest high-RPM rev window from the sampled Suzuki RGV 120 recording.
 */

export interface SteadiestRevWindow {
  startSec: number;
  endSec: number;
  rms: number;
  stability: number;
}

/**
 * Extracts `[startSec, endSec]` from `source`, folds the tail into the head
 * via equal-power cosine/sine crossfade (`fadeSec`) so loop wrap-around has zero click,
 * and applies gentle RMS normalization (clamped gain 0.4..2.8, peak-protected <= 0.96).
 */
export function buildSeamlessLoopSamples(
  source: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number,
  fadeSec: number,
  targetRms?: number
): Float32Array {
  if (source.length === 0 || sampleRate <= 0) {
    return new Float32Array(0);
  }

  const maxIdx = source.length;
  const startIdx = Math.max(0, Math.min(maxIdx - 2, Math.floor(startSec * sampleRate)));
  const rawEndIdx = Math.max(startIdx + 2, Math.min(maxIdx, Math.floor(endSec * sampleRate)));
  const sliceLen = rawEndIdx - startIdx;
  const requestedFade = Math.max(0, Math.floor(fadeSec * sampleRate));
  const fadeSamples = Math.min(requestedFade, Math.floor(sliceLen * 0.3));
  const outLen = Math.max(1, sliceLen - fadeSamples);

  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    out[i] = source[startIdx + i];
  }

  if (fadeSamples > 0) {
    const tailOffset = startIdx + outLen;
    for (let i = 0; i < fadeSamples; i++) {
      const t = (i + 0.5) / fadeSamples;
      const headWeight = Math.sin(t * Math.PI * 0.5);
      const tailWeight = Math.cos(t * Math.PI * 0.5);
      out[i] = source[startIdx + i] * headWeight + source[tailOffset + i] * tailWeight;
    }
  }

  if (targetRms !== undefined && targetRms > 0) {
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < outLen; i++) {
      const v = out[i];
      const abs = v < 0 ? -v : v;
      if (abs > peak) peak = abs;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / outLen);
    if (rms > 1e-6) {
      let gain = Math.max(0.4, Math.min(2.8, targetRms / rms));
      if (peak * gain > 0.96) {
        gain = 0.96 / peak;
      }
      for (let i = 0; i < outLen; i++) {
        out[i] *= gain;
      }
    }
  }

  return out;
}

/**
 * Scans overlapping windows inside `[searchStartSec, searchEndSec]` and picks the
 * continuous high-RPM window with maximum energy, sub-frame stability, and crisp ZCR
 * (avoiding quiet gaps or drop-offs between throttle blips).
 */
export function findSteadiestRevWindow(
  source: Float32Array,
  sampleRate: number,
  searchStartSec: number,
  searchEndSec: number,
  windowSec = 0.36,
  stepSec = 0.04
): SteadiestRevWindow {
  if (source.length < 16 || sampleRate <= 0) {
    return { startSec: 0, endSec: Math.max(0.05, windowSec), rms: 0, stability: 0 };
  }

  const totalDur = source.length / sampleRate;
  const safeWindowSec = Math.max(0.05, Math.min(windowSec, totalDur));
  const safeStartSec = Math.max(0, Math.min(searchStartSec, totalDur - safeWindowSec));
  const safeEndSec = Math.max(safeStartSec + safeWindowSec, Math.min(searchEndSec, totalDur));

  const winSamples = Math.max(12, Math.floor(safeWindowSec * sampleRate));
  const stepSamples = Math.max(1, Math.floor(Math.max(0.01, stepSec) * sampleRate));
  const minIdx = Math.floor(safeStartSec * sampleRate);
  const maxStartIdx = Math.max(minIdx, Math.floor(safeEndSec * sampleRate) - winSamples);

  const subFrameCount = 6;
  const subLen = Math.max(1, Math.floor(winSamples / subFrameCount));

  let bestScore = -1;
  let bestResult: SteadiestRevWindow = {
    startSec: minIdx / sampleRate,
    endSec: (minIdx + winSamples) / sampleRate,
    rms: 0,
    stability: 0
  };

  for (let start = minIdx; start <= maxStartIdx; start += stepSamples) {
    let sumSq = 0;
    let zeroCrossings = 0;
    let prevSample = source[start];
    const subRms: number[] = [];

    for (let f = 0; f < subFrameCount; f++) {
      const fStart = start + f * subLen;
      const fEnd = f === subFrameCount - 1 ? start + winSamples : Math.min(start + winSamples, fStart + subLen);
      let fSumSq = 0;
      for (let i = fStart; i < fEnd; i++) {
        const s = source[i];
        fSumSq += s * s;
        if ((s >= 0 && prevSample < 0) || (s < 0 && prevSample >= 0)) {
          zeroCrossings += 1;
        }
        prevSample = s;
      }
      sumSq += fSumSq;
      const count = Math.max(1, fEnd - fStart);
      subRms.push(Math.sqrt(fSumSq / count));
    }

    const totalRms = Math.sqrt(sumSq / winSamples);
    let meanSubRms = 0;
    for (const r of subRms) meanSubRms += r;
    meanSubRms /= subRms.length;

    let variance = 0;
    for (const r of subRms) {
      const d = r - meanSubRms;
      variance += d * d;
    }
    const std = Math.sqrt(variance / subRms.length);
    const cv = meanSubRms > 1e-6 ? std / meanSubRms : 10;
    const stability = 1 / (1 + 2.5 * cv);

    const zcrPerSec = zeroCrossings / Math.max(0.01, winSamples / sampleRate);
    const zcrNorm = zcrPerSec / 1800; // crisp high-RPM 2-stroke tonal harmonic density
    const score = meanSubRms * stability * (0.6 + 0.4 * Math.min(1, zcrNorm));

    if (score > bestScore) {
      bestScore = score;
      bestResult = {
        startSec: start / sampleRate,
        endSec: (start + winSamples) / sampleRate,
        rms: totalRms,
        stability
      };
    }
  }

  return bestResult;
}

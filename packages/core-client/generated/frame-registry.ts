// ── unikit generated ────────────────────────────────────────
// File:   frame-registry.ts
// Source: schema.json (single source of truth for this file)
// Regen:  rustra codegen --config unikit.json
// Stage:  schema → ts codec renderer
// DO NOT EDIT — changes will be overwritten and fail codegen --check.
// ────────────────────────────────────────────────────────────

import { applyUserPolicyComplexCodec, confirmArtifactComplexCodec, connectSourceComplexCodec, disconnectSourceComplexCodec, dismissArtifactComplexCodec, getCompilerPayloadCodec, getSnapshotComplexCodec, ingestSamplesComplexCodec, initStoreComplexCodec, removeUserPolicyComplexCodec, reorderPinnedComplexCodec, rollbackArtifactComplexCodec, simulateGrowthEventComplexCodec, submitCompiledArtifactComplexCodec } from './frame-codecs.js';

export const frameRegistry = new Map<string, import('@unikit-bridge/rustra/types').FrameCodec<any, any>>([
  // route: complex
  ['applyUserPolicy', applyUserPolicyComplexCodec],
  // route: complex
  ['confirmArtifact', confirmArtifactComplexCodec],
  // route: complex
  ['connectSource', connectSourceComplexCodec],
  // route: complex
  ['disconnectSource', disconnectSourceComplexCodec],
  // route: complex
  ['dismissArtifact', dismissArtifactComplexCodec],
  // route: postcard
  ['getCompilerPayload', getCompilerPayloadCodec],
  // route: complex
  ['getSnapshot', getSnapshotComplexCodec],
  // route: complex
  ['ingestSamples', ingestSamplesComplexCodec],
  // route: complex
  ['initStore', initStoreComplexCodec],
  // route: complex
  ['removeUserPolicy', removeUserPolicyComplexCodec],
  // route: complex
  ['reorderPinned', reorderPinnedComplexCodec],
  // route: complex
  ['rollbackArtifact', rollbackArtifactComplexCodec],
  // route: complex
  ['simulateGrowthEvent', simulateGrowthEventComplexCodec],
  // route: complex
  ['submitCompiledArtifact', submitCompiledArtifactComplexCodec],
]);

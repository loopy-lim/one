// ── unikit generated ────────────────────────────────────────
// File:   frame-codecs.ts
// Source: schema.json (single source of truth for this file)
// Regen:  rustra codegen --config unikit.json
// Stage:  schema → ts codec renderer
// DO NOT EDIT — changes will be overwritten and fail codegen --check.
// ────────────────────────────────────────────────────────────

// ── postcard wire format helpers ─────────────────────────────

const _dvScratchBuf = new ArrayBuffer(8);
const _dvScratch = new DataView(_dvScratchBuf);
const _dvScratchU8 = new Uint8Array(_dvScratchBuf);

function _pcEncodeVarint(n: number): Uint8Array {
  n = Math.floor(n);
  if (n < 0) throw new Error('varint must be non-negative: ' + n);
  if (n === 0) return new Uint8Array([0]);
  const bytes: number[] = [];
  while (n > 0) {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b += 128;
    bytes.push(b);
  }
  return new Uint8Array(bytes);
}

function _pcDecodeVarint(buf: Uint8Array, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let multiplier = 1;
  let bytesRead = 0;
  while (true) {
    const b = buf[offset + bytesRead];
    if (b === undefined) throw new Error('unikit: varint out of bounds (offset ' + (offset + bytesRead) + ')');
    value += (b & 0x7f) * multiplier;
    bytesRead++;
    if ((b & 0x80) === 0) break;
    multiplier *= 128;
    if (bytesRead > 10) throw new Error('unikit: varint too long (offset ' + (offset + bytesRead) + ')');
  }
  return { value, bytesRead };
}

function _pcEncodeZigzag(n: number): number { return n >= 0 ? n * 2 : -n * 2 - 1; }
function _pcDecodeZigzag(n: number): number {
  const negative = n % 2 === 1;
  const magnitude = Math.floor(n / 2);
  return negative ? -magnitude - 1 : magnitude;
}
function _pcEncodeZigzagVarint(n: number): Uint8Array { return _pcEncodeVarint(_pcEncodeZigzag(n)); }
function _pcDecodeZigzagVarint(buf: Uint8Array, offset: number): { value: number; bytesRead: number } {
  const { value, bytesRead } = _pcDecodeVarint(buf, offset);
  return { value: _pcDecodeZigzag(value), bytesRead };
}

const _pcI64Min = -(2n ** 63n);
const _pcI64Max = 2n ** 63n - 1n;

function _pcEncodeVarint64(v: number | bigint): Uint8Array {
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return _pcEncodeVarint(v);
  let value = BigInt(v);
  if (value < 0n) throw new Error('varint must be non-negative: ' + value.toString());
  if (value > 0xffffffffffffffffn) throw new Error('varint exceeds u64 range: ' + value.toString());
  const bytes: number[] = [];
  do {
    let next = Number(value & 0x7fn);
    value >>= 7n;
    if (value !== 0n) next |= 0x80;
    bytes.push(next);
  } while (value !== 0n);
  return new Uint8Array(bytes);
}

function _pcDecodeVarint64(buf: Uint8Array, offset: number): { value: number | bigint; bytesRead: number } {
  let num = 0;
  let multiplier = 1;
  let big = 0n;
  let bytesRead = 0;
  while (true) {
    const b = buf[offset + bytesRead];
    if (b === undefined) throw new Error('unikit: varint out of bounds (offset ' + (offset + bytesRead) + ')');
    bytesRead++;
    if (bytesRead <= 7) {
      num += (b & 0x7f) * multiplier;
      multiplier *= 128;
      if ((b & 0x80) === 0) return { value: num, bytesRead };
    } else {
      if (bytesRead === 8) big = BigInt(num);
      big |= BigInt(b & 0x7f) << BigInt(7 * (bytesRead - 1));
      if ((b & 0x80) === 0) {
        if (bytesRead === 10 && (b & 0x7f) > 0x01) throw new Error('unikit: varint exceeds 64 bits (offset ' + (offset + bytesRead) + ')');
        const asNumber = Number(big);
        return { value: Number.isSafeInteger(asNumber) ? asNumber : big, bytesRead };
      }
    }
    if (bytesRead >= 10) throw new Error('unikit: varint too long (offset ' + (offset + bytesRead) + ')');
  }
}

function _pcEncodeZigzag64(v: number | bigint): Uint8Array {
  const n = BigInt(v);
  if (n < _pcI64Min || n > _pcI64Max) throw new Error('zigzag64 input outside i64 range: ' + n.toString());
  return _pcEncodeVarint64((n << 1n) ^ (n >> 63n));
}
function _pcDecodeZigzag64(v: number | bigint): number | bigint {
  const decoded = (BigInt(v) >> 1n) ^ -(BigInt(v) & 1n);
  const asNumber = Number(decoded);
  return Number.isSafeInteger(asNumber) ? asNumber : decoded;
}

function _pcConcatUint8Arrays(arrays: Uint8Array[]): Uint8Array {
  let totalLen = 0;
  for (const a of arrays) totalLen += a.length;
  const result = new Uint8Array(totalLen);
  let offset = 0;
  for (const a of arrays) { result.set(a, offset); offset += a.length; }
  return result;
}

function _utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff) {
      const low = s.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (low - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

function _utf8Decode(bytes: Uint8Array, start: number, end: number): string {
  // end 가 버퍼를 넘으면 즉시 실패 — 잘린 프레임에서 while (i < end) 가
  // undefined 바이트를 수없이 돌아 런타임이 멈추는 것을 막는다. 오류는
  // 'unikit: <원인> (offset N)' 계약(postcard-primitive 주석)으로 보고한다 —
  // 읽으려다 만 지점(end)이 실패 경계다.
  if (end > bytes.length) throw new Error('unikit: string out of bounds (offset ' + end + ')');
  let s = ''; let i = start;
  while (i < end) {
    // 리드 바이트는 i < end <= bytes.length 로 항상 존재한다(함수 머리의
    // bounds 검사). 연속 바이트는 잘린 시퀀스에서 undefined 일 수 있어
    // ?? 0 으로 기존 강제 변환(undefined & 0x3f === 0)과 동일하게 읽는다.
    const b = bytes[i]!;
    if (b < 0x80) { s += String.fromCharCode(b); i += 1; }
    else if ((b & 0xe0) === 0xc0) { s += String.fromCharCode(((b & 0x1f) << 6) | ((bytes[i + 1] ?? 0) & 0x3f)); i += 2; }
    else if ((b & 0xf0) === 0xe0) { s += String.fromCharCode(((b & 0x0f) << 12) | (((bytes[i + 1] ?? 0) & 0x3f) << 6) | ((bytes[i + 2] ?? 0) & 0x3f)); i += 3; }
    else if ((b & 0xf8) === 0xf0) { const cp = ((b & 0x07) << 18) | (((bytes[i + 1] ?? 0) & 0x3f) << 12) | (((bytes[i + 2] ?? 0) & 0x3f) << 6) | ((bytes[i + 3] ?? 0) & 0x3f); const adj = cp - 0x10000; s += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff)); i += 4; }
    else i += 1;
  }
  return s;
}

function _pcEncodeString(s: string): Uint8Array { const bytes = _utf8Encode(s); return _pcConcatUint8Arrays([_pcEncodeVarint(bytes.length), bytes]); }
function _pcDecodeString(buf: Uint8Array, offset: number): { value: string; bytesRead: number } {
  const len = _pcDecodeVarint(buf, offset); const start = offset + len.bytesRead; const end = start + len.value;
  return { value: _utf8Decode(buf, start, end), bytesRead: len.bytesRead + len.value };
}

function _pcEncodeF64(n: number): Uint8Array { const buf = new ArrayBuffer(8); new DataView(buf).setFloat64(0, n, true); return new Uint8Array(buf); }
function _pcDecodeF64(buf: Uint8Array, offset: number): { value: number; bytesRead: number } { return { value: new DataView(buf.buffer, buf.byteOffset + offset, 8).getFloat64(0, true), bytesRead: 8 }; }
function _pcEncodeF32(n: number): Uint8Array { const buf = new ArrayBuffer(4); new DataView(buf).setFloat32(0, n, true); return new Uint8Array(buf); }
function _pcDecodeF32(buf: Uint8Array, offset: number): { value: number; bytesRead: number } { return { value: new DataView(buf.buffer, buf.byteOffset + offset, 4).getFloat32(0, true), bytesRead: 4 }; }

import { createComplexCodec } from '@unikit-bridge/rustra/types';
import type { FrameCodec, UnikitError, ComplexSchema } from '@unikit-bridge/rustra/types';
import type { A2UIChildNode, A2UINode, AlertConditionSpec, AppSnapshot, ApplyUserPolicyInput, ArtifactIdInput, ArtifactSummary, CompilerMetricSummary, CompilerPayload, CompilerRun, CompilerSettings, CompilerState, ConnectSourceInput, DailyCountItem, DimensionFilter, DisconnectSourceInput, DismissArtifactInput, EmptyInput, GroupedSeriesItem, GrowthArtifact, HydratedArtifact, HydratedQueryResult, IngestSamplesInput, InitStoreInput, MetricCatalogItem, MetricQuerySpec, NormalizedMetricSample, NotificationBudgetStatus, PairedPoint, RecordCompilerRunInput, RemoveUserPolicyInput, ReorderPinnedInput, SimulateGrowthEventInput, SubmitCompiledInput, SubmitCompiledOutput, SuggestedAction, TimeSeriesPoint, TriggerEvaluation, UpdateCompilerSettingsInput, UserPolicyRule } from './types.js';

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const applyUserPolicyComplexCodec: FrameCodec<ApplyUserPolicyInput, AppSnapshot> = createComplexCodec<ApplyUserPolicyInput, AppSnapshot>({
  commandId: 11,
  execution: "sync",
  inputSchema: {"title":"ApplyUserPolicyInput","type":"object","required":["actionType","parameters","relatedMetricKeys","summary"],"properties":{"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"artifactId":{"type":["string","null"]}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const applyUserPolicyCodec = applyUserPolicyComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const confirmArtifactComplexCodec: FrameCodec<ArtifactIdInput, AppSnapshot> = createComplexCodec<ArtifactIdInput, AppSnapshot>({
  commandId: 7,
  execution: "sync",
  inputSchema: {"title":"ArtifactIdInput","type":"object","required":["artifactId"],"properties":{"artifactId":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const confirmArtifactCodec = confirmArtifactComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const connectSourceComplexCodec: FrameCodec<ConnectSourceInput, AppSnapshot> = createComplexCodec<ConnectSourceInput, AppSnapshot>({
  commandId: 3,
  execution: "sync",
  inputSchema: {"title":"ConnectSourceInput","type":"object","required":["seedDays","source"],"properties":{"source":{"type":"string"},"seedDays":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const connectSourceCodec = connectSourceComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const disconnectSourceComplexCodec: FrameCodec<DisconnectSourceInput, AppSnapshot> = createComplexCodec<DisconnectSourceInput, AppSnapshot>({
  commandId: 4,
  execution: "sync",
  inputSchema: {"title":"DisconnectSourceInput","type":"object","required":["source"],"properties":{"source":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const disconnectSourceCodec = disconnectSourceComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const dismissArtifactComplexCodec: FrameCodec<DismissArtifactInput, AppSnapshot> = createComplexCodec<DismissArtifactInput, AppSnapshot>({
  commandId: 9,
  execution: "sync",
  inputSchema: {"title":"DismissArtifactInput","type":"object","required":["artifactId","rejectPattern"],"properties":{"artifactId":{"type":"string"},"rejectPattern":{"type":"boolean"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const dismissArtifactCodec = dismissArtifactComplexCodec;

export const getCompilerPayloadCodec: FrameCodec<EmptyInput, CompilerPayload> = {
  commandId: 13,
  execution: "sync",

  encode(args: EmptyInput): ArrayBuffer {
    // [cmd_id: u16 LE][postcard(EmptyInput)]
    const parts: Uint8Array[] = [];
    const cmdId = new Uint8Array(2);
    new DataView(cmdId.buffer).setUint16(0, 13, true);
    parts.push(cmdId);
    return _pcConcatUint8Arrays(parts).buffer as ArrayBuffer;
  },

  encodeInto(args: EmptyInput, reuse?: Uint8Array): Uint8Array {
    let out = reuse ?? new Uint8Array(64);
    let w = 0;
    const ensure = (need: number) => {
      if (w + need <= out.length) return;
      const grown = new Uint8Array(Math.max(out.length * 2, w + need));
      grown.set(out.subarray(0, w));
      out = grown;
    };
    ensure(2);
    out[w++] = 13; out[w++] = 0;
    return out.subarray(0, w);
  },

  decode(buf: ArrayBuffer | ArrayBufferView): { ok: boolean; result?: CompilerPayload; error?: UnikitError } {
    // caller-buffer 뷰(Uint8Array subarray 등)도 받는다 — node-loop 가 왕복당
    // 사본 없이 프레임 뷰를 그대로 넘긴다. DataView 는 ArrayBuffer 만 받으므로
    // (buf.buffer, byteOffset) 로 정규화한다.
    const isView = ArrayBuffer.isView(buf);
    const u8 = isView
      ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
      : new Uint8Array(buf);
    const view = isView
      ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      : new DataView(buf);
    if (view.byteLength < 8) return { ok: false, error: { code: 'invoke.too_short', message: 'response too short' } };
    if (u8[0] !== 1) {
      let err: UnikitError = { code: 'invoke.failed', message: 'invoke failed' };
      try {
        const errLen = view.getUint16(8, true);
        if (errLen > 0) {
          // postcard({ code: String, message: String })
          const c = _pcDecodeString(u8, 10);
          const m = _pcDecodeString(u8, 10 + c.bytesRead);
          err = { code: c.value, message: m.value };
        }
      } catch {
        // 잘린/뒤틀린 에러 프레임 — 기본 err 를 유지한다.
      }
      return { ok: false, error: err };
    }
    // Decode postcard from offset 8
    let offset = 8;
    const result: Partial<CompilerPayload> = {};
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: CompilerMetricSummary[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _obj: CompilerMetricSummary = {} as CompilerMetricSummary;
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.metricKey = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.displayName = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.domain = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.unit = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.defaultAggregation = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _len = _pcDecodeVarint(u8, offset);
          offset += _len.bytesRead;
          const _arr: string[] = new Array(_len.value);
          for (let _i = 0; _i < _len.value; _i++) {
            const _v = _pcDecodeString(u8, offset);
            _arr[_i] = _v.value;
            offset += _v.bytesRead;
          }
          _obj.dimensions = _arr;
        }
        {
          const _len = _pcDecodeVarint(u8, offset);
          offset += _len.bytesRead;
          const _arr: string[] = new Array(_len.value);
          for (let _i = 0; _i < _len.value; _i++) {
            const _v = _pcDecodeString(u8, offset);
            _arr[_i] = _v.value;
            offset += _v.bytesRead;
          }
          _obj.recommendedPrimitives = _arr;
        }
        {
          const _v = _pcDecodeVarint(u8, offset);
          _obj.sampleDays = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeF64(u8, offset);
          _obj.latestValue = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeF64(u8, offset);
          _obj.sevenDayAvg = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeF64(u8, offset);
          _obj.zScore = _v.value;
          offset += _v.bytesRead;
        }
        _arr[_i] = _obj;
      }
      result.connectedMetrics = _arr;
    }
    {
      const _v = _pcDecodeString(u8, offset);
      result.today = _v.value;
      offset += _v.bytesRead;
    }
    {
      const _v = _pcDecodeVarint(u8, offset);
      result.evolutionStage = _v.value;
      offset += _v.bytesRead;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: ArtifactSummary[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _obj: ArtifactSummary = {} as ArtifactSummary;
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.id = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeVarint(u8, offset);
          _obj.version = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.status = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.target = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.title = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.component = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _len = _pcDecodeVarint(u8, offset);
          offset += _len.bytesRead;
          const _arr: string[] = new Array(_len.value);
          for (let _i = 0; _i < _len.value; _i++) {
            const _v = _pcDecodeString(u8, offset);
            _arr[_i] = _v.value;
            offset += _v.bytesRead;
          }
          _obj.metricKeys = _arr;
        }
        _arr[_i] = _obj;
      }
      result.activeArtifacts = _arr;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: ArtifactSummary[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _obj: ArtifactSummary = {} as ArtifactSummary;
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.id = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeVarint(u8, offset);
          _obj.version = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.status = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.target = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.title = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.component = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _len = _pcDecodeVarint(u8, offset);
          offset += _len.bytesRead;
          const _arr: string[] = new Array(_len.value);
          for (let _i = 0; _i < _len.value; _i++) {
            const _v = _pcDecodeString(u8, offset);
            _arr[_i] = _v.value;
            offset += _v.bytesRead;
          }
          _obj.metricKeys = _arr;
        }
        _arr[_i] = _obj;
      }
      result.pendingArtifacts = _arr;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: ArtifactSummary[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _obj: ArtifactSummary = {} as ArtifactSummary;
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.id = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeVarint(u8, offset);
          _obj.version = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.status = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.target = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.title = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _v = _pcDecodeString(u8, offset);
          _obj.component = _v.value;
          offset += _v.bytesRead;
        }
        {
          const _len = _pcDecodeVarint(u8, offset);
          offset += _len.bytesRead;
          const _arr: string[] = new Array(_len.value);
          for (let _i = 0; _i < _len.value; _i++) {
            const _v = _pcDecodeString(u8, offset);
            _arr[_i] = _v.value;
            offset += _v.bytesRead;
          }
          _obj.metricKeys = _arr;
        }
        _arr[_i] = _obj;
      }
      result.dismissedArtifacts = _arr;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: string[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _v = _pcDecodeString(u8, offset);
        _arr[_i] = _v.value;
        offset += _v.bytesRead;
      }
      result.policyRules = _arr;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: string[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _v = _pcDecodeString(u8, offset);
        _arr[_i] = _v.value;
        offset += _v.bytesRead;
      }
      result.allowedPrimitives = _arr;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: string[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _v = _pcDecodeString(u8, offset);
        _arr[_i] = _v.value;
        offset += _v.bytesRead;
      }
      result.osWidgetPrimitives = _arr;
    }
    {
      result.rawTelemetryIncluded = u8[offset] === 1;
      offset += 1;
    }
    return { ok: true, result: result as CompilerPayload };
  },
};

export const getCompilerStateCodec: FrameCodec<EmptyInput, CompilerState> = {
  commandId: 15,
  execution: "sync",

  encode(args: EmptyInput): ArrayBuffer {
    // [cmd_id: u16 LE][postcard(EmptyInput)]
    const parts: Uint8Array[] = [];
    const cmdId = new Uint8Array(2);
    new DataView(cmdId.buffer).setUint16(0, 15, true);
    parts.push(cmdId);
    return _pcConcatUint8Arrays(parts).buffer as ArrayBuffer;
  },

  encodeInto(args: EmptyInput, reuse?: Uint8Array): Uint8Array {
    let out = reuse ?? new Uint8Array(64);
    let w = 0;
    const ensure = (need: number) => {
      if (w + need <= out.length) return;
      const grown = new Uint8Array(Math.max(out.length * 2, w + need));
      grown.set(out.subarray(0, w));
      out = grown;
    };
    ensure(2);
    out[w++] = 15; out[w++] = 0;
    return out.subarray(0, w);
  },

  decode(buf: ArrayBuffer | ArrayBufferView): { ok: boolean; result?: CompilerState; error?: UnikitError } {
    // caller-buffer 뷰(Uint8Array subarray 등)도 받는다 — node-loop 가 왕복당
    // 사본 없이 프레임 뷰를 그대로 넘긴다. DataView 는 ArrayBuffer 만 받으므로
    // (buf.buffer, byteOffset) 로 정규화한다.
    const isView = ArrayBuffer.isView(buf);
    const u8 = isView
      ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
      : new Uint8Array(buf);
    const view = isView
      ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      : new DataView(buf);
    if (view.byteLength < 8) return { ok: false, error: { code: 'invoke.too_short', message: 'response too short' } };
    if (u8[0] !== 1) {
      let err: UnikitError = { code: 'invoke.failed', message: 'invoke failed' };
      try {
        const errLen = view.getUint16(8, true);
        if (errLen > 0) {
          // postcard({ code: String, message: String })
          const c = _pcDecodeString(u8, 10);
          const m = _pcDecodeString(u8, 10 + c.bytesRead);
          err = { code: c.value, message: m.value };
        }
      } catch {
        // 잘린/뒤틀린 에러 프레임 — 기본 err 를 유지한다.
      }
      return { ok: false, error: err };
    }
    // Decode postcard from offset 8
    let offset = 8;
    const result: Partial<CompilerState> = {};
    {
      const _obj: CompilerSettings = {} as CompilerSettings;
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.mode = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.baseUrl = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.apiKey = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.model = _v.value;
        offset += _v.bytesRead;
      }
      {
        _obj.autoGrow = u8[offset] === 1;
        offset += 1;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.updatedAt = _v.value;
        offset += _v.bytesRead;
      }
      result.settings = _obj;
    }
    {
      result.ready = u8[offset] === 1;
      offset += 1;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: string[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _v = _pcDecodeString(u8, offset);
        _arr[_i] = _v.value;
        offset += _v.bytesRead;
      }
      result.issues = _arr;
    }
    {
      const _tag = u8[offset];
      offset += 1;
      if (_tag === 0) {
        result.lastRun = null;
      } else {
        {
          const _obj: CompilerRun = {} as CompilerRun;
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.trigger = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.outcome = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.detail = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.createdAt = _v.value;
            offset += _v.bytesRead;
          }
          result.lastRun = _obj;
        }
      }
    }
    {
      const _v = _pcDecodeVarint(u8, offset);
      result.autoRunsToday = _v.value;
      offset += _v.bytesRead;
    }
    return { ok: true, result: result as CompilerState };
  },
};

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const getSnapshotComplexCodec: FrameCodec<EmptyInput, AppSnapshot> = createComplexCodec<EmptyInput, AppSnapshot>({
  commandId: 2,
  execution: "sync",
  inputSchema: {"title":"EmptyInput","type":"object"} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const getSnapshotCodec = getSnapshotComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const ingestSamplesComplexCodec: FrameCodec<IngestSamplesInput, AppSnapshot> = createComplexCodec<IngestSamplesInput, AppSnapshot>({
  commandId: 5,
  execution: "sync",
  inputSchema: {"title":"IngestSamplesInput","type":"object","required":["runTriggers","samples"],"properties":{"samples":{"type":"array","items":{"$ref":"#/definitions/NormalizedMetricSample"}},"runTriggers":{"type":"boolean"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const ingestSamplesCodec = ingestSamplesComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const initStoreComplexCodec: FrameCodec<InitStoreInput, AppSnapshot> = createComplexCodec<InitStoreInput, AppSnapshot>({
  commandId: 1,
  execution: "sync",
  inputSchema: {"title":"InitStoreInput","type":"object","required":["dbPath"],"properties":{"dbPath":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const initStoreCodec = initStoreComplexCodec;

export const recordCompilerRunCodec: FrameCodec<RecordCompilerRunInput, CompilerState> = {
  commandId: 17,
  execution: "sync",
  syncFields: ["trigger","outcome","detail"],

  encode(args: RecordCompilerRunInput): ArrayBuffer {
    // [cmd_id: u16 LE][postcard(RecordCompilerRunInput)]
    const parts: Uint8Array[] = [];
    const cmdId = new Uint8Array(2);
    new DataView(cmdId.buffer).setUint16(0, 17, true);
    parts.push(cmdId);
    parts.push(_pcEncodeString(args.trigger));
    parts.push(_pcEncodeString(args.outcome));
    parts.push(_pcEncodeString(args.detail));
    return _pcConcatUint8Arrays(parts).buffer as ArrayBuffer;
  },

  encodeInto(args: RecordCompilerRunInput, reuse?: Uint8Array): Uint8Array {
    let out = reuse ?? new Uint8Array(64);
    let w = 0;
    const ensure = (need: number) => {
      if (w + need <= out.length) return;
      const grown = new Uint8Array(Math.max(out.length * 2, w + need));
      grown.set(out.subarray(0, w));
      out = grown;
    };
    ensure(2);
    out[w++] = 17; out[w++] = 0;
    { const _s = args.trigger; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    { const _s = args.outcome; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    { const _s = args.detail; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    return out.subarray(0, w);
  },

  decode(buf: ArrayBuffer | ArrayBufferView): { ok: boolean; result?: CompilerState; error?: UnikitError } {
    // caller-buffer 뷰(Uint8Array subarray 등)도 받는다 — node-loop 가 왕복당
    // 사본 없이 프레임 뷰를 그대로 넘긴다. DataView 는 ArrayBuffer 만 받으므로
    // (buf.buffer, byteOffset) 로 정규화한다.
    const isView = ArrayBuffer.isView(buf);
    const u8 = isView
      ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
      : new Uint8Array(buf);
    const view = isView
      ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      : new DataView(buf);
    if (view.byteLength < 8) return { ok: false, error: { code: 'invoke.too_short', message: 'response too short' } };
    if (u8[0] !== 1) {
      let err: UnikitError = { code: 'invoke.failed', message: 'invoke failed' };
      try {
        const errLen = view.getUint16(8, true);
        if (errLen > 0) {
          // postcard({ code: String, message: String })
          const c = _pcDecodeString(u8, 10);
          const m = _pcDecodeString(u8, 10 + c.bytesRead);
          err = { code: c.value, message: m.value };
        }
      } catch {
        // 잘린/뒤틀린 에러 프레임 — 기본 err 를 유지한다.
      }
      return { ok: false, error: err };
    }
    // Decode postcard from offset 8
    let offset = 8;
    const result: Partial<CompilerState> = {};
    {
      const _obj: CompilerSettings = {} as CompilerSettings;
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.mode = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.baseUrl = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.apiKey = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.model = _v.value;
        offset += _v.bytesRead;
      }
      {
        _obj.autoGrow = u8[offset] === 1;
        offset += 1;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.updatedAt = _v.value;
        offset += _v.bytesRead;
      }
      result.settings = _obj;
    }
    {
      result.ready = u8[offset] === 1;
      offset += 1;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: string[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _v = _pcDecodeString(u8, offset);
        _arr[_i] = _v.value;
        offset += _v.bytesRead;
      }
      result.issues = _arr;
    }
    {
      const _tag = u8[offset];
      offset += 1;
      if (_tag === 0) {
        result.lastRun = null;
      } else {
        {
          const _obj: CompilerRun = {} as CompilerRun;
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.trigger = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.outcome = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.detail = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.createdAt = _v.value;
            offset += _v.bytesRead;
          }
          result.lastRun = _obj;
        }
      }
    }
    {
      const _v = _pcDecodeVarint(u8, offset);
      result.autoRunsToday = _v.value;
      offset += _v.bytesRead;
    }
    return { ok: true, result: result as CompilerState };
  },
};

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const removeUserPolicyComplexCodec: FrameCodec<RemoveUserPolicyInput, AppSnapshot> = createComplexCodec<RemoveUserPolicyInput, AppSnapshot>({
  commandId: 12,
  execution: "sync",
  inputSchema: {"title":"RemoveUserPolicyInput","type":"object","required":["policyId"],"properties":{"policyId":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const removeUserPolicyCodec = removeUserPolicyComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const reorderPinnedComplexCodec: FrameCodec<ReorderPinnedInput, AppSnapshot> = createComplexCodec<ReorderPinnedInput, AppSnapshot>({
  commandId: 10,
  execution: "sync",
  inputSchema: {"title":"ReorderPinnedInput","type":"object","required":["orderedIds"],"properties":{"orderedIds":{"type":"array","items":{"type":"string"}}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const reorderPinnedCodec = reorderPinnedComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const rollbackArtifactComplexCodec: FrameCodec<ArtifactIdInput, AppSnapshot> = createComplexCodec<ArtifactIdInput, AppSnapshot>({
  commandId: 8,
  execution: "sync",
  inputSchema: {"title":"ArtifactIdInput","type":"object","required":["artifactId"],"properties":{"artifactId":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const rollbackArtifactCodec = rollbackArtifactComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const simulateGrowthEventComplexCodec: FrameCodec<SimulateGrowthEventInput, AppSnapshot> = createComplexCodec<SimulateGrowthEventInput, AppSnapshot>({
  commandId: 6,
  execution: "sync",
  inputSchema: {"title":"SimulateGrowthEventInput","type":"object","required":["eventKind"],"properties":{"eventKind":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"AppSnapshot","type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const simulateGrowthEventCodec = simulateGrowthEventComplexCodec;

/** route: complex-binary; RN uses native C++ when the schema is native-safe, otherwise JS. */
export const submitCompiledArtifactComplexCodec: FrameCodec<SubmitCompiledInput, SubmitCompiledOutput> = createComplexCodec<SubmitCompiledInput, SubmitCompiledOutput>({
  commandId: 14,
  execution: "sync",
  inputSchema: {"title":"SubmitCompiledInput","type":"object","required":["artifactJson"],"properties":{"artifactJson":{"type":"string"}}} as ComplexSchema,
  outputSchema: {"title":"SubmitCompiledOutput","type":"object","required":["accepted","errors","retried","snapshot"],"properties":{"accepted":{"type":"boolean"},"retried":{"type":"boolean"},"errors":{"type":"array","items":{"type":"string"}},"snapshot":{"$ref":"#/definitions/AppSnapshot"}}} as ComplexSchema,
  definitions: {"MetricCatalogItem":{"type":"object","required":["connected","defaultAggregation","dimensions","displayName","domain","key","kind","recommendedPrimitives","sampleCount","sampleDays","source","unit"],"properties":{"key":{"type":"string"},"domain":{"type":"string"},"source":{"type":"string"},"displayName":{"type":"string"},"kind":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"connected":{"type":"boolean"},"firstSyncedAt":{"type":["string","null"]},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"sampleCount":{"type":"integer","format":"uint32","minimum":0}}},"HydratedArtifact":{"type":"object","required":["artifact","canRollback","hydratedQueries"],"properties":{"artifact":{"$ref":"#/definitions/GrowthArtifact"},"hydratedQueries":{"type":"object","additionalProperties":{"$ref":"#/definitions/HydratedQueryResult"}},"canRollback":{"type":"boolean"},"previousVersionTitle":{"type":["string","null"]},"previousVersionComponent":{"type":["string","null"]}}},"GrowthArtifact":{"type":"object","required":["alerts","autoAddPolicy","createdAt","id","queries","rationale","status","target","title","version","view"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"slotOrder":{"type":["integer","null"],"format":"uint32","minimum":0},"title":{"type":"string"},"rationale":{"type":"string"},"queries":{"type":"array","items":{"$ref":"#/definitions/MetricQuerySpec"}},"view":{"$ref":"#/definitions/A2UINode"},"alerts":{"type":"array","items":{"$ref":"#/definitions/AlertConditionSpec"}},"autoAddPolicy":{"type":"string"},"parentArtifactId":{"type":["string","null"]},"createdAt":{"type":"string"},"confirmedAt":{"type":["string","null"]}}},"MetricQuerySpec":{"type":"object","required":["aggregation","id","metricKey","rangeDays"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"aggregation":{"type":"string"},"rangeDays":{"type":"integer","format":"uint32","minimum":0},"groupBy":{"type":["string","null"]},"dimensionFilter":{"anyOf":[{"$ref":"#/definitions/DimensionFilter"},{"type":"null"}]}}},"DimensionFilter":{"type":"object","required":["field","mode","values"],"properties":{"field":{"type":"string"},"mode":{"type":"string"},"limit":{"type":["integer","null"],"format":"uint32","minimum":0},"values":{"type":"array","items":{"type":"string"}}}},"A2UINode":{"type":"object","required":["children","component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}},"children":{"type":"array","items":{"$ref":"#/definitions/A2UIChildNode"}}}},"A2UIChildNode":{"type":"object","required":["component","dataBindings","id","props"],"properties":{"id":{"type":"string"},"component":{"type":"string"},"props":{"type":"object","additionalProperties":{"type":"string"}},"dataBindings":{"type":"object","additionalProperties":{"type":"string"}}}},"AlertConditionSpec":{"type":"object","required":["cooldownHours","enabled","id","operator","queryId","threshold"],"properties":{"id":{"type":"string"},"queryId":{"type":"string"},"operator":{"type":"string"},"threshold":{"type":"number","format":"double"},"cooldownHours":{"type":"integer","format":"uint32","minimum":0},"enabled":{"type":"boolean"}}},"HydratedQueryResult":{"type":"object","required":["currentValue","dailyCounts","deltaPct","groupedSeries","knownDimensions","metricKey","pairedSeries","previousValue","queryId","suggestedActions","summary","timeSeries","unit"],"properties":{"queryId":{"type":"string"},"metricKey":{"type":"string"},"unit":{"type":"string"},"currentValue":{"type":"number","format":"double"},"previousValue":{"type":"number","format":"double"},"deltaPct":{"type":"number","format":"double"},"targetValue":{"type":["number","null"],"format":"double"},"baselineValue":{"type":["number","null"],"format":"double"},"zScore":{"type":["number","null"],"format":"double"},"pearsonR":{"type":["number","null"],"format":"double"},"timeSeries":{"type":"array","items":{"$ref":"#/definitions/TimeSeriesPoint"}},"groupedSeries":{"type":"array","items":{"$ref":"#/definitions/GroupedSeriesItem"}},"dailyCounts":{"type":"array","items":{"$ref":"#/definitions/DailyCountItem"}},"pairedSeries":{"type":"array","items":{"$ref":"#/definitions/PairedPoint"}},"summary":{"type":"string"},"suggestedActions":{"type":"array","items":{"$ref":"#/definitions/SuggestedAction"}},"knownDimensions":{"type":"array","items":{"type":"string"}}}},"TimeSeriesPoint":{"type":"object","required":["date","label","value"],"properties":{"label":{"type":"string"},"value":{"type":"number","format":"double"},"date":{"type":"string"}}},"GroupedSeriesItem":{"type":"object","required":["group","isNew","value"],"properties":{"group":{"type":"string"},"value":{"type":"number","format":"double"},"isNew":{"type":"boolean"}}},"DailyCountItem":{"type":"object","required":["count","date","level"],"properties":{"date":{"type":"string"},"count":{"type":"integer","format":"uint32","minimum":0},"level":{"type":"integer","format":"uint32","minimum":0}}},"PairedPoint":{"type":"object","required":["label","x","y"],"properties":{"x":{"type":"number","format":"double"},"y":{"type":"number","format":"double"},"label":{"type":"string"}}},"SuggestedAction":{"type":"object","required":["actionType","id","label","summary"],"properties":{"id":{"type":"string"},"label":{"type":"string"},"actionType":{"type":"string"},"summary":{"type":"string"}}},"UserPolicyRule":{"type":"object","required":["actionType","createdAt","id","parameters","relatedMetricKeys","summary"],"properties":{"id":{"type":"string"},"actionType":{"type":"string"},"relatedMetricKeys":{"type":"array","items":{"type":"string"}},"summary":{"type":"string"},"parameters":{"type":"object","additionalProperties":{"type":"string"}},"createdAt":{"type":"string"},"expiresAt":{"type":["string","null"]}}},"TriggerEvaluation":{"type":"object","required":["fired","kind","proposedArtifactIds","reason"],"properties":{"kind":{"type":"string"},"fired":{"type":"boolean"},"reason":{"type":"string"},"proposedArtifactIds":{"type":"array","items":{"type":"string"}}}},"NotificationBudgetStatus":{"type":"object","required":["dailyLimit","proposedThisWeek","sentToday","weeklyProposalLimit"],"properties":{"dailyLimit":{"type":"integer","format":"uint32","minimum":0},"sentToday":{"type":"integer","format":"uint32","minimum":0},"weeklyProposalLimit":{"type":"integer","format":"uint32","minimum":0},"proposedThisWeek":{"type":"integer","format":"uint32","minimum":0}}},"CompilerMetricSummary":{"type":"object","required":["defaultAggregation","dimensions","displayName","domain","latestValue","metricKey","recommendedPrimitives","sampleDays","sevenDayAvg","unit","zScore"],"properties":{"metricKey":{"type":"string"},"displayName":{"type":"string"},"domain":{"type":"string"},"unit":{"type":"string"},"defaultAggregation":{"type":"string"},"dimensions":{"type":"array","items":{"type":"string"}},"recommendedPrimitives":{"type":"array","items":{"type":"string"}},"sampleDays":{"type":"integer","format":"uint32","minimum":0},"latestValue":{"type":"number","format":"double"},"sevenDayAvg":{"type":"number","format":"double"},"zScore":{"type":"number","format":"double"}}},"ArtifactSummary":{"type":"object","required":["component","id","metricKeys","status","target","title","version"],"properties":{"id":{"type":"string"},"version":{"type":"integer","format":"uint32","minimum":0},"status":{"type":"string"},"target":{"type":"string"},"title":{"type":"string"},"component":{"type":"string"},"metricKeys":{"type":"array","items":{"type":"string"}}}},"CompilerSettings":{"type":"object","required":["apiKey","autoGrow","baseUrl","mode","model","updatedAt"],"properties":{"mode":{"type":"string"},"baseUrl":{"type":"string"},"apiKey":{"type":"string"},"model":{"type":"string"},"autoGrow":{"type":"boolean"},"updatedAt":{"type":"string"}}},"CompilerRun":{"type":"object","required":["createdAt","detail","outcome","trigger"],"properties":{"trigger":{"type":"string"},"outcome":{"type":"string"},"detail":{"type":"string"},"createdAt":{"type":"string"}}},"NormalizedMetricSample":{"type":"object","required":["dimensions","id","metricKey","timestamp","value"],"properties":{"id":{"type":"string"},"metricKey":{"type":"string"},"timestamp":{"type":"string"},"value":{"type":"number","format":"double"},"dimensions":{"type":"object","additionalProperties":{"type":"string"}},"sourceRecordId":{"type":["string","null"]}}},"AppSnapshot":{"type":"object","required":["archivedCount","autoFeed","budget","dbPath","evolutionStage","lastTriggers","osWidgets","pinned","policies","sources"],"properties":{"dbPath":{"type":"string"},"sources":{"type":"array","items":{"$ref":"#/definitions/MetricCatalogItem"}},"pinned":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"autoFeed":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"osWidgets":{"type":"array","items":{"$ref":"#/definitions/HydratedArtifact"}},"archivedCount":{"type":"integer","format":"uint32","minimum":0},"policies":{"type":"array","items":{"$ref":"#/definitions/UserPolicyRule"}},"lastTriggers":{"type":"array","items":{"$ref":"#/definitions/TriggerEvaluation"}},"budget":{"$ref":"#/definitions/NotificationBudgetStatus"},"evolutionStage":{"type":"integer","format":"uint32","minimum":0}}}} as Record<string, ComplexSchema>,
});

export const submitCompiledArtifactCodec = submitCompiledArtifactComplexCodec;

export const updateCompilerSettingsCodec: FrameCodec<UpdateCompilerSettingsInput, CompilerState> = {
  commandId: 16,
  execution: "sync",

  encode(args: UpdateCompilerSettingsInput): ArrayBuffer {
    // [cmd_id: u16 LE][postcard(UpdateCompilerSettingsInput)]
    const parts: Uint8Array[] = [];
    const cmdId = new Uint8Array(2);
    new DataView(cmdId.buffer).setUint16(0, 16, true);
    parts.push(cmdId);
    parts.push(_pcEncodeString(args.mode));
    parts.push(_pcEncodeString(args.baseUrl));
    parts.push(_pcEncodeString(args.apiKey));
    parts.push(_pcEncodeString(args.model));
    parts.push(new Uint8Array([args.autoGrow ? 1 : 0]));
    return _pcConcatUint8Arrays(parts).buffer as ArrayBuffer;
  },

  encodeInto(args: UpdateCompilerSettingsInput, reuse?: Uint8Array): Uint8Array {
    let out = reuse ?? new Uint8Array(64);
    let w = 0;
    const ensure = (need: number) => {
      if (w + need <= out.length) return;
      const grown = new Uint8Array(Math.max(out.length * 2, w + need));
      grown.set(out.subarray(0, w));
      out = grown;
    };
    ensure(2);
    out[w++] = 16; out[w++] = 0;
    { const _s = args.mode; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    { const _s = args.baseUrl; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    { const _s = args.apiKey; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    { const _s = args.model; const _u = _utf8Encode(_s); ensure(5 + _u.length); let _v = _u.length; do { out[w++] = (_v % 128) | 0x80; _v = Math.floor(_v / 128); } while (_v > 0); out[w - 1] = out[w - 1]! & 0x7f; out.set(_u, w); w += _u.length; }
    { ensure(1); out[w++] = args.autoGrow ? 1 : 0; }
    return out.subarray(0, w);
  },

  decode(buf: ArrayBuffer | ArrayBufferView): { ok: boolean; result?: CompilerState; error?: UnikitError } {
    // caller-buffer 뷰(Uint8Array subarray 등)도 받는다 — node-loop 가 왕복당
    // 사본 없이 프레임 뷰를 그대로 넘긴다. DataView 는 ArrayBuffer 만 받으므로
    // (buf.buffer, byteOffset) 로 정규화한다.
    const isView = ArrayBuffer.isView(buf);
    const u8 = isView
      ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
      : new Uint8Array(buf);
    const view = isView
      ? new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
      : new DataView(buf);
    if (view.byteLength < 8) return { ok: false, error: { code: 'invoke.too_short', message: 'response too short' } };
    if (u8[0] !== 1) {
      let err: UnikitError = { code: 'invoke.failed', message: 'invoke failed' };
      try {
        const errLen = view.getUint16(8, true);
        if (errLen > 0) {
          // postcard({ code: String, message: String })
          const c = _pcDecodeString(u8, 10);
          const m = _pcDecodeString(u8, 10 + c.bytesRead);
          err = { code: c.value, message: m.value };
        }
      } catch {
        // 잘린/뒤틀린 에러 프레임 — 기본 err 를 유지한다.
      }
      return { ok: false, error: err };
    }
    // Decode postcard from offset 8
    let offset = 8;
    const result: Partial<CompilerState> = {};
    {
      const _obj: CompilerSettings = {} as CompilerSettings;
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.mode = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.baseUrl = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.apiKey = _v.value;
        offset += _v.bytesRead;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.model = _v.value;
        offset += _v.bytesRead;
      }
      {
        _obj.autoGrow = u8[offset] === 1;
        offset += 1;
      }
      {
        const _v = _pcDecodeString(u8, offset);
        _obj.updatedAt = _v.value;
        offset += _v.bytesRead;
      }
      result.settings = _obj;
    }
    {
      result.ready = u8[offset] === 1;
      offset += 1;
    }
    {
      const _len = _pcDecodeVarint(u8, offset);
      offset += _len.bytesRead;
      const _arr: string[] = new Array(_len.value);
      for (let _i = 0; _i < _len.value; _i++) {
        const _v = _pcDecodeString(u8, offset);
        _arr[_i] = _v.value;
        offset += _v.bytesRead;
      }
      result.issues = _arr;
    }
    {
      const _tag = u8[offset];
      offset += 1;
      if (_tag === 0) {
        result.lastRun = null;
      } else {
        {
          const _obj: CompilerRun = {} as CompilerRun;
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.trigger = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.outcome = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.detail = _v.value;
            offset += _v.bytesRead;
          }
          {
            const _v = _pcDecodeString(u8, offset);
            _obj.createdAt = _v.value;
            offset += _v.bytesRead;
          }
          result.lastRun = _obj;
        }
      }
    }
    {
      const _v = _pcDecodeVarint(u8, offset);
      result.autoRunsToday = _v.value;
      offset += _v.bytesRead;
    }
    return { ok: true, result: result as CompilerState };
  },
};

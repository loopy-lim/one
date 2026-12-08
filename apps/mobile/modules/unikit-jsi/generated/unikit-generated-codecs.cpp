// ── unikit generated ────────────────────────────────────────
// File:   unikit-generated-codecs.cpp
// Source: schema.json (single source of truth for this file)
// Regen:  rustra codegen --config unikit.json
// Stage:  schema → cpp codec renderer
// DO NOT EDIT — changes will be overwritten and fail codegen --check.
// ────────────────────────────────────────────────────────────
// C++ postcard codec for the RN JSI fast path (B1).
#include "unikit-generated-codecs.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <jsi/jsi.h>
#include <initializer_list>
#include <limits>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

using namespace facebook::jsi;
namespace jsi = facebook::jsi;
namespace rc = unikit_bridge::codec;
namespace unikit_bridge::generated {
const char* compiled_contract_hash() { return "3bc134f8f08bdaa6efc364e89cd166641de6b4c612529ef0f48a6ebf04e2b197"; }
}

// Each invocation owns its captured map values until canonical encoding finishes.
// Small maps avoid a vector allocation; larger maps retain bounded reservation.
class UnikitMapEntries {
public:
  using Entry = std::pair<std::string, jsi::Value>;
  UnikitMapEntries(jsi::Runtime& rt, size_t count) : use_inline_(count <= inline_entries_.size()) {
    if (count > heap_entries_.max_size()) throw jsi::JSError(rt, "unikit: map size exceeds native capacity");
    if (!use_inline_) heap_entries_.reserve(std::min<size_t>(count, 64));
  }
  void emplace_back(std::string&& key, jsi::Value&& value) {
    if (use_inline_) inline_entries_[size_] = Entry(std::move(key), std::move(value));
    else heap_entries_.emplace_back(std::move(key), std::move(value));
    ++size_;
  }
  Entry* begin() { return use_inline_ ? inline_entries_.data() : heap_entries_.data(); }
  Entry* end() { return begin() + size_; }
  size_t size() const { return size_; }
private:
  std::array<Entry, 4> inline_entries_;
  std::vector<Entry> heap_entries_;
  size_t size_ = 0;
  bool use_inline_;
};

// UTF8 may replace lone UTF16 surrogates. Preserve the prior normalized lookup
// for replacement-containing keys; ordinary keys retain their original JSI string.
[[maybe_unused]] static jsi::Value unikit_map_value(jsi::Runtime& rt, const jsi::Object& object, const jsi::String& key, const std::string& utf8) {
  if (utf8.find("\xEF\xBF\xBD") == std::string::npos) return object.getProperty(rt, key);
  return object.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(utf8.data()), utf8.size()));
}

[[maybe_unused]] static double unikit_f64(jsi::Runtime& rt, const jsi::Value& value, const char* field) {
  if (!value.isNumber()) throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be a number");
  double number = value.asNumber();
  if (!std::isfinite(number)) throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be finite");
  return number;
}
[[maybe_unused]] static int64_t unikit_i64(jsi::Runtime& rt, const jsi::Value& value, const char* field) {
  if (value.isBigInt()) return value.asBigInt(rt).asInt64(rt);
  double number = unikit_f64(rt, value, field);
  constexpr double maxSafe = 9007199254740991.0;
  if (std::trunc(number) != number || number < -maxSafe || number > maxSafe)
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be a safe integer or bigint");
  return static_cast<int64_t>(number);
}
[[maybe_unused]] static uint64_t unikit_u64(jsi::Runtime& rt, const jsi::Value& value, const char* field) {
  if (value.isBigInt()) return value.asBigInt(rt).asUint64(rt);
  double number = unikit_f64(rt, value, field);
  constexpr double maxSafe = 9007199254740991.0;
  if (std::trunc(number) != number || number < 0.0 || number > maxSafe)
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be a non-negative safe integer or bigint");
  return static_cast<uint64_t>(number);
}
[[maybe_unused]] static uint8_t unikit_u8(jsi::Runtime& rt, const jsi::Value& value, const char* field) {
  if (!value.isNumber()) throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be a number");
  double number = value.asNumber();
  if (!(number >= 0.0 && number <= 255.0))
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be an integer in 0..255");
  uint8_t byte = static_cast<uint8_t>(number);
  if (static_cast<double>(byte) != number)
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be an integer in 0..255");
  return byte;
}
struct UnikitByteSpan { const uint8_t* data; size_t size; };
[[maybe_unused]] static UnikitByteSpan unikit_bytes(jsi::Runtime& rt, const jsi::Value& value, const char* field) {
  if (!value.isObject())
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be a one-byte TypedArray, ArrayBuffer, or number[]");
  auto object = value.asObject(rt);
  if (object.isArrayBuffer(rt)) {
    auto buffer = object.getArrayBuffer(rt);
    auto size = buffer.length(rt);
    auto* data = buffer.data(rt);
    if (size > 0 && data == nullptr)
      throw jsi::JSError(rt, std::string("unikit: '") + field + "' has detached ArrayBuffer storage");
    return {data, size};
  }
  auto bytesPerElement = object.getProperty(rt, "BYTES_PER_ELEMENT");
  auto bufferValue = object.getProperty(rt, "buffer");
  auto offsetValue = object.getProperty(rt, "byteOffset");
  auto lengthValue = object.getProperty(rt, "byteLength");
  if (!bytesPerElement.isNumber() || bytesPerElement.asNumber() != 1.0 || !bufferValue.isObject() || !bufferValue.asObject(rt).isArrayBuffer(rt) || !offsetValue.isNumber() || !lengthValue.isNumber())
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' must be a one-byte TypedArray or ArrayBuffer");
  auto buffer = bufferValue.asObject(rt).getArrayBuffer(rt);
  auto bufferSize = buffer.length(rt);
  double offsetNumber = offsetValue.asNumber();
  double lengthNumber = lengthValue.asNumber();
  if (!std::isfinite(offsetNumber) || !std::isfinite(lengthNumber) || std::trunc(offsetNumber) != offsetNumber || std::trunc(lengthNumber) != lengthNumber || offsetNumber < 0.0 || lengthNumber < 0.0 || offsetNumber > static_cast<double>(bufferSize) || lengthNumber > static_cast<double>(bufferSize) - offsetNumber)
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' view is outside its ArrayBuffer");
  auto offset = static_cast<size_t>(offsetNumber);
  auto size = static_cast<size_t>(lengthNumber);
  auto* data = buffer.data(rt);
  if (bufferSize > 0 && data == nullptr)
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' has detached TypedArray storage");
  return {size == 0 ? data : data + offset, size};
}
[[maybe_unused]] static float unikit_f32(jsi::Runtime& rt, const jsi::Value& value, const char* field) {
  double number = unikit_f64(rt, value, field);
  if (number < -std::numeric_limits<float>::max() || number > std::numeric_limits<float>::max())
    throw jsi::JSError(rt, std::string("unikit: '") + field + "' is outside the f32 range");
  return static_cast<float>(number);
}

namespace unikit_bridge::generated {
struct BoundCodecContext {
  const uint16_t commandId;
  const std::vector<jsi::PropNameID> input;
  const std::vector<jsi::PropNameID> output;
private:
  static std::vector<jsi::PropNameID> ownNames(Runtime& rt, std::initializer_list<const char*> names) {
    std::vector<jsi::PropNameID> result; result.reserve(names.size());
    for (auto name : names) result.push_back(jsi::PropNameID::forAscii(rt, name));
    return result;
  }
  BoundCodecContext(Runtime& rt, uint16_t id, std::initializer_list<const char*> in, std::initializer_list<const char*> out)
    : commandId(id), input(ownNames(rt, in)), output(ownNames(rt, out)) {}
  friend std::shared_ptr<const BoundCodecContext> make_bound_codec_context(Runtime&, uint16_t);
};
std::shared_ptr<const BoundCodecContext> make_bound_codec_context(Runtime& rt, uint16_t commandId) {
  switch (commandId) {
    case 13: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {"connectedMetrics", "metricKey", "displayName", "domain", "unit", "defaultAggregation", "dimensions", "recommendedPrimitives", "sampleDays", "latestValue", "sevenDayAvg", "zScore", "today", "evolutionStage", "activeArtifacts", "id", "version", "status", "target", "title", "component", "metricKeys", "pendingArtifacts", "dismissedArtifacts", "policyRules", "allowedPrimitives", "osWidgetPrimitives", "rawTelemetryIncluded"}));
    case 15: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {"settings", "mode", "baseUrl", "apiKey", "model", "autoGrow", "updatedAt", "ready", "issues", "lastRun", "trigger", "outcome", "detail", "createdAt", "autoRunsToday"}));
    case 17: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {"trigger", "outcome", "detail"}, {"settings", "mode", "baseUrl", "apiKey", "model", "autoGrow", "updatedAt", "ready", "issues", "lastRun", "trigger", "outcome", "detail", "createdAt", "autoRunsToday"}));
    case 16: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {"mode", "baseUrl", "apiKey", "model", "autoGrow"}, {"settings", "mode", "baseUrl", "apiKey", "model", "autoGrow", "updatedAt", "ready", "issues", "lastRun", "trigger", "outcome", "detail", "createdAt", "autoRunsToday"}));
    case 11: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 7: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 3: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 4: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 9: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 2: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 5: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 1: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 12: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 10: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 8: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 6: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    case 14: return std::shared_ptr<const BoundCodecContext>(new BoundCodecContext(rt, commandId, {}, {}));
    default: throw JSError(rt, "unikit: no bound codec for cmd_id " + std::to_string(commandId));
  }
}
} // namespace unikit_bridge::generated

static void complex_encode_ref_MetricCatalogItem(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_MetricCatalogItem(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_HydratedArtifact(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_HydratedArtifact(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_GrowthArtifact(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_GrowthArtifact(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_MetricQuerySpec(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_MetricQuerySpec(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_DimensionFilter(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_DimensionFilter(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_A2UINode(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_A2UINode(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_A2UIChildNode(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_A2UIChildNode(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_AlertConditionSpec(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_AlertConditionSpec(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_HydratedQueryResult(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_HydratedQueryResult(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_TimeSeriesPoint(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_TimeSeriesPoint(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_GroupedSeriesItem(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_GroupedSeriesItem(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_DailyCountItem(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_DailyCountItem(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_PairedPoint(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_PairedPoint(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_SuggestedAction(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_SuggestedAction(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_UserPolicyRule(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_UserPolicyRule(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_TriggerEvaluation(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_TriggerEvaluation(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_NotificationBudgetStatus(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_NotificationBudgetStatus(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_CompilerMetricSummary(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_CompilerMetricSummary(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_ArtifactSummary(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_ArtifactSummary(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_CompilerSettings(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_CompilerSettings(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_CompilerRun(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_CompilerRun(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_NormalizedMetricSample(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_NormalizedMetricSample(jsi::Runtime&, rc::Reader&, size_t);
static void complex_encode_ref_AppSnapshot(jsi::Runtime&, const jsi::Value&, rc::Writer&, size_t);
static jsi::Value complex_decode_ref_AppSnapshot(jsi::Runtime&, rc::Reader&, size_t);

static void complex_encode_ref_MetricCatalogItem(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "key");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "domain");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "source");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "displayName");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
    auto _cx5 = _cx0.getProperty(rt, "kind");
    if (!_cx5.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx5.getString(rt).utf8(rt));
    auto _cx6 = _cx0.getProperty(rt, "unit");
    if (!_cx6.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx6.getString(rt).utf8(rt));
    auto _cx7 = _cx0.getProperty(rt, "defaultAggregation");
    if (!_cx7.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx7.getString(rt).utf8(rt));
    auto _cx8 = _cx0.getProperty(rt, "dimensions");
    { auto _cx9 = _cx8.asObject(rt);
      if (!_cx8.isObject() || !_cx9.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx10 = _cx9.getArray(rt); auto _cx11 = _cx10.length(rt);
      w.push_uvar(_cx11);
      for (size_t _i = 0; _i < _cx11; _i++) {
        if (!_cx10.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx10.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
    auto _cx12 = _cx0.getProperty(rt, "recommendedPrimitives");
    { auto _cx13 = _cx12.asObject(rt);
      if (!_cx12.isObject() || !_cx13.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx14 = _cx13.getArray(rt); auto _cx15 = _cx14.length(rt);
      w.push_uvar(_cx15);
      for (size_t _i = 0; _i < _cx15; _i++) {
        if (!_cx14.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx14.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
    auto _cx16 = _cx0.getProperty(rt, "connected");
    if (!_cx16.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx16.getBool());
    auto _cx17 = _cx0.getProperty(rt, "firstSyncedAt"); if (_cx0.hasProperty(rt, "firstSyncedAt") && !_cx17.isUndefined()) { w.push_u8(1);
      { if (_cx17.isNull() || _cx17.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx17.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx17.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
    auto _cx18 = _cx0.getProperty(rt, "sampleDays");
    w.push_uvar(unikit_u64(rt, _cx18, "complex integer"));
    auto _cx19 = _cx0.getProperty(rt, "sampleCount");
    w.push_uvar(unikit_u64(rt, _cx19, "complex integer"));
  }
}
static jsi::Value complex_decode_ref_MetricCatalogItem(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "key", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "domain", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "source", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "displayName", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "kind", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "unit", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "defaultAggregation", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "dimensions", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx2; }()); _cx0.setProperty(rt, "recommendedPrimitives", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx4; }()); _cx0.setProperty(rt, "connected", jsi::Value(r.read_bool())); auto _cx6 = r.read_u8(); if (_cx6 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx6 == 1) _cx0.setProperty(rt, "firstSyncedAt", [&]() -> jsi::Value { auto _cx5 = r.read_u8(); if (_cx5 == 0) return jsi::Value::null(); if (_cx5 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); _cx0.setProperty(rt, "sampleDays", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "sampleCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }(); }
static void complex_encode_ref_HydratedArtifact(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "artifact");
    complex_encode_ref_GrowthArtifact(rt, _cx1, w, _depth + 1);
    auto _cx2 = _cx0.getProperty(rt, "hydratedQueries");
    { if (!_cx2.isObject() || _cx2.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx3 = _cx2.asObject(rt); auto _cx4 = _cx3.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx5;
      for (size_t _i = 0; _i < _cx4.length(rt); _i++) { auto _key = _cx4.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx3.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx5.push_back({_key, std::move(_property)}); }
      std::sort(_cx5.begin(), _cx5.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx5.size()); for (auto& _entry : _cx5) { w.push_string(_entry.first); auto& _value = _entry.second;
        complex_encode_ref_HydratedQueryResult(rt, _value, w, _depth + 1 + 1);
      } }
    auto _cx6 = _cx0.getProperty(rt, "canRollback");
    if (!_cx6.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx6.getBool());
    auto _cx7 = _cx0.getProperty(rt, "previousVersionTitle"); if (_cx0.hasProperty(rt, "previousVersionTitle") && !_cx7.isUndefined()) { w.push_u8(1);
      { if (_cx7.isNull() || _cx7.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx7.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx7.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
    auto _cx8 = _cx0.getProperty(rt, "previousVersionComponent"); if (_cx0.hasProperty(rt, "previousVersionComponent") && !_cx8.isUndefined()) { w.push_u8(1);
      { if (_cx8.isNull() || _cx8.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx8.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx8.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
  }
}
static jsi::Value complex_decode_ref_HydratedArtifact(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "artifact", complex_decode_ref_GrowthArtifact(rt, r, _depth + 1)); _cx0.setProperty(rt, "hydratedQueries", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx2 = jsi::Object(rt); for (size_t _i = 0; _i < _cx1; _i++) { auto _cx3 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx3.data, _cx3.size); _cx2.setProperty(rt, _keyValue, complex_decode_ref_HydratedQueryResult(rt, r, _depth + 1 + 1)); } return _cx2; }()); _cx0.setProperty(rt, "canRollback", jsi::Value(r.read_bool())); auto _cx5 = r.read_u8(); if (_cx5 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx5 == 1) _cx0.setProperty(rt, "previousVersionTitle", [&]() -> jsi::Value { auto _cx4 = r.read_u8(); if (_cx4 == 0) return jsi::Value::null(); if (_cx4 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); auto _cx7 = r.read_u8(); if (_cx7 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx7 == 1) _cx0.setProperty(rt, "previousVersionComponent", [&]() -> jsi::Value { auto _cx6 = r.read_u8(); if (_cx6 == 0) return jsi::Value::null(); if (_cx6 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); return _cx0; }(); }
static void complex_encode_ref_GrowthArtifact(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "version");
    w.push_uvar(unikit_u64(rt, _cx2, "complex integer"));
    auto _cx3 = _cx0.getProperty(rt, "status");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "target");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
    auto _cx5 = _cx0.getProperty(rt, "slotOrder"); if (_cx0.hasProperty(rt, "slotOrder") && !_cx5.isUndefined()) { w.push_u8(1);
      { if (_cx5.isNull() || _cx5.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        w.push_uvar(unikit_u64(rt, _cx5, "complex integer"));
      } }
    } else { w.push_u8(0); }
    auto _cx6 = _cx0.getProperty(rt, "title");
    if (!_cx6.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx6.getString(rt).utf8(rt));
    auto _cx7 = _cx0.getProperty(rt, "rationale");
    if (!_cx7.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx7.getString(rt).utf8(rt));
    auto _cx8 = _cx0.getProperty(rt, "queries");
    { auto _cx9 = _cx8.asObject(rt);
      if (!_cx8.isObject() || !_cx9.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx10 = _cx9.getArray(rt); auto _cx11 = _cx10.length(rt);
      w.push_uvar(_cx11);
      for (size_t _i = 0; _i < _cx11; _i++) {
        complex_encode_ref_MetricQuerySpec(rt, _cx10.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx12 = _cx0.getProperty(rt, "view");
    complex_encode_ref_A2UINode(rt, _cx12, w, _depth + 1);
    auto _cx13 = _cx0.getProperty(rt, "alerts");
    { auto _cx14 = _cx13.asObject(rt);
      if (!_cx13.isObject() || !_cx14.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx15 = _cx14.getArray(rt); auto _cx16 = _cx15.length(rt);
      w.push_uvar(_cx16);
      for (size_t _i = 0; _i < _cx16; _i++) {
        complex_encode_ref_AlertConditionSpec(rt, _cx15.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx17 = _cx0.getProperty(rt, "autoAddPolicy");
    if (!_cx17.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx17.getString(rt).utf8(rt));
    auto _cx18 = _cx0.getProperty(rt, "parentArtifactId"); if (_cx0.hasProperty(rt, "parentArtifactId") && !_cx18.isUndefined()) { w.push_u8(1);
      { if (_cx18.isNull() || _cx18.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx18.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx18.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
    auto _cx19 = _cx0.getProperty(rt, "createdAt");
    if (!_cx19.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx19.getString(rt).utf8(rt));
    auto _cx20 = _cx0.getProperty(rt, "confirmedAt"); if (_cx0.hasProperty(rt, "confirmedAt") && !_cx20.isUndefined()) { w.push_u8(1);
      { if (_cx20.isNull() || _cx20.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx20.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx20.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
  }
}
static jsi::Value complex_decode_ref_GrowthArtifact(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "version", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "status", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "target", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); auto _cx2 = r.read_u8(); if (_cx2 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx2 == 1) _cx0.setProperty(rt, "slotOrder", [&]() -> jsi::Value { auto _cx1 = r.read_u8(); if (_cx1 == 0) return jsi::Value::null(); if (_cx1 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }(); }()); _cx0.setProperty(rt, "title", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "rationale", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "queries", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_MetricQuerySpec(rt, r, _depth + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "view", complex_decode_ref_A2UINode(rt, r, _depth + 1)); _cx0.setProperty(rt, "alerts", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_AlertConditionSpec(rt, r, _depth + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "autoAddPolicy", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); auto _cx8 = r.read_u8(); if (_cx8 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx8 == 1) _cx0.setProperty(rt, "parentArtifactId", [&]() -> jsi::Value { auto _cx7 = r.read_u8(); if (_cx7 == 0) return jsi::Value::null(); if (_cx7 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); _cx0.setProperty(rt, "createdAt", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); auto _cx10 = r.read_u8(); if (_cx10 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx10 == 1) _cx0.setProperty(rt, "confirmedAt", [&]() -> jsi::Value { auto _cx9 = r.read_u8(); if (_cx9 == 0) return jsi::Value::null(); if (_cx9 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); return _cx0; }(); }
static void complex_encode_ref_MetricQuerySpec(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "metricKey");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "aggregation");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "rangeDays");
    w.push_uvar(unikit_u64(rt, _cx4, "complex integer"));
    auto _cx5 = _cx0.getProperty(rt, "groupBy"); if (_cx0.hasProperty(rt, "groupBy") && !_cx5.isUndefined()) { w.push_u8(1);
      { if (_cx5.isNull() || _cx5.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx5.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx5.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
    auto _cx6 = _cx0.getProperty(rt, "dimensionFilter"); if (_cx0.hasProperty(rt, "dimensionFilter") && !_cx6.isUndefined()) { w.push_u8(1);
      { if (_cx6.isNull() || _cx6.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        complex_encode_ref_DimensionFilter(rt, _cx6, w, _depth + 1 + 1);
      } }
    } else { w.push_u8(0); }
  }
}
static jsi::Value complex_decode_ref_MetricQuerySpec(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "metricKey", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "aggregation", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "rangeDays", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); auto _cx2 = r.read_u8(); if (_cx2 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx2 == 1) _cx0.setProperty(rt, "groupBy", [&]() -> jsi::Value { auto _cx1 = r.read_u8(); if (_cx1 == 0) return jsi::Value::null(); if (_cx1 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); auto _cx4 = r.read_u8(); if (_cx4 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx4 == 1) _cx0.setProperty(rt, "dimensionFilter", [&]() -> jsi::Value { auto _cx3 = r.read_u8(); if (_cx3 == 0) return jsi::Value::null(); if (_cx3 != 1) throw std::runtime_error("complex optional presence tag"); return complex_decode_ref_DimensionFilter(rt, r, _depth + 1 + 1); }()); return _cx0; }(); }
static void complex_encode_ref_DimensionFilter(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "field");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "mode");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "limit"); if (_cx0.hasProperty(rt, "limit") && !_cx3.isUndefined()) { w.push_u8(1);
      { if (_cx3.isNull() || _cx3.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        w.push_uvar(unikit_u64(rt, _cx3, "complex integer"));
      } }
    } else { w.push_u8(0); }
    auto _cx4 = _cx0.getProperty(rt, "values");
    { auto _cx5 = _cx4.asObject(rt);
      if (!_cx4.isObject() || !_cx5.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx6 = _cx5.getArray(rt); auto _cx7 = _cx6.length(rt);
      w.push_uvar(_cx7);
      for (size_t _i = 0; _i < _cx7; _i++) {
        if (!_cx6.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx6.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
  }
}
static jsi::Value complex_decode_ref_DimensionFilter(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "field", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "mode", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); auto _cx2 = r.read_u8(); if (_cx2 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx2 == 1) _cx0.setProperty(rt, "limit", [&]() -> jsi::Value { auto _cx1 = r.read_u8(); if (_cx1 == 0) return jsi::Value::null(); if (_cx1 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }(); }()); _cx0.setProperty(rt, "values", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx4; }()); return _cx0; }(); }
static void complex_encode_ref_A2UINode(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "component");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "props");
    { if (!_cx3.isObject() || _cx3.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx4 = _cx3.asObject(rt); auto _cx5 = _cx4.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx6;
      for (size_t _i = 0; _i < _cx5.length(rt); _i++) { auto _key = _cx5.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx4.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx6.push_back({_key, std::move(_property)}); }
      std::sort(_cx6.begin(), _cx6.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx6.size()); for (auto& _entry : _cx6) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
    auto _cx7 = _cx0.getProperty(rt, "dataBindings");
    { if (!_cx7.isObject() || _cx7.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx8 = _cx7.asObject(rt); auto _cx9 = _cx8.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx10;
      for (size_t _i = 0; _i < _cx9.length(rt); _i++) { auto _key = _cx9.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx8.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx10.push_back({_key, std::move(_property)}); }
      std::sort(_cx10.begin(), _cx10.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx10.size()); for (auto& _entry : _cx10) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
    auto _cx11 = _cx0.getProperty(rt, "children");
    { auto _cx12 = _cx11.asObject(rt);
      if (!_cx11.isObject() || !_cx12.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx13 = _cx12.getArray(rt); auto _cx14 = _cx13.length(rt);
      w.push_uvar(_cx14);
      for (size_t _i = 0; _i < _cx14; _i++) {
        complex_encode_ref_A2UIChildNode(rt, _cx13.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
  }
}
static jsi::Value complex_decode_ref_A2UINode(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "component", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "props", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx2 = jsi::Object(rt); for (size_t _i = 0; _i < _cx1; _i++) { auto _cx3 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx3.data, _cx3.size); _cx2.setProperty(rt, _keyValue, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); } return _cx2; }()); _cx0.setProperty(rt, "dataBindings", [&]() -> jsi::Value { auto _cx4 = r.read_uvar(); if (_cx4 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx5 = jsi::Object(rt); for (size_t _i = 0; _i < _cx4; _i++) { auto _cx6 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx6.data, _cx6.size); _cx5.setProperty(rt, _keyValue, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); } return _cx5; }()); _cx0.setProperty(rt, "children", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_A2UIChildNode(rt, r, _depth + 1 + 1)); return _cx8; }()); return _cx0; }(); }
static void complex_encode_ref_A2UIChildNode(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "component");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "props");
    { if (!_cx3.isObject() || _cx3.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx4 = _cx3.asObject(rt); auto _cx5 = _cx4.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx6;
      for (size_t _i = 0; _i < _cx5.length(rt); _i++) { auto _key = _cx5.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx4.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx6.push_back({_key, std::move(_property)}); }
      std::sort(_cx6.begin(), _cx6.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx6.size()); for (auto& _entry : _cx6) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
    auto _cx7 = _cx0.getProperty(rt, "dataBindings");
    { if (!_cx7.isObject() || _cx7.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx8 = _cx7.asObject(rt); auto _cx9 = _cx8.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx10;
      for (size_t _i = 0; _i < _cx9.length(rt); _i++) { auto _key = _cx9.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx8.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx10.push_back({_key, std::move(_property)}); }
      std::sort(_cx10.begin(), _cx10.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx10.size()); for (auto& _entry : _cx10) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
  }
}
static jsi::Value complex_decode_ref_A2UIChildNode(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "component", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "props", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx2 = jsi::Object(rt); for (size_t _i = 0; _i < _cx1; _i++) { auto _cx3 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx3.data, _cx3.size); _cx2.setProperty(rt, _keyValue, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); } return _cx2; }()); _cx0.setProperty(rt, "dataBindings", [&]() -> jsi::Value { auto _cx4 = r.read_uvar(); if (_cx4 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx5 = jsi::Object(rt); for (size_t _i = 0; _i < _cx4; _i++) { auto _cx6 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx6.data, _cx6.size); _cx5.setProperty(rt, _keyValue, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); } return _cx5; }()); return _cx0; }(); }
static void complex_encode_ref_AlertConditionSpec(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "queryId");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "operator");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "threshold");
    w.push_f64(unikit_f64(rt, _cx4, "complex number"));
    auto _cx5 = _cx0.getProperty(rt, "cooldownHours");
    w.push_uvar(unikit_u64(rt, _cx5, "complex integer"));
    auto _cx6 = _cx0.getProperty(rt, "enabled");
    if (!_cx6.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx6.getBool());
  }
}
static jsi::Value complex_decode_ref_AlertConditionSpec(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "queryId", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "operator", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "threshold", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "cooldownHours", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "enabled", jsi::Value(r.read_bool())); return _cx0; }(); }
static void complex_encode_ref_HydratedQueryResult(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "queryId");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "metricKey");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "unit");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "currentValue");
    w.push_f64(unikit_f64(rt, _cx4, "complex number"));
    auto _cx5 = _cx0.getProperty(rt, "previousValue");
    w.push_f64(unikit_f64(rt, _cx5, "complex number"));
    auto _cx6 = _cx0.getProperty(rt, "deltaPct");
    w.push_f64(unikit_f64(rt, _cx6, "complex number"));
    auto _cx7 = _cx0.getProperty(rt, "targetValue"); if (_cx0.hasProperty(rt, "targetValue") && !_cx7.isUndefined()) { w.push_u8(1);
      { if (_cx7.isNull() || _cx7.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        w.push_f64(unikit_f64(rt, _cx7, "complex number"));
      } }
    } else { w.push_u8(0); }
    auto _cx8 = _cx0.getProperty(rt, "baselineValue"); if (_cx0.hasProperty(rt, "baselineValue") && !_cx8.isUndefined()) { w.push_u8(1);
      { if (_cx8.isNull() || _cx8.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        w.push_f64(unikit_f64(rt, _cx8, "complex number"));
      } }
    } else { w.push_u8(0); }
    auto _cx9 = _cx0.getProperty(rt, "zScore"); if (_cx0.hasProperty(rt, "zScore") && !_cx9.isUndefined()) { w.push_u8(1);
      { if (_cx9.isNull() || _cx9.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        w.push_f64(unikit_f64(rt, _cx9, "complex number"));
      } }
    } else { w.push_u8(0); }
    auto _cx10 = _cx0.getProperty(rt, "pearsonR"); if (_cx0.hasProperty(rt, "pearsonR") && !_cx10.isUndefined()) { w.push_u8(1);
      { if (_cx10.isNull() || _cx10.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        w.push_f64(unikit_f64(rt, _cx10, "complex number"));
      } }
    } else { w.push_u8(0); }
    auto _cx11 = _cx0.getProperty(rt, "timeSeries");
    { auto _cx12 = _cx11.asObject(rt);
      if (!_cx11.isObject() || !_cx12.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx13 = _cx12.getArray(rt); auto _cx14 = _cx13.length(rt);
      w.push_uvar(_cx14);
      for (size_t _i = 0; _i < _cx14; _i++) {
        complex_encode_ref_TimeSeriesPoint(rt, _cx13.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx15 = _cx0.getProperty(rt, "groupedSeries");
    { auto _cx16 = _cx15.asObject(rt);
      if (!_cx15.isObject() || !_cx16.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx17 = _cx16.getArray(rt); auto _cx18 = _cx17.length(rt);
      w.push_uvar(_cx18);
      for (size_t _i = 0; _i < _cx18; _i++) {
        complex_encode_ref_GroupedSeriesItem(rt, _cx17.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx19 = _cx0.getProperty(rt, "dailyCounts");
    { auto _cx20 = _cx19.asObject(rt);
      if (!_cx19.isObject() || !_cx20.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx21 = _cx20.getArray(rt); auto _cx22 = _cx21.length(rt);
      w.push_uvar(_cx22);
      for (size_t _i = 0; _i < _cx22; _i++) {
        complex_encode_ref_DailyCountItem(rt, _cx21.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx23 = _cx0.getProperty(rt, "pairedSeries");
    { auto _cx24 = _cx23.asObject(rt);
      if (!_cx23.isObject() || !_cx24.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx25 = _cx24.getArray(rt); auto _cx26 = _cx25.length(rt);
      w.push_uvar(_cx26);
      for (size_t _i = 0; _i < _cx26; _i++) {
        complex_encode_ref_PairedPoint(rt, _cx25.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx27 = _cx0.getProperty(rt, "summary");
    if (!_cx27.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx27.getString(rt).utf8(rt));
    auto _cx28 = _cx0.getProperty(rt, "suggestedActions");
    { auto _cx29 = _cx28.asObject(rt);
      if (!_cx28.isObject() || !_cx29.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx30 = _cx29.getArray(rt); auto _cx31 = _cx30.length(rt);
      w.push_uvar(_cx31);
      for (size_t _i = 0; _i < _cx31; _i++) {
        complex_encode_ref_SuggestedAction(rt, _cx30.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx32 = _cx0.getProperty(rt, "knownDimensions");
    { auto _cx33 = _cx32.asObject(rt);
      if (!_cx32.isObject() || !_cx33.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx34 = _cx33.getArray(rt); auto _cx35 = _cx34.length(rt);
      w.push_uvar(_cx35);
      for (size_t _i = 0; _i < _cx35; _i++) {
        if (!_cx34.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx34.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
  }
}
static jsi::Value complex_decode_ref_HydratedQueryResult(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "queryId", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "metricKey", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "unit", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "currentValue", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "previousValue", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "deltaPct", jsi::Value(r.read_f64())); auto _cx2 = r.read_u8(); if (_cx2 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx2 == 1) _cx0.setProperty(rt, "targetValue", [&]() -> jsi::Value { auto _cx1 = r.read_u8(); if (_cx1 == 0) return jsi::Value::null(); if (_cx1 != 1) throw std::runtime_error("complex optional presence tag"); return jsi::Value(r.read_f64()); }()); auto _cx4 = r.read_u8(); if (_cx4 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx4 == 1) _cx0.setProperty(rt, "baselineValue", [&]() -> jsi::Value { auto _cx3 = r.read_u8(); if (_cx3 == 0) return jsi::Value::null(); if (_cx3 != 1) throw std::runtime_error("complex optional presence tag"); return jsi::Value(r.read_f64()); }()); auto _cx6 = r.read_u8(); if (_cx6 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx6 == 1) _cx0.setProperty(rt, "zScore", [&]() -> jsi::Value { auto _cx5 = r.read_u8(); if (_cx5 == 0) return jsi::Value::null(); if (_cx5 != 1) throw std::runtime_error("complex optional presence tag"); return jsi::Value(r.read_f64()); }()); auto _cx8 = r.read_u8(); if (_cx8 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx8 == 1) _cx0.setProperty(rt, "pearsonR", [&]() -> jsi::Value { auto _cx7 = r.read_u8(); if (_cx7 == 0) return jsi::Value::null(); if (_cx7 != 1) throw std::runtime_error("complex optional presence tag"); return jsi::Value(r.read_f64()); }()); _cx0.setProperty(rt, "timeSeries", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_TimeSeriesPoint(rt, r, _depth + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "groupedSeries", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_GroupedSeriesItem(rt, r, _depth + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "dailyCounts", [&]() -> jsi::Value { auto _cx13 = r.read_uvar(); if (_cx13 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx14 = jsi::Array(rt, static_cast<size_t>(_cx13)); for (size_t _i = 0; _i < _cx13; _i++) _cx14.setValueAtIndex(rt, _i, complex_decode_ref_DailyCountItem(rt, r, _depth + 1 + 1)); return _cx14; }()); _cx0.setProperty(rt, "pairedSeries", [&]() -> jsi::Value { auto _cx15 = r.read_uvar(); if (_cx15 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx16 = jsi::Array(rt, static_cast<size_t>(_cx15)); for (size_t _i = 0; _i < _cx15; _i++) _cx16.setValueAtIndex(rt, _i, complex_decode_ref_PairedPoint(rt, r, _depth + 1 + 1)); return _cx16; }()); _cx0.setProperty(rt, "summary", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "suggestedActions", [&]() -> jsi::Value { auto _cx17 = r.read_uvar(); if (_cx17 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx18 = jsi::Array(rt, static_cast<size_t>(_cx17)); for (size_t _i = 0; _i < _cx17; _i++) _cx18.setValueAtIndex(rt, _i, complex_decode_ref_SuggestedAction(rt, r, _depth + 1 + 1)); return _cx18; }()); _cx0.setProperty(rt, "knownDimensions", [&]() -> jsi::Value { auto _cx19 = r.read_uvar(); if (_cx19 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx20 = jsi::Array(rt, static_cast<size_t>(_cx19)); for (size_t _i = 0; _i < _cx19; _i++) _cx20.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx20; }()); return _cx0; }(); }
static void complex_encode_ref_TimeSeriesPoint(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "label");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "value");
    w.push_f64(unikit_f64(rt, _cx2, "complex number"));
    auto _cx3 = _cx0.getProperty(rt, "date");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
  }
}
static jsi::Value complex_decode_ref_TimeSeriesPoint(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "label", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "value", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "date", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx0; }(); }
static void complex_encode_ref_GroupedSeriesItem(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "group");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "value");
    w.push_f64(unikit_f64(rt, _cx2, "complex number"));
    auto _cx3 = _cx0.getProperty(rt, "isNew");
    if (!_cx3.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx3.getBool());
  }
}
static jsi::Value complex_decode_ref_GroupedSeriesItem(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "group", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "value", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "isNew", jsi::Value(r.read_bool())); return _cx0; }(); }
static void complex_encode_ref_DailyCountItem(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "date");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "count");
    w.push_uvar(unikit_u64(rt, _cx2, "complex integer"));
    auto _cx3 = _cx0.getProperty(rt, "level");
    w.push_uvar(unikit_u64(rt, _cx3, "complex integer"));
  }
}
static jsi::Value complex_decode_ref_DailyCountItem(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "date", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "count", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "level", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }(); }
static void complex_encode_ref_PairedPoint(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "x");
    w.push_f64(unikit_f64(rt, _cx1, "complex number"));
    auto _cx2 = _cx0.getProperty(rt, "y");
    w.push_f64(unikit_f64(rt, _cx2, "complex number"));
    auto _cx3 = _cx0.getProperty(rt, "label");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
  }
}
static jsi::Value complex_decode_ref_PairedPoint(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "x", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "y", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "label", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx0; }(); }
static void complex_encode_ref_SuggestedAction(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "label");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "actionType");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "summary");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
  }
}
static jsi::Value complex_decode_ref_SuggestedAction(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "label", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "actionType", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "summary", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx0; }(); }
static void complex_encode_ref_UserPolicyRule(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "actionType");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "relatedMetricKeys");
    { auto _cx4 = _cx3.asObject(rt);
      if (!_cx3.isObject() || !_cx4.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx5 = _cx4.getArray(rt); auto _cx6 = _cx5.length(rt);
      w.push_uvar(_cx6);
      for (size_t _i = 0; _i < _cx6; _i++) {
        if (!_cx5.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx5.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
    auto _cx7 = _cx0.getProperty(rt, "summary");
    if (!_cx7.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx7.getString(rt).utf8(rt));
    auto _cx8 = _cx0.getProperty(rt, "parameters");
    { if (!_cx8.isObject() || _cx8.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx9 = _cx8.asObject(rt); auto _cx10 = _cx9.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx11;
      for (size_t _i = 0; _i < _cx10.length(rt); _i++) { auto _key = _cx10.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx9.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx11.push_back({_key, std::move(_property)}); }
      std::sort(_cx11.begin(), _cx11.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx11.size()); for (auto& _entry : _cx11) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
    auto _cx12 = _cx0.getProperty(rt, "createdAt");
    if (!_cx12.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx12.getString(rt).utf8(rt));
    auto _cx13 = _cx0.getProperty(rt, "expiresAt"); if (_cx0.hasProperty(rt, "expiresAt") && !_cx13.isUndefined()) { w.push_u8(1);
      { if (_cx13.isNull() || _cx13.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx13.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx13.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
  }
}
static jsi::Value complex_decode_ref_UserPolicyRule(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "actionType", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "relatedMetricKeys", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx2; }()); _cx0.setProperty(rt, "summary", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "parameters", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx4 = jsi::Object(rt); for (size_t _i = 0; _i < _cx3; _i++) { auto _cx5 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx5.data, _cx5.size); _cx4.setProperty(rt, _keyValue, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); } return _cx4; }()); _cx0.setProperty(rt, "createdAt", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); auto _cx7 = r.read_u8(); if (_cx7 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx7 == 1) _cx0.setProperty(rt, "expiresAt", [&]() -> jsi::Value { auto _cx6 = r.read_u8(); if (_cx6 == 0) return jsi::Value::null(); if (_cx6 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); return _cx0; }(); }
static void complex_encode_ref_TriggerEvaluation(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "kind");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "fired");
    if (!_cx2.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx2.getBool());
    auto _cx3 = _cx0.getProperty(rt, "reason");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "proposedArtifactIds");
    { auto _cx5 = _cx4.asObject(rt);
      if (!_cx4.isObject() || !_cx5.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx6 = _cx5.getArray(rt); auto _cx7 = _cx6.length(rt);
      w.push_uvar(_cx7);
      for (size_t _i = 0; _i < _cx7; _i++) {
        if (!_cx6.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx6.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
  }
}
static jsi::Value complex_decode_ref_TriggerEvaluation(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "kind", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "fired", jsi::Value(r.read_bool())); _cx0.setProperty(rt, "reason", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "proposedArtifactIds", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx2; }()); return _cx0; }(); }
static void complex_encode_ref_NotificationBudgetStatus(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "dailyLimit");
    w.push_uvar(unikit_u64(rt, _cx1, "complex integer"));
    auto _cx2 = _cx0.getProperty(rt, "sentToday");
    w.push_uvar(unikit_u64(rt, _cx2, "complex integer"));
    auto _cx3 = _cx0.getProperty(rt, "weeklyProposalLimit");
    w.push_uvar(unikit_u64(rt, _cx3, "complex integer"));
    auto _cx4 = _cx0.getProperty(rt, "proposedThisWeek");
    w.push_uvar(unikit_u64(rt, _cx4, "complex integer"));
  }
}
static jsi::Value complex_decode_ref_NotificationBudgetStatus(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dailyLimit", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "sentToday", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "weeklyProposalLimit", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "proposedThisWeek", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }(); }
static void complex_encode_ref_CompilerMetricSummary(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "metricKey");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "displayName");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "domain");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "unit");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
    auto _cx5 = _cx0.getProperty(rt, "defaultAggregation");
    if (!_cx5.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx5.getString(rt).utf8(rt));
    auto _cx6 = _cx0.getProperty(rt, "dimensions");
    { auto _cx7 = _cx6.asObject(rt);
      if (!_cx6.isObject() || !_cx7.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx8 = _cx7.getArray(rt); auto _cx9 = _cx8.length(rt);
      w.push_uvar(_cx9);
      for (size_t _i = 0; _i < _cx9; _i++) {
        if (!_cx8.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx8.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
    auto _cx10 = _cx0.getProperty(rt, "recommendedPrimitives");
    { auto _cx11 = _cx10.asObject(rt);
      if (!_cx10.isObject() || !_cx11.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx12 = _cx11.getArray(rt); auto _cx13 = _cx12.length(rt);
      w.push_uvar(_cx13);
      for (size_t _i = 0; _i < _cx13; _i++) {
        if (!_cx12.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx12.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
    auto _cx14 = _cx0.getProperty(rt, "sampleDays");
    w.push_uvar(unikit_u64(rt, _cx14, "complex integer"));
    auto _cx15 = _cx0.getProperty(rt, "latestValue");
    w.push_f64(unikit_f64(rt, _cx15, "complex number"));
    auto _cx16 = _cx0.getProperty(rt, "sevenDayAvg");
    w.push_f64(unikit_f64(rt, _cx16, "complex number"));
    auto _cx17 = _cx0.getProperty(rt, "zScore");
    w.push_f64(unikit_f64(rt, _cx17, "complex number"));
  }
}
static jsi::Value complex_decode_ref_CompilerMetricSummary(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "metricKey", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "displayName", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "domain", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "unit", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "defaultAggregation", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "dimensions", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx2; }()); _cx0.setProperty(rt, "recommendedPrimitives", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx4; }()); _cx0.setProperty(rt, "sampleDays", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "latestValue", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "sevenDayAvg", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "zScore", jsi::Value(r.read_f64())); return _cx0; }(); }
static void complex_encode_ref_ArtifactSummary(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "version");
    w.push_uvar(unikit_u64(rt, _cx2, "complex integer"));
    auto _cx3 = _cx0.getProperty(rt, "status");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "target");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
    auto _cx5 = _cx0.getProperty(rt, "title");
    if (!_cx5.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx5.getString(rt).utf8(rt));
    auto _cx6 = _cx0.getProperty(rt, "component");
    if (!_cx6.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx6.getString(rt).utf8(rt));
    auto _cx7 = _cx0.getProperty(rt, "metricKeys");
    { auto _cx8 = _cx7.asObject(rt);
      if (!_cx7.isObject() || !_cx8.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx9 = _cx8.getArray(rt); auto _cx10 = _cx9.length(rt);
      w.push_uvar(_cx10);
      for (size_t _i = 0; _i < _cx10; _i++) {
        if (!_cx9.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx9.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
  }
}
static jsi::Value complex_decode_ref_ArtifactSummary(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "version", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "status", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "target", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "title", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "component", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "metricKeys", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx2; }()); return _cx0; }(); }
static void complex_encode_ref_CompilerSettings(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "mode");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "baseUrl");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "apiKey");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "model");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
    auto _cx5 = _cx0.getProperty(rt, "autoGrow");
    if (!_cx5.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx5.getBool());
    auto _cx6 = _cx0.getProperty(rt, "updatedAt");
    if (!_cx6.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx6.getString(rt).utf8(rt));
  }
}
static jsi::Value complex_decode_ref_CompilerSettings(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "mode", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "baseUrl", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "apiKey", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "model", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "autoGrow", jsi::Value(r.read_bool())); _cx0.setProperty(rt, "updatedAt", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx0; }(); }
static void complex_encode_ref_CompilerRun(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "trigger");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "outcome");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "detail");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "createdAt");
    if (!_cx4.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx4.getString(rt).utf8(rt));
  }
}
static jsi::Value complex_decode_ref_CompilerRun(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "trigger", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "outcome", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "detail", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "createdAt", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx0; }(); }
static void complex_encode_ref_NormalizedMetricSample(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "id");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "metricKey");
    if (!_cx2.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx2.getString(rt).utf8(rt));
    auto _cx3 = _cx0.getProperty(rt, "timestamp");
    if (!_cx3.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx3.getString(rt).utf8(rt));
    auto _cx4 = _cx0.getProperty(rt, "value");
    w.push_f64(unikit_f64(rt, _cx4, "complex number"));
    auto _cx5 = _cx0.getProperty(rt, "dimensions");
    { if (!_cx5.isObject() || _cx5.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx6 = _cx5.asObject(rt); auto _cx7 = _cx6.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx8;
      for (size_t _i = 0; _i < _cx7.length(rt); _i++) { auto _key = _cx7.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx6.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx8.push_back({_key, std::move(_property)}); }
      std::sort(_cx8.begin(), _cx8.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx8.size()); for (auto& _entry : _cx8) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
    auto _cx9 = _cx0.getProperty(rt, "sourceRecordId"); if (_cx0.hasProperty(rt, "sourceRecordId") && !_cx9.isUndefined()) { w.push_u8(1);
      { if (_cx9.isNull() || _cx9.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx9.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx9.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
  }
}
static jsi::Value complex_decode_ref_NormalizedMetricSample(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "id", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "metricKey", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "timestamp", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "value", jsi::Value(r.read_f64())); _cx0.setProperty(rt, "dimensions", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex map length exceeds 100000"); auto _cx2 = jsi::Object(rt); for (size_t _i = 0; _i < _cx1; _i++) { auto _cx3 = r.read_string_view(); auto _keyValue = jsi::String::createFromUtf8(rt, _cx3.data, _cx3.size); _cx2.setProperty(rt, _keyValue, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); } return _cx2; }()); auto _cx5 = r.read_u8(); if (_cx5 > 1) throw std::runtime_error("complex optional field presence tag"); if (_cx5 == 1) _cx0.setProperty(rt, "sourceRecordId", [&]() -> jsi::Value { auto _cx4 = r.read_u8(); if (_cx4 == 0) return jsi::Value::null(); if (_cx4 != 1) throw std::runtime_error("complex optional presence tag"); return [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }(); }()); return _cx0; }(); }
static void complex_encode_ref_AppSnapshot(jsi::Runtime& rt, const jsi::Value& value, rc::Writer& w, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32");
  { if (!value.isObject() || value.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = value.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "dbPath");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "sources");
    { auto _cx3 = _cx2.asObject(rt);
      if (!_cx2.isObject() || !_cx3.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx4 = _cx3.getArray(rt); auto _cx5 = _cx4.length(rt);
      w.push_uvar(_cx5);
      for (size_t _i = 0; _i < _cx5; _i++) {
        complex_encode_ref_MetricCatalogItem(rt, _cx4.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx6 = _cx0.getProperty(rt, "pinned");
    { auto _cx7 = _cx6.asObject(rt);
      if (!_cx6.isObject() || !_cx7.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx8 = _cx7.getArray(rt); auto _cx9 = _cx8.length(rt);
      w.push_uvar(_cx9);
      for (size_t _i = 0; _i < _cx9; _i++) {
        complex_encode_ref_HydratedArtifact(rt, _cx8.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx10 = _cx0.getProperty(rt, "autoFeed");
    { auto _cx11 = _cx10.asObject(rt);
      if (!_cx10.isObject() || !_cx11.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx12 = _cx11.getArray(rt); auto _cx13 = _cx12.length(rt);
      w.push_uvar(_cx13);
      for (size_t _i = 0; _i < _cx13; _i++) {
        complex_encode_ref_HydratedArtifact(rt, _cx12.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx14 = _cx0.getProperty(rt, "osWidgets");
    { auto _cx15 = _cx14.asObject(rt);
      if (!_cx14.isObject() || !_cx15.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx16 = _cx15.getArray(rt); auto _cx17 = _cx16.length(rt);
      w.push_uvar(_cx17);
      for (size_t _i = 0; _i < _cx17; _i++) {
        complex_encode_ref_HydratedArtifact(rt, _cx16.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx18 = _cx0.getProperty(rt, "archivedCount");
    w.push_uvar(unikit_u64(rt, _cx18, "complex integer"));
    auto _cx19 = _cx0.getProperty(rt, "policies");
    { auto _cx20 = _cx19.asObject(rt);
      if (!_cx19.isObject() || !_cx20.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx21 = _cx20.getArray(rt); auto _cx22 = _cx21.length(rt);
      w.push_uvar(_cx22);
      for (size_t _i = 0; _i < _cx22; _i++) {
        complex_encode_ref_UserPolicyRule(rt, _cx21.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx23 = _cx0.getProperty(rt, "lastTriggers");
    { auto _cx24 = _cx23.asObject(rt);
      if (!_cx23.isObject() || !_cx24.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx25 = _cx24.getArray(rt); auto _cx26 = _cx25.length(rt);
      w.push_uvar(_cx26);
      for (size_t _i = 0; _i < _cx26; _i++) {
        complex_encode_ref_TriggerEvaluation(rt, _cx25.getValueAtIndex(rt, _i), w, _depth + 1 + 1);
      } }
    auto _cx27 = _cx0.getProperty(rt, "budget");
    complex_encode_ref_NotificationBudgetStatus(rt, _cx27, w, _depth + 1);
    auto _cx28 = _cx0.getProperty(rt, "evolutionStage");
    w.push_uvar(unikit_u64(rt, _cx28, "complex integer"));
  }
}
static jsi::Value complex_decode_ref_AppSnapshot(jsi::Runtime& rt, rc::Reader& r, size_t _depth) { if (_depth > 32) throw std::runtime_error("complex value depth exceeds 32"); return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, _depth + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, _depth + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, _depth + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, _depth + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, _depth + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, _depth + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, _depth + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }(); }
static void encode_body_getCompilerPayload(jsi::Runtime& rt, const jsi::Object& argsObj, rc::Writer& w, const jsi::PropNameID* _properties) {
}
static void encode_getCompilerPayload(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(13); w.push_u8(0); // cmd_id = 13 LE
  auto argsObj = args.asObject(rt);
  const std::array<jsi::PropNameID, 0> _properties{};
  encode_body_getCompilerPayload(rt, argsObj, w, _properties.data());
}

static jsi::Value decode_body_getCompilerPayload(jsi::Runtime& rt, jsi::Object& resultObj, rc::Reader& r, const jsi::PropNameID* _properties) {
  const auto& _prop_0 = _properties[0];
  const auto& _prop_1 = _properties[1];
  const auto& _prop_2 = _properties[2];
  const auto& _prop_3 = _properties[3];
  const auto& _prop_4 = _properties[4];
  const auto& _prop_5 = _properties[5];
  const auto& _prop_6 = _properties[6];
  const auto& _prop_7 = _properties[7];
  const auto& _prop_8 = _properties[8];
  const auto& _prop_9 = _properties[9];
  const auto& _prop_10 = _properties[10];
  const auto& _prop_11 = _properties[11];
  const auto& _prop_12 = _properties[12];
  const auto& _prop_13 = _properties[13];
  const auto& _prop_14 = _properties[14];
  const auto& _prop_15 = _properties[15];
  const auto& _prop_16 = _properties[16];
  const auto& _prop_17 = _properties[17];
  const auto& _prop_18 = _properties[18];
  const auto& _prop_19 = _properties[19];
  const auto& _prop_20 = _properties[20];
  const auto& _prop_21 = _properties[21];
  const auto& _prop_22 = _properties[22];
  const auto& _prop_23 = _properties[23];
  const auto& _prop_24 = _properties[24];
  const auto& _prop_25 = _properties[25];
  const auto& _prop_26 = _properties[26];
  const auto& _prop_27 = _properties[27];
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n);
    for (size_t _i = 0; _i < _n; _i++) { auto _obj = jsi::Object(rt);
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_1, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_2, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_3, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_4, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_5, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } _obj.setProperty(rt, _prop_6, _arr); }
      { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } _obj.setProperty(rt, _prop_7, _arr); }
      _obj.setProperty(rt, _prop_8, (double)r.read_uvar());
      _obj.setProperty(rt, _prop_9, r.read_f64());
      _obj.setProperty(rt, _prop_10, r.read_f64());
      _obj.setProperty(rt, _prop_11, r.read_f64());
      _arr.setValueAtIndex(rt, _i, std::move(_obj)); }
    resultObj.setProperty(rt, _prop_0, _arr); }
  { auto _s = r.read_string_view(); resultObj.setProperty(rt, _prop_12, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  resultObj.setProperty(rt, _prop_13, (double)r.read_uvar());
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n);
    for (size_t _i = 0; _i < _n; _i++) { auto _obj = jsi::Object(rt);
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_15, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      _obj.setProperty(rt, _prop_16, (double)r.read_uvar());
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_17, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_18, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_19, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_20, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } _obj.setProperty(rt, _prop_21, _arr); }
      _arr.setValueAtIndex(rt, _i, std::move(_obj)); }
    resultObj.setProperty(rt, _prop_14, _arr); }
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n);
    for (size_t _i = 0; _i < _n; _i++) { auto _obj = jsi::Object(rt);
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_15, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      _obj.setProperty(rt, _prop_16, (double)r.read_uvar());
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_17, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_18, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_19, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_20, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } _obj.setProperty(rt, _prop_21, _arr); }
      _arr.setValueAtIndex(rt, _i, std::move(_obj)); }
    resultObj.setProperty(rt, _prop_22, _arr); }
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n);
    for (size_t _i = 0; _i < _n; _i++) { auto _obj = jsi::Object(rt);
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_15, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      _obj.setProperty(rt, _prop_16, (double)r.read_uvar());
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_17, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_18, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_19, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_20, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
      { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } _obj.setProperty(rt, _prop_21, _arr); }
      _arr.setValueAtIndex(rt, _i, std::move(_obj)); }
    resultObj.setProperty(rt, _prop_23, _arr); }
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } resultObj.setProperty(rt, _prop_24, _arr); }
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } resultObj.setProperty(rt, _prop_25, _arr); }
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } resultObj.setProperty(rt, _prop_26, _arr); }
  resultObj.setProperty(rt, _prop_27, r.read_bool());
  return std::move(resultObj);
}
static jsi::Value decode_getCompilerPayload(jsi::Runtime& rt, rc::Reader& r) {
  auto resultObj = jsi::Object(rt);
  const std::array<jsi::PropNameID, 28> _properties{jsi::PropNameID::forAscii(rt, "connectedMetrics"), jsi::PropNameID::forAscii(rt, "metricKey"), jsi::PropNameID::forAscii(rt, "displayName"), jsi::PropNameID::forAscii(rt, "domain"), jsi::PropNameID::forAscii(rt, "unit"), jsi::PropNameID::forAscii(rt, "defaultAggregation"), jsi::PropNameID::forAscii(rt, "dimensions"), jsi::PropNameID::forAscii(rt, "recommendedPrimitives"), jsi::PropNameID::forAscii(rt, "sampleDays"), jsi::PropNameID::forAscii(rt, "latestValue"), jsi::PropNameID::forAscii(rt, "sevenDayAvg"), jsi::PropNameID::forAscii(rt, "zScore"), jsi::PropNameID::forAscii(rt, "today"), jsi::PropNameID::forAscii(rt, "evolutionStage"), jsi::PropNameID::forAscii(rt, "activeArtifacts"), jsi::PropNameID::forAscii(rt, "id"), jsi::PropNameID::forAscii(rt, "version"), jsi::PropNameID::forAscii(rt, "status"), jsi::PropNameID::forAscii(rt, "target"), jsi::PropNameID::forAscii(rt, "title"), jsi::PropNameID::forAscii(rt, "component"), jsi::PropNameID::forAscii(rt, "metricKeys"), jsi::PropNameID::forAscii(rt, "pendingArtifacts"), jsi::PropNameID::forAscii(rt, "dismissedArtifacts"), jsi::PropNameID::forAscii(rt, "policyRules"), jsi::PropNameID::forAscii(rt, "allowedPrimitives"), jsi::PropNameID::forAscii(rt, "osWidgetPrimitives"), jsi::PropNameID::forAscii(rt, "rawTelemetryIncluded")};
  return decode_body_getCompilerPayload(rt, resultObj, r, _properties.data());
}

static void encode_body_getCompilerState(jsi::Runtime& rt, const jsi::Object& argsObj, rc::Writer& w, const jsi::PropNameID* _properties) {
}
static void encode_getCompilerState(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(15); w.push_u8(0); // cmd_id = 15 LE
  auto argsObj = args.asObject(rt);
  const std::array<jsi::PropNameID, 0> _properties{};
  encode_body_getCompilerState(rt, argsObj, w, _properties.data());
}

static jsi::Value decode_body_getCompilerState(jsi::Runtime& rt, jsi::Object& resultObj, rc::Reader& r, const jsi::PropNameID* _properties) {
  const auto& _prop_0 = _properties[0];
  const auto& _prop_1 = _properties[1];
  const auto& _prop_2 = _properties[2];
  const auto& _prop_3 = _properties[3];
  const auto& _prop_4 = _properties[4];
  const auto& _prop_5 = _properties[5];
  const auto& _prop_6 = _properties[6];
  const auto& _prop_7 = _properties[7];
  const auto& _prop_8 = _properties[8];
  const auto& _prop_9 = _properties[9];
  const auto& _prop_10 = _properties[10];
  const auto& _prop_11 = _properties[11];
  const auto& _prop_12 = _properties[12];
  const auto& _prop_13 = _properties[13];
  const auto& _prop_14 = _properties[14];
  { auto _obj = jsi::Object(rt);
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_1, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_2, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_3, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_4, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    _obj.setProperty(rt, _prop_5, r.read_bool());
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_6, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    resultObj.setProperty(rt, _prop_0, _obj); }
  resultObj.setProperty(rt, _prop_7, r.read_bool());
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } resultObj.setProperty(rt, _prop_8, _arr); }
  { auto _tag = r.read_u8(); if (_tag == 0) { resultObj.setProperty(rt, _prop_9, jsi::Value::null()); } else { { auto _obj = jsi::Object(rt);
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_10, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_11, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_12, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_13, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  resultObj.setProperty(rt, _prop_9, _obj); } } }
  resultObj.setProperty(rt, _prop_14, (double)r.read_uvar());
  return std::move(resultObj);
}
static jsi::Value decode_getCompilerState(jsi::Runtime& rt, rc::Reader& r) {
  auto resultObj = jsi::Object(rt);
  const std::array<jsi::PropNameID, 15> _properties{jsi::PropNameID::forAscii(rt, "settings"), jsi::PropNameID::forAscii(rt, "mode"), jsi::PropNameID::forAscii(rt, "baseUrl"), jsi::PropNameID::forAscii(rt, "apiKey"), jsi::PropNameID::forAscii(rt, "model"), jsi::PropNameID::forAscii(rt, "autoGrow"), jsi::PropNameID::forAscii(rt, "updatedAt"), jsi::PropNameID::forAscii(rt, "ready"), jsi::PropNameID::forAscii(rt, "issues"), jsi::PropNameID::forAscii(rt, "lastRun"), jsi::PropNameID::forAscii(rt, "trigger"), jsi::PropNameID::forAscii(rt, "outcome"), jsi::PropNameID::forAscii(rt, "detail"), jsi::PropNameID::forAscii(rt, "createdAt"), jsi::PropNameID::forAscii(rt, "autoRunsToday")};
  return decode_body_getCompilerState(rt, resultObj, r, _properties.data());
}

static void encode_body_recordCompilerRun(jsi::Runtime& rt, const jsi::Object& argsObj, rc::Writer& w, const jsi::PropNameID* _properties) {
  const auto& _prop_0 = _properties[0];
  const auto& _prop_1 = _properties[1];
  const auto& _prop_2 = _properties[2];
  { auto _v = argsObj.getProperty(rt, _prop_0).getString(rt).utf8(rt); w.push_string(_v); }
  { auto _v = argsObj.getProperty(rt, _prop_1).getString(rt).utf8(rt); w.push_string(_v); }
  { auto _v = argsObj.getProperty(rt, _prop_2).getString(rt).utf8(rt); w.push_string(_v); }
}
static void encode_recordCompilerRun(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(17); w.push_u8(0); // cmd_id = 17 LE
  auto argsObj = args.asObject(rt);
  const std::array<jsi::PropNameID, 3> _properties{jsi::PropNameID::forAscii(rt, "trigger"), jsi::PropNameID::forAscii(rt, "outcome"), jsi::PropNameID::forAscii(rt, "detail")};
  encode_body_recordCompilerRun(rt, argsObj, w, _properties.data());
}

// (Tier 1 positional) 개별 인자 → 직접 인코딩. argsObj 경유 대비 JSI 프로퍼티 조회 3회 제거.
static void encode_pos_recordCompilerRun(jsi::Runtime& rt, const jsi::Value* argv, size_t argc, rc::Writer& w) {
  if (argc != 3) throw jsi::JSError(rt, "unikit: recordCompilerRun expects 3 positional argument(s), got " + std::to_string(argc));
  w.push_u8(17); w.push_u8(0); // cmd_id = 17 LE
  { auto _s = argv[0].asString(rt).utf8(rt); w.push_string(_s); }
  { auto _s = argv[1].asString(rt).utf8(rt); w.push_string(_s); }
  { auto _s = argv[2].asString(rt).utf8(rt); w.push_string(_s); }
}

static jsi::Value decode_body_recordCompilerRun(jsi::Runtime& rt, jsi::Object& resultObj, rc::Reader& r, const jsi::PropNameID* _properties) {
  const auto& _prop_0 = _properties[0];
  const auto& _prop_1 = _properties[1];
  const auto& _prop_2 = _properties[2];
  const auto& _prop_3 = _properties[3];
  const auto& _prop_4 = _properties[4];
  const auto& _prop_5 = _properties[5];
  const auto& _prop_6 = _properties[6];
  const auto& _prop_7 = _properties[7];
  const auto& _prop_8 = _properties[8];
  const auto& _prop_9 = _properties[9];
  const auto& _prop_10 = _properties[10];
  const auto& _prop_11 = _properties[11];
  const auto& _prop_12 = _properties[12];
  const auto& _prop_13 = _properties[13];
  const auto& _prop_14 = _properties[14];
  { auto _obj = jsi::Object(rt);
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_1, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_2, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_3, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_4, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    _obj.setProperty(rt, _prop_5, r.read_bool());
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_6, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    resultObj.setProperty(rt, _prop_0, _obj); }
  resultObj.setProperty(rt, _prop_7, r.read_bool());
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } resultObj.setProperty(rt, _prop_8, _arr); }
  { auto _tag = r.read_u8(); if (_tag == 0) { resultObj.setProperty(rt, _prop_9, jsi::Value::null()); } else { { auto _obj = jsi::Object(rt);
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_10, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_11, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_12, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_13, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  resultObj.setProperty(rt, _prop_9, _obj); } } }
  resultObj.setProperty(rt, _prop_14, (double)r.read_uvar());
  return std::move(resultObj);
}
static jsi::Value decode_recordCompilerRun(jsi::Runtime& rt, rc::Reader& r) {
  auto resultObj = jsi::Object(rt);
  const std::array<jsi::PropNameID, 15> _properties{jsi::PropNameID::forAscii(rt, "settings"), jsi::PropNameID::forAscii(rt, "mode"), jsi::PropNameID::forAscii(rt, "baseUrl"), jsi::PropNameID::forAscii(rt, "apiKey"), jsi::PropNameID::forAscii(rt, "model"), jsi::PropNameID::forAscii(rt, "autoGrow"), jsi::PropNameID::forAscii(rt, "updatedAt"), jsi::PropNameID::forAscii(rt, "ready"), jsi::PropNameID::forAscii(rt, "issues"), jsi::PropNameID::forAscii(rt, "lastRun"), jsi::PropNameID::forAscii(rt, "trigger"), jsi::PropNameID::forAscii(rt, "outcome"), jsi::PropNameID::forAscii(rt, "detail"), jsi::PropNameID::forAscii(rt, "createdAt"), jsi::PropNameID::forAscii(rt, "autoRunsToday")};
  return decode_body_recordCompilerRun(rt, resultObj, r, _properties.data());
}

static void encode_body_updateCompilerSettings(jsi::Runtime& rt, const jsi::Object& argsObj, rc::Writer& w, const jsi::PropNameID* _properties) {
  const auto& _prop_0 = _properties[0];
  const auto& _prop_1 = _properties[1];
  const auto& _prop_2 = _properties[2];
  const auto& _prop_3 = _properties[3];
  const auto& _prop_4 = _properties[4];
  { auto _v = argsObj.getProperty(rt, _prop_0).getString(rt).utf8(rt); w.push_string(_v); }
  { auto _v = argsObj.getProperty(rt, _prop_1).getString(rt).utf8(rt); w.push_string(_v); }
  { auto _v = argsObj.getProperty(rt, _prop_2).getString(rt).utf8(rt); w.push_string(_v); }
  { auto _v = argsObj.getProperty(rt, _prop_3).getString(rt).utf8(rt); w.push_string(_v); }
  { auto _v = argsObj.getProperty(rt, _prop_4).getBool(); w.push_bool(_v); }
}
static void encode_updateCompilerSettings(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(16); w.push_u8(0); // cmd_id = 16 LE
  auto argsObj = args.asObject(rt);
  const std::array<jsi::PropNameID, 5> _properties{jsi::PropNameID::forAscii(rt, "mode"), jsi::PropNameID::forAscii(rt, "baseUrl"), jsi::PropNameID::forAscii(rt, "apiKey"), jsi::PropNameID::forAscii(rt, "model"), jsi::PropNameID::forAscii(rt, "autoGrow")};
  encode_body_updateCompilerSettings(rt, argsObj, w, _properties.data());
}

static jsi::Value decode_body_updateCompilerSettings(jsi::Runtime& rt, jsi::Object& resultObj, rc::Reader& r, const jsi::PropNameID* _properties) {
  const auto& _prop_0 = _properties[0];
  const auto& _prop_1 = _properties[1];
  const auto& _prop_2 = _properties[2];
  const auto& _prop_3 = _properties[3];
  const auto& _prop_4 = _properties[4];
  const auto& _prop_5 = _properties[5];
  const auto& _prop_6 = _properties[6];
  const auto& _prop_7 = _properties[7];
  const auto& _prop_8 = _properties[8];
  const auto& _prop_9 = _properties[9];
  const auto& _prop_10 = _properties[10];
  const auto& _prop_11 = _properties[11];
  const auto& _prop_12 = _properties[12];
  const auto& _prop_13 = _properties[13];
  const auto& _prop_14 = _properties[14];
  { auto _obj = jsi::Object(rt);
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_1, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_2, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_3, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_4, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    _obj.setProperty(rt, _prop_5, r.read_bool());
    { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_6, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
    resultObj.setProperty(rt, _prop_0, _obj); }
  resultObj.setProperty(rt, _prop_7, r.read_bool());
  { auto _n = r.read_uvar(); auto _arr = jsi::Array(rt, (size_t)_n); for (size_t _i = 0; _i < _n; _i++) { auto _s = r.read_string_view(); _arr.setValueAtIndex(rt, _i, jsi::String::createFromUtf8(rt, _s.data, _s.size)); } resultObj.setProperty(rt, _prop_8, _arr); }
  { auto _tag = r.read_u8(); if (_tag == 0) { resultObj.setProperty(rt, _prop_9, jsi::Value::null()); } else { { auto _obj = jsi::Object(rt);
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_10, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_11, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_12, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  { auto _s = r.read_string_view(); _obj.setProperty(rt, _prop_13, jsi::String::createFromUtf8(rt, _s.data, _s.size)); }
  resultObj.setProperty(rt, _prop_9, _obj); } } }
  resultObj.setProperty(rt, _prop_14, (double)r.read_uvar());
  return std::move(resultObj);
}
static jsi::Value decode_updateCompilerSettings(jsi::Runtime& rt, rc::Reader& r) {
  auto resultObj = jsi::Object(rt);
  const std::array<jsi::PropNameID, 15> _properties{jsi::PropNameID::forAscii(rt, "settings"), jsi::PropNameID::forAscii(rt, "mode"), jsi::PropNameID::forAscii(rt, "baseUrl"), jsi::PropNameID::forAscii(rt, "apiKey"), jsi::PropNameID::forAscii(rt, "model"), jsi::PropNameID::forAscii(rt, "autoGrow"), jsi::PropNameID::forAscii(rt, "updatedAt"), jsi::PropNameID::forAscii(rt, "ready"), jsi::PropNameID::forAscii(rt, "issues"), jsi::PropNameID::forAscii(rt, "lastRun"), jsi::PropNameID::forAscii(rt, "trigger"), jsi::PropNameID::forAscii(rt, "outcome"), jsi::PropNameID::forAscii(rt, "detail"), jsi::PropNameID::forAscii(rt, "createdAt"), jsi::PropNameID::forAscii(rt, "autoRunsToday")};
  return decode_body_updateCompilerSettings(rt, resultObj, r, _properties.data());
}

static void encode_complex_applyUserPolicy(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(11); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "actionType");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "relatedMetricKeys");
    { auto _cx3 = _cx2.asObject(rt);
      if (!_cx2.isObject() || !_cx3.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx4 = _cx3.getArray(rt); auto _cx5 = _cx4.length(rt);
      w.push_uvar(_cx5);
      for (size_t _i = 0; _i < _cx5; _i++) {
        if (!_cx4.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx4.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
    auto _cx6 = _cx0.getProperty(rt, "summary");
    if (!_cx6.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx6.getString(rt).utf8(rt));
    auto _cx7 = _cx0.getProperty(rt, "parameters");
    { if (!_cx7.isObject() || _cx7.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object map expected");
      auto _cx8 = _cx7.asObject(rt); auto _cx9 = _cx8.getPropertyNames(rt);
      std::vector<std::pair<std::string, jsi::Value>> _cx10;
      for (size_t _i = 0; _i < _cx9.length(rt); _i++) { auto _key = _cx9.getValueAtIndex(rt, _i).getString(rt).utf8(rt); auto _property = _cx8.getProperty(rt, jsi::String::createFromUtf8(rt, reinterpret_cast<const uint8_t*>(_key.data()), _key.size())); _cx10.push_back({_key, std::move(_property)}); }
      std::sort(_cx10.begin(), _cx10.end(), [](const auto& _a, const auto& _b) { const auto& a = _a.first; const auto& b = _b.first; const size_t n = std::min(a.size(), b.size()); for (size_t i = 0; i < n; ++i) { const auto ca = static_cast<unsigned char>(a[i]); const auto cb = static_cast<unsigned char>(b[i]); if (ca != cb) return ca < cb; } return a.size() < b.size(); });
      w.push_uvar(_cx10.size()); for (auto& _entry : _cx10) { w.push_string(_entry.first); auto& _value = _entry.second;
        if (!_value.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_value.getString(rt).utf8(rt));
      } }
    auto _cx11 = _cx0.getProperty(rt, "artifactId"); if (_cx0.hasProperty(rt, "artifactId") && !_cx11.isUndefined()) { w.push_u8(1);
      { if (_cx11.isNull() || _cx11.isUndefined()) { w.push_u8(0); } else { w.push_u8(1);
        if (!_cx11.isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx11.getString(rt).utf8(rt));
      } }
    } else { w.push_u8(0); }
  }
}

static jsi::Value decode_complex_applyUserPolicy(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_confirmArtifact(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(7); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "artifactId");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_confirmArtifact(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_connectSource(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(3); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "source");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "seedDays");
    w.push_uvar(unikit_u64(rt, _cx2, "complex integer"));
  }
}

static jsi::Value decode_complex_connectSource(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_disconnectSource(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(4); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "source");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_disconnectSource(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_dismissArtifact(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(9); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "artifactId");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
    auto _cx2 = _cx0.getProperty(rt, "rejectPattern");
    if (!_cx2.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx2.getBool());
  }
}

static jsi::Value decode_complex_dismissArtifact(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_getSnapshot(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(2); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
  }
}

static jsi::Value decode_complex_getSnapshot(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_ingestSamples(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(5); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "samples");
    { auto _cx2 = _cx1.asObject(rt);
      if (!_cx1.isObject() || !_cx2.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx3 = _cx2.getArray(rt); auto _cx4 = _cx3.length(rt);
      w.push_uvar(_cx4);
      for (size_t _i = 0; _i < _cx4; _i++) {
        complex_encode_ref_NormalizedMetricSample(rt, _cx3.getValueAtIndex(rt, _i), w, 0 + 1 + 1);
      } }
    auto _cx5 = _cx0.getProperty(rt, "runTriggers");
    if (!_cx5.isBool()) throw jsi::JSError(rt, "complex boolean expected");
    w.push_bool(_cx5.getBool());
  }
}

static jsi::Value decode_complex_ingestSamples(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_initStore(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(1); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "dbPath");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_initStore(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_removeUserPolicy(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(12); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "policyId");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_removeUserPolicy(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_reorderPinned(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(10); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "orderedIds");
    { auto _cx2 = _cx1.asObject(rt);
      if (!_cx1.isObject() || !_cx2.isArray(rt)) throw jsi::JSError(rt, "complex array expected");
      auto _cx3 = _cx2.getArray(rt); auto _cx4 = _cx3.length(rt);
      w.push_uvar(_cx4);
      for (size_t _i = 0; _i < _cx4; _i++) {
        if (!_cx3.getValueAtIndex(rt, _i).isString()) throw jsi::JSError(rt, "complex string expected");
        w.push_string(_cx3.getValueAtIndex(rt, _i).getString(rt).utf8(rt));
      } }
  }
}

static jsi::Value decode_complex_reorderPinned(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_rollbackArtifact(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(8); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "artifactId");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_rollbackArtifact(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_simulateGrowthEvent(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(6); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "eventKind");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_simulateGrowthEvent(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "dbPath", [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); _cx0.setProperty(rt, "sources", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, complex_decode_ref_MetricCatalogItem(rt, r, 0 + 1 + 1)); return _cx2; }()); _cx0.setProperty(rt, "pinned", [&]() -> jsi::Value { auto _cx3 = r.read_uvar(); if (_cx3 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx4 = jsi::Array(rt, static_cast<size_t>(_cx3)); for (size_t _i = 0; _i < _cx3; _i++) _cx4.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx4; }()); _cx0.setProperty(rt, "autoFeed", [&]() -> jsi::Value { auto _cx5 = r.read_uvar(); if (_cx5 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx6 = jsi::Array(rt, static_cast<size_t>(_cx5)); for (size_t _i = 0; _i < _cx5; _i++) _cx6.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx6; }()); _cx0.setProperty(rt, "osWidgets", [&]() -> jsi::Value { auto _cx7 = r.read_uvar(); if (_cx7 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx8 = jsi::Array(rt, static_cast<size_t>(_cx7)); for (size_t _i = 0; _i < _cx7; _i++) _cx8.setValueAtIndex(rt, _i, complex_decode_ref_HydratedArtifact(rt, r, 0 + 1 + 1)); return _cx8; }()); _cx0.setProperty(rt, "archivedCount", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); _cx0.setProperty(rt, "policies", [&]() -> jsi::Value { auto _cx9 = r.read_uvar(); if (_cx9 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx10 = jsi::Array(rt, static_cast<size_t>(_cx9)); for (size_t _i = 0; _i < _cx9; _i++) _cx10.setValueAtIndex(rt, _i, complex_decode_ref_UserPolicyRule(rt, r, 0 + 1 + 1)); return _cx10; }()); _cx0.setProperty(rt, "lastTriggers", [&]() -> jsi::Value { auto _cx11 = r.read_uvar(); if (_cx11 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx12 = jsi::Array(rt, static_cast<size_t>(_cx11)); for (size_t _i = 0; _i < _cx11; _i++) _cx12.setValueAtIndex(rt, _i, complex_decode_ref_TriggerEvaluation(rt, r, 0 + 1 + 1)); return _cx12; }()); _cx0.setProperty(rt, "budget", complex_decode_ref_NotificationBudgetStatus(rt, r, 0 + 1)); _cx0.setProperty(rt, "evolutionStage", [&]() -> jsi::Value { auto _v = r.read_uvar(); if (_v <= 9007199254740991ull) return jsi::Value(static_cast<double>(_v)); return jsi::Value(rt, jsi::BigInt::fromUint64(rt, _v)); }()); return _cx0; }();
}

static void encode_complex_submitCompiledArtifact(jsi::Runtime& rt, const jsi::Value& args, rc::Writer& w) {
  w.push_u8(14); w.push_u8(0);
  { if (!args.isObject() || args.asObject(rt).isArray(rt)) throw jsi::JSError(rt, "complex object expected");
    auto _cx0 = args.asObject(rt);
    auto _cx1 = _cx0.getProperty(rt, "artifactJson");
    if (!_cx1.isString()) throw jsi::JSError(rt, "complex string expected");
    w.push_string(_cx1.getString(rt).utf8(rt));
  }
}

static jsi::Value decode_complex_submitCompiledArtifact(jsi::Runtime& rt, rc::Reader& r) {
  return [&]() -> jsi::Value { auto _cx0 = jsi::Object(rt); _cx0.setProperty(rt, "accepted", jsi::Value(r.read_bool())); _cx0.setProperty(rt, "retried", jsi::Value(r.read_bool())); _cx0.setProperty(rt, "errors", [&]() -> jsi::Value { auto _cx1 = r.read_uvar(); if (_cx1 > 100000) throw std::runtime_error("complex collection length exceeds 100000"); auto _cx2 = jsi::Array(rt, static_cast<size_t>(_cx1)); for (size_t _i = 0; _i < _cx1; _i++) _cx2.setValueAtIndex(rt, _i, [&]() -> jsi::Value { auto _s = r.read_string_view(); return jsi::String::createFromUtf8(rt, _s.data, _s.size); }()); return _cx2; }()); _cx0.setProperty(rt, "snapshot", complex_decode_ref_AppSnapshot(rt, r, 0 + 1)); return _cx0; }();
}

namespace unikit_bridge::generated {

bool encode_bound(Runtime& rt, const BoundCodecContext& context, const Value& args, rc::Writer& w) {
  switch (context.commandId) {
    case 13: {
      w.push_u8(13); w.push_u8(0);
      auto argsObj = args.asObject(rt);
      encode_body_getCompilerPayload(rt, argsObj, w, context.input.data()); return true;
    }
    case 15: {
      w.push_u8(15); w.push_u8(0);
      auto argsObj = args.asObject(rt);
      encode_body_getCompilerState(rt, argsObj, w, context.input.data()); return true;
    }
    case 17: {
      w.push_u8(17); w.push_u8(0);
      auto argsObj = args.asObject(rt);
      encode_body_recordCompilerRun(rt, argsObj, w, context.input.data()); return true;
    }
    case 16: {
      w.push_u8(16); w.push_u8(0);
      auto argsObj = args.asObject(rt);
      encode_body_updateCompilerSettings(rt, argsObj, w, context.input.data()); return true;
    }
    case 11: encode_complex_applyUserPolicy(rt, args, w); return true;
    case 7: encode_complex_confirmArtifact(rt, args, w); return true;
    case 3: encode_complex_connectSource(rt, args, w); return true;
    case 4: encode_complex_disconnectSource(rt, args, w); return true;
    case 9: encode_complex_dismissArtifact(rt, args, w); return true;
    case 2: encode_complex_getSnapshot(rt, args, w); return true;
    case 5: encode_complex_ingestSamples(rt, args, w); return true;
    case 1: encode_complex_initStore(rt, args, w); return true;
    case 12: encode_complex_removeUserPolicy(rt, args, w); return true;
    case 10: encode_complex_reorderPinned(rt, args, w); return true;
    case 8: encode_complex_rollbackArtifact(rt, args, w); return true;
    case 6: encode_complex_simulateGrowthEvent(rt, args, w); return true;
    case 14: encode_complex_submitCompiledArtifact(rt, args, w); return true;
    default: return false;
  }
}

Value decode_bound(Runtime& rt, const BoundCodecContext& context, rc::Reader& r) {
  switch (context.commandId) {
    case 13: {
      auto resultObj = jsi::Object(rt);
      return decode_body_getCompilerPayload(rt, resultObj, r, context.output.data());
    }
    case 15: {
      auto resultObj = jsi::Object(rt);
      return decode_body_getCompilerState(rt, resultObj, r, context.output.data());
    }
    case 17: {
      auto resultObj = jsi::Object(rt);
      return decode_body_recordCompilerRun(rt, resultObj, r, context.output.data());
    }
    case 16: {
      auto resultObj = jsi::Object(rt);
      return decode_body_updateCompilerSettings(rt, resultObj, r, context.output.data());
    }
    case 11: return decode_complex_applyUserPolicy(rt, r);
    case 7: return decode_complex_confirmArtifact(rt, r);
    case 3: return decode_complex_connectSource(rt, r);
    case 4: return decode_complex_disconnectSource(rt, r);
    case 9: return decode_complex_dismissArtifact(rt, r);
    case 2: return decode_complex_getSnapshot(rt, r);
    case 5: return decode_complex_ingestSamples(rt, r);
    case 1: return decode_complex_initStore(rt, r);
    case 12: return decode_complex_removeUserPolicy(rt, r);
    case 10: return decode_complex_reorderPinned(rt, r);
    case 8: return decode_complex_rollbackArtifact(rt, r);
    case 6: return decode_complex_simulateGrowthEvent(rt, r);
    case 14: return decode_complex_submitCompiledArtifact(rt, r);
    default: throw JSError(rt, "unikit: no bound codec");
  }
}

bool encode_by_name(Runtime& rt, const std::string& name, const Value& args, rc::Writer& w) {
  if (name == "getCompilerPayload") { encode_getCompilerPayload(rt, args, w); return true; }
  if (name == "getCompilerState") { encode_getCompilerState(rt, args, w); return true; }
  if (name == "recordCompilerRun") { encode_recordCompilerRun(rt, args, w); return true; }
  if (name == "updateCompilerSettings") { encode_updateCompilerSettings(rt, args, w); return true; }
  if (name == "applyUserPolicy") { encode_complex_applyUserPolicy(rt, args, w); return true; }
  if (name == "confirmArtifact") { encode_complex_confirmArtifact(rt, args, w); return true; }
  if (name == "connectSource") { encode_complex_connectSource(rt, args, w); return true; }
  if (name == "disconnectSource") { encode_complex_disconnectSource(rt, args, w); return true; }
  if (name == "dismissArtifact") { encode_complex_dismissArtifact(rt, args, w); return true; }
  if (name == "getSnapshot") { encode_complex_getSnapshot(rt, args, w); return true; }
  if (name == "ingestSamples") { encode_complex_ingestSamples(rt, args, w); return true; }
  if (name == "initStore") { encode_complex_initStore(rt, args, w); return true; }
  if (name == "removeUserPolicy") { encode_complex_removeUserPolicy(rt, args, w); return true; }
  if (name == "reorderPinned") { encode_complex_reorderPinned(rt, args, w); return true; }
  if (name == "rollbackArtifact") { encode_complex_rollbackArtifact(rt, args, w); return true; }
  if (name == "simulateGrowthEvent") { encode_complex_simulateGrowthEvent(rt, args, w); return true; }
  if (name == "submitCompiledArtifact") { encode_complex_submitCompiledArtifact(rt, args, w); return true; }
  return false; // 동적 명령 — JS 가 Tier 3 fallback 처리
}

Value decode_by_name(Runtime& rt, const std::string& name, rc::Reader& r) {
  if (name == "getCompilerPayload") return decode_getCompilerPayload(rt, r);
  if (name == "getCompilerState") return decode_getCompilerState(rt, r);
  if (name == "recordCompilerRun") return decode_recordCompilerRun(rt, r);
  if (name == "updateCompilerSettings") return decode_updateCompilerSettings(rt, r);
  if (name == "applyUserPolicy") return decode_complex_applyUserPolicy(rt, r);
  if (name == "confirmArtifact") return decode_complex_confirmArtifact(rt, r);
  if (name == "connectSource") return decode_complex_connectSource(rt, r);
  if (name == "disconnectSource") return decode_complex_disconnectSource(rt, r);
  if (name == "dismissArtifact") return decode_complex_dismissArtifact(rt, r);
  if (name == "getSnapshot") return decode_complex_getSnapshot(rt, r);
  if (name == "ingestSamples") return decode_complex_ingestSamples(rt, r);
  if (name == "initStore") return decode_complex_initStore(rt, r);
  if (name == "removeUserPolicy") return decode_complex_removeUserPolicy(rt, r);
  if (name == "reorderPinned") return decode_complex_reorderPinned(rt, r);
  if (name == "rollbackArtifact") return decode_complex_rollbackArtifact(rt, r);
  if (name == "simulateGrowthEvent") return decode_complex_simulateGrowthEvent(rt, r);
  if (name == "submitCompiledArtifact") return decode_complex_submitCompiledArtifact(rt, r);
  throw JSError(rt, "unikit: no C++ codec for '" + name + "'");
}

bool encode_by_id(Runtime& rt, uint16_t cmd_id, const Value& args, rc::Writer& w) {
  switch (cmd_id) {
    case 13: encode_getCompilerPayload(rt, args, w); return true;
    case 15: encode_getCompilerState(rt, args, w); return true;
    case 17: encode_recordCompilerRun(rt, args, w); return true;
    case 16: encode_updateCompilerSettings(rt, args, w); return true;
    case 11: encode_complex_applyUserPolicy(rt, args, w); return true;
    case 7: encode_complex_confirmArtifact(rt, args, w); return true;
    case 3: encode_complex_connectSource(rt, args, w); return true;
    case 4: encode_complex_disconnectSource(rt, args, w); return true;
    case 9: encode_complex_dismissArtifact(rt, args, w); return true;
    case 2: encode_complex_getSnapshot(rt, args, w); return true;
    case 5: encode_complex_ingestSamples(rt, args, w); return true;
    case 1: encode_complex_initStore(rt, args, w); return true;
    case 12: encode_complex_removeUserPolicy(rt, args, w); return true;
    case 10: encode_complex_reorderPinned(rt, args, w); return true;
    case 8: encode_complex_rollbackArtifact(rt, args, w); return true;
    case 6: encode_complex_simulateGrowthEvent(rt, args, w); return true;
    case 14: encode_complex_submitCompiledArtifact(rt, args, w); return true;
    default: return false; // 동적/알 수 없는 cmd_id — JS 가 Tier 3 fallback 처리
  }
}

Value decode_by_id(Runtime& rt, uint16_t cmd_id, rc::Reader& r) {
  switch (cmd_id) {
    case 13: return decode_getCompilerPayload(rt, r);
    case 15: return decode_getCompilerState(rt, r);
    case 17: return decode_recordCompilerRun(rt, r);
    case 16: return decode_updateCompilerSettings(rt, r);
    case 11: return decode_complex_applyUserPolicy(rt, r);
    case 7: return decode_complex_confirmArtifact(rt, r);
    case 3: return decode_complex_connectSource(rt, r);
    case 4: return decode_complex_disconnectSource(rt, r);
    case 9: return decode_complex_dismissArtifact(rt, r);
    case 2: return decode_complex_getSnapshot(rt, r);
    case 5: return decode_complex_ingestSamples(rt, r);
    case 1: return decode_complex_initStore(rt, r);
    case 12: return decode_complex_removeUserPolicy(rt, r);
    case 10: return decode_complex_reorderPinned(rt, r);
    case 8: return decode_complex_rollbackArtifact(rt, r);
    case 6: return decode_complex_simulateGrowthEvent(rt, r);
    case 14: return decode_complex_submitCompiledArtifact(rt, r);
    default: throw JSError(rt, "unikit: no C++ codec for cmd_id " + std::to_string(cmd_id));
  }
}

bool has_static_codec(const std::string& name) {
  if (name == "getCompilerPayload") return true;
  if (name == "getCompilerState") return true;
  if (name == "recordCompilerRun") return true;
  if (name == "updateCompilerSettings") return true;
  if (name == "applyUserPolicy") return true;
  if (name == "confirmArtifact") return true;
  if (name == "connectSource") return true;
  if (name == "disconnectSource") return true;
  if (name == "dismissArtifact") return true;
  if (name == "getSnapshot") return true;
  if (name == "ingestSamples") return true;
  if (name == "initStore") return true;
  if (name == "removeUserPolicy") return true;
  if (name == "reorderPinned") return true;
  if (name == "rollbackArtifact") return true;
  if (name == "simulateGrowthEvent") return true;
  if (name == "submitCompiledArtifact") return true;
  return false;
}

bool has_static_codec_id(uint16_t cmd_id) {
  switch (cmd_id) {
    case 13: return true;
    case 15: return true;
    case 17: return true;
    case 16: return true;
    case 11: return true;
    case 7: return true;
    case 3: return true;
    case 4: return true;
    case 9: return true;
    case 2: return true;
    case 5: return true;
    case 1: return true;
    case 12: return true;
    case 10: return true;
    case 8: return true;
    case 6: return true;
    case 14: return true;
    default: return false;
  }
}

/// (Tier 1) positional 인자를 직접 인코딩 가능한 cmd_id 집합 — JS 폴백 판별용.
bool has_pos_codec(uint16_t cmd_id) {
  if (cmd_id == 17) return true;
  return false;
}

/// (Tier 1) 개별 Value 인자 → postcard 바이트. 명령별 코덱이 argc를 정확히 검증한다.
void encode_pos_by_id(jsi::Runtime& rt, uint16_t cmd_id, const jsi::Value* argv, size_t argc, rc::Writer& w) {
  switch (cmd_id) {
    case 17: encode_pos_recordCompilerRun(rt, argv, argc, w); return;
    default: throw JSError(rt, "unikit: no positional codec for cmd_id " + std::to_string(cmd_id));
  }
}

bool has_buffer_codec(uint16_t cmd_id) {
  switch (cmd_id) {

    default: return false;
  }
}

void encode_buffer_by_id(uint16_t cmd_id, const uint8_t* data, size_t size, rc::Writer& w) {
  if (size > 0 && data == nullptr) throw std::invalid_argument("unikit: null byte buffer");
  switch (cmd_id) {
    default: throw std::invalid_argument("unikit: no buffer codec for cmd_id " + std::to_string(cmd_id));
  }
}

Value decode_buffer_result_by_id(Runtime& rt, uint16_t cmd_id, Value buffer) {
  switch (cmd_id) {
    default: throw JSError(rt, "unikit: no buffer result codec for cmd_id " + std::to_string(cmd_id));
  }
}

Value decode_buffer_bound(Runtime& rt, const BoundCodecContext& context, Value buffer) {
  switch (context.commandId) {
    default: throw JSError(rt, "unikit: no bound buffer result codec");
  }
}

bool has_raw_codec(uint16_t cmd_id) {
  switch (cmd_id) {

    default: return false;
  }
}

void encode_raw_slots(Runtime& rt, uint16_t cmd_id, const Value* argv, size_t argc, uint64_t* slots) {
  switch (cmd_id) {
    default: throw JSError(rt, "unikit: no raw input codec for cmd_id " + std::to_string(cmd_id));
  }
}

Value decode_raw_result(Runtime& rt, uint16_t cmd_id, uint64_t slot) {
  switch (cmd_id) {
    default: throw JSError(rt, "unikit: no raw result codec for cmd_id " + std::to_string(cmd_id));
  }
}

Value decode_raw_bound(Runtime& rt, const BoundCodecContext& context, uint64_t slot) {
  switch (context.commandId) {
    default: throw JSError(rt, "unikit: no bound raw result codec");
  }
}

} // namespace unikit_bridge::generated

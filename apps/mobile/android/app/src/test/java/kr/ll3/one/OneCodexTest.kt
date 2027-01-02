package kr.ll3.one

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class OneCodexTest {
  @Test fun readsQuotaByDurationWithoutExportingAccountData() {
    val response = JSONObject("""{"account_id":"private", "rate_limit":{
      "primary_window":{"limit_window_seconds":604800,"used_percent":100,"reset_at":1999999999},
      "secondary_window":{"limit_window_seconds":18000,"used_percent":0.5}
    }}""")
    assertEquals(listOf(CodexWindow(18000, 0.5, null), CodexWindow(604800, 100.0, 1999999999)), codexWindows(response))
    val rate = response.getJSONObject("rate_limit")
    rate.put("secondary_window", JSONObject.NULL)
    assertEquals(listOf(CodexWindow(604800, 100.0, 1999999999)), codexWindows(response))
    for (invalid in listOf(-1, 101, "0", JSONObject.NULL)) {
      rate.getJSONObject("primary_window").put("used_percent", invalid)
      assertEquals(emptyList<CodexWindow>(), codexWindows(response))
    }
    rate.getJSONObject("primary_window").put("used_percent", 0).put("limit_window_seconds", 86400)
    assertEquals(emptyList<CodexWindow>(), codexWindows(response))
    assertEquals(emptyList<CodexWindow>(), codexWindows(JSONObject()))
  }

  @Test fun listsVisibleTextModelsInPriorityOrder() {
    val models = JSONArray("""[
      {"slug":"hidden","visibility":"hide"},
      {"slug":"image-only","visibility":"list","input_modalities":["image"]},
      {"slug":"gpt-6-luna","visibility":"list","priority":9},
      {"slug":"gpt-6.3-astra","visibility":"list","priority":1,"input_modalities":["text","image"]},
      {"slug":"gpt-6-luna","visibility":"list"},
      {"slug":"not a model","visibility":"list"},
      {"slug":null,"visibility":"list"}
    ]""")
    assertEquals(listOf("gpt-6.3-astra", "gpt-6-luna"), codexModelIds(models))
  }
}

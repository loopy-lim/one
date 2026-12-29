package kr.ll3.one

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

class OneCodexTest {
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

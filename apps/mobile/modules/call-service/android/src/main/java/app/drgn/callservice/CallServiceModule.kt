package app.drgn.callservice

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CallServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallService")

    AsyncFunction("start") { title: String, text: String ->
      val context = appContext.reactContext
      if (context != null) CallService.start(context, title, text)
    }

    AsyncFunction("stop") {
      val context = appContext.reactContext
      if (context != null) CallService.stop(context)
    }
  }
}

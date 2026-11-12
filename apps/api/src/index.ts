import { NodeRuntime } from "@effect/platform-node";
import { Layer } from "effect";

import { HttpServerLayer } from "#/core/http/http-server-layer.ts";
import { ObservabilityLayer } from "#/core/observability/observability-layer.ts";

HttpServerLayer.pipe(Layer.provide(ObservabilityLayer), Layer.launch, NodeRuntime.runMain);

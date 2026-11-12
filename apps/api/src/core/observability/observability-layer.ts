import { Config, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp } from "effect/observability";

// Exports traces, logs and metrics over OTLP/HTTP (protobuf) when
// OTEL_EXPORTER_OTLP_ENDPOINT is set, and does nothing otherwise.
// OTEL_EXPORTER_OTLP_HEADERS ("k=v,k2=v2") carries auth, e.g. for Grafana Cloud.
export const ObservabilityLayer = Layer.unwrap(
  Effect.gen(function* () {
    const baseUrl = yield* Config.option(Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"));
    if (Option.isNone(baseUrl)) {
      return Layer.empty;
    }
    const headers = yield* Config.Record(
      Schema.String,
      Schema.StringFromUriComponent,
      "OTEL_EXPORTER_OTLP_HEADERS",
    ).pipe(Config.withDefault({}));
    return Otlp.layerProtobuf({
      baseUrl: baseUrl.value,
      headers,
      resource: { serviceName: "woolywonders-api" },
    });
  }),
).pipe(Layer.provide(FetchHttpClient.layer));

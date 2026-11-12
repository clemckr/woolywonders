import { Config, Option } from "effect";

export const isProduction = Config.String("NODE_ENV").pipe(
  Config.map((env) => env === "production"),
  Config.withDefault(false),
);

// Required in production, optional elsewhere so the API runs without third-party accounts.
export const requiredInProduction = <A>(config: Config.Config<A>) =>
  Config.flatMap(isProduction, (production) =>
    production ? Config.map(config, Option.some) : Config.option(config),
  );

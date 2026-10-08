import { NodeRuntime } from "@effect/platform-node";

import { addAndLog } from "#/add-log.ts";

NodeRuntime.runMain(addAndLog(2, 3));

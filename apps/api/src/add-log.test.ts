import { Effect } from "effect";

import { addAndLog } from "./add-log.ts";

describe("addAndLog", () => {
  it("returns the sum from core's add", () => {
    expect(Effect.runSync(addAndLog(2, 3))).toBe(5);
  });

  it("logs the sum", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    Effect.runSync(addAndLog(-2, 2));
    expect(log).toHaveBeenCalledWith("-2 + 2 = 0");
    log.mockRestore();
  });
});

import { PatternId, ProjectId, ProjectPatternId } from "@woolywonders/core";
import { DateTime, Option } from "effect";

import type { ProjectJson } from "#/features/projects/services/project-service.ts";

import { pending, queueProgress, sendProgress, withPending } from "./progress-outbox.ts";
import { FRESH } from "./progress.ts";

const now = DateTime.nowUnsafe();
const id = ProjectId.make("019a1200-0000-7000-8000-000000000001");
const projectPatternId = ProjectPatternId.make("019a1200-0000-7000-8000-000000000002");
const project: ProjectJson = {
  id,
  name: "Layette",
  patterns: [
    {
      id: projectPatternId,
      patternId: PatternId.make("019a1200-0000-7000-8000-000000000003"),
      patternName: "Bonnet",
      patternKind: "written",
      progress: FRESH,
      yarns: [],
    },
  ],
  createdAt: now,
  updatedAt: now,
};
// The app's runtime keeps the `fetch` it first sees, so one stub answers what is set here.
let respond = (): Promise<Response> => Promise.reject(new TypeError("Failed to fetch"));
vi.stubGlobal("fetch", () => respond());
const answer = (status: number, body: unknown) => {
  respond = () => Promise.resolve(Response.json(body, { status }));
};

test("keeps a change on the device until the server has it", async () => {
  localStorage.clear();
  queueProgress({ id, projectPatternId, progress: { ...FRESH, tally: 3 } });
  // Shown over what the server sends meanwhile.
  expect(withPending(project).patterns[0]?.progress.tally).toBe(3);

  // Offline.
  await expect(sendProgress(projectPatternId)).rejects.toBeDefined();
  expect(pending()).toHaveLength(1);

  // Another device changed it later: that Progress comes back, and nothing is left to send.
  answer(200, { stepId: null, repeat: 1, tally: 9, done: false });
  expect(await sendProgress(projectPatternId)).toEqual({
    ...FRESH,
    stepId: Option.none(),
    tally: 9,
  });
  expect(pending()).toHaveLength(0);
  expect(withPending(project)).toBe(project);
});

test("drops a change that can never be saved", async () => {
  localStorage.clear();
  queueProgress({ id, projectPatternId, progress: FRESH });
  answer(404, { _tag: "ProjectPatternNotFound", id: projectPatternId });
  await expect(sendProgress(projectPatternId)).rejects.toMatchObject({
    _tag: "ProjectPatternNotFound",
  });
  expect(pending()).toHaveLength(0);

  // Nor is Progress other than done for a PDF Pattern, which the screens never queue, sent
  // again and again.
  queueProgress({ id, projectPatternId, progress: { ...FRESH, tally: 3 } });
  answer(409, { _tag: "NotAWrittenPattern", id: project.patterns[0]?.patternId });
  await expect(sendProgress(projectPatternId)).rejects.toMatchObject({
    _tag: "NotAWrittenPattern",
  });
  expect(pending()).toHaveLength(0);
});

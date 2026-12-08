import type { YarnChoice } from "@woolywonders/core";

import { assert, layer } from "@effect/vitest";
import {
  Api,
  ColorwayId,
  MAX_PROJECTS_PER_USER,
  PatternYarnId,
  ProjectId,
  ProjectPatternId,
  StepId,
} from "@woolywonders/core";
import { DateTime, Effect, Option, Result } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { randomUUID } from "node:crypto";

import { signUp, signUpCookie, TestServerLayer } from "#/core/http/test-server.ts";

type Client = Effect.Success<ReturnType<typeof signUp>>;

const step = (text: string, repeat = 1) =>
  ({ kind: "step", id: StepId.make(randomUUID()), text, repeat }) as const;
const yarn = (label: string) =>
  ({
    id: PatternYarnId.make(randomUUID()),
    label,
    weight: "medium",
    color: Option.none(),
  }) as const;

const projectPatternId = () => ProjectPatternId.make(randomUUID());

const fresh = { stepId: Option.none(), repeat: 1, piece: 1, tally: 0, done: false };
// A Progress save, changed on the device now.
const changed = <A extends object>(progress: A) => ({
  ...progress,
  changedAt: DateTime.nowUnsafe(),
});

const firstPage = { query: { limit: 20, offset: 0 } };

// A pattern with the given steps and yarns.
const createPattern = Effect.fn(function* (
  client: Client,
  name: string,
  lines: ReadonlyArray<ReturnType<typeof step>> = [],
  yarns: ReadonlyArray<ReturnType<typeof yarn>> = [],
) {
  const { id } = yield* client.patterns.create({ payload: { name } });
  return yield* client.patterns.update({
    params: { id },
    payload: { name, authorNotes: Option.none(), aliases: [], yarns, lines },
  });
});

// A colorway of a new yarn of a new brand.
const createColorway = Effect.fn(function* (client: Client) {
  const brand = yield* client.brands.create({ payload: { name: "Drops", notes: Option.none() } });
  const merino = yield* client.yarns.create({
    payload: {
      brandId: brand.id,
      name: "Merino",
      hookSizeMm: 4,
      weight: "medium",
      weightGrams: Option.none(),
      lengthMeters: Option.none(),
      composition: Option.none(),
      notes: Option.none(),
    },
  });
  return yield* client.colorways.create({
    payload: {
      yarnId: merino.id,
      name: "Off White",
      colorFamily: "white",
      exactColor: Option.none(),
      notes: Option.none(),
    },
  });
});

layer(TestServerLayer, { timeout: "2 minutes" })("Project HTTP API", (it) => {
  it.effect("rejects requests without a session", () =>
    Effect.gen(function* () {
      const anonymous = yield* HttpApiClient.make(Api);
      const error = yield* anonymous.projects.list(firstPage).pipe(Effect.flip);
      assert.strictEqual(error._tag, "Unauthorized");
    }),
  );

  it.effect("creates a project from patterns, lists and deletes it", () =>
    Effect.gen(function* () {
      const client = yield* signUp("project@example.com");
      const beanie = yield* createPattern(client, "Beanie");
      const scarf = yield* createPattern(client, "Scarf");

      const empty = yield* client.projects.create({ payload: { name: "Someday" } });
      assert.deepStrictEqual(empty.patterns, []);

      // The same pattern twice.
      const created = yield* client.projects.create({
        payload: { name: "Winter set", patternIds: [beanie.id, scarf.id, beanie.id] },
      });
      assert.strictEqual(created.name, "Winter set");
      assert.deepStrictEqual(
        created.patterns.map(({ id: _id, ...pattern }) => pattern),
        [beanie, scarf, beanie].map((pattern) => ({
          patternId: pattern.id,
          patternName: pattern.name,
          patternKind: "written" as const,
          progress: fresh,
          yarns: [],
        })),
      );
      assert.deepStrictEqual(
        yield* client.projects.getById({ params: { id: created.id } }),
        created,
      );

      const [, second] = created.patterns;
      yield* client.projects.saveProgress({
        params: { id: created.id, projectPatternId: second.id },
        payload: changed({ ...fresh, done: true }),
      });
      const { id: _id, patterns: _patterns, ...fields } = created;
      const all = yield* client.projects.list(firstPage);
      assert.strictEqual(all.total, 2);
      assert.deepStrictEqual(
        all.items.find((item) => item.id === created.id),
        { id: created.id, ...fields, patternCount: 3, doneCount: 1 },
      );

      // Only the projects holding a pattern.
      const holding = yield* client.projects.list({
        query: { ...firstPage.query, patternId: scarf.id },
      });
      assert.strictEqual(holding.total, 1);
      assert.deepStrictEqual(
        holding.items.map((item) => item.id),
        [created.id],
      );

      yield* client.projects.remove({ params: { id: created.id } });
      const error = yield* client.projects
        .getById({ params: { id: created.id } })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "ProjectNotFound");
    }),
  );

  it.effect("replaces the patterns, keeping the Progress of the ids sent again", () =>
    Effect.gen(function* () {
      const client = yield* signUp("maker@example.com");
      const first = step("ch 20");
      const beanie = yield* createPattern(client, "Beanie", [first]);
      const scarf = yield* createPattern(client, "Scarf");
      const project = yield* client.projects.create({
        payload: { name: "Set", patternIds: [beanie.id, scarf.id] },
      });
      const [kept, dropped] = project.patterns;
      const progress = {
        stepId: Option.some(first.id),
        repeat: 1,
        piece: 1,
        tally: 7,
        done: false,
      };
      yield* client.projects.saveProgress({
        params: { id: project.id, projectPatternId: kept.id },
        payload: changed(progress),
      });

      // Renamed, reordered, one removed and one added.
      const added = { id: projectPatternId(), patternId: scarf.id, yarns: [] };
      const updated = yield* client.projects.update({
        params: { id: project.id },
        payload: {
          name: "Winter set",
          patterns: [added, { id: kept.id, patternId: beanie.id, yarns: [] }],
        },
      });
      assert.strictEqual(updated.name, "Winter set");
      assert.deepStrictEqual(updated.patterns, [
        { ...added, patternName: "Scarf", patternKind: "written", progress: fresh },
        { ...kept, progress },
      ]);
      assert.deepStrictEqual(
        yield* client.projects.getById({ params: { id: project.id } }),
        updated,
      );

      const sql = yield* SqlClient.SqlClient;
      const rows = yield* sql`SELECT id FROM project_patterns WHERE id = ${dropped.id}`;
      assert.lengthOf(rows, 0);
    }),
  );

  it.effect("saves Progress on a Step of the pattern only", () =>
    Effect.gen(function* () {
      const client = yield* signUp("focus@example.com");
      const [first, other] = [step("ch 20", 3), step("sc across")];
      const beanie = yield* createPattern(client, "Beanie", [first]);
      yield* createPattern(client, "Scarf", [other]);
      const project = yield* client.projects.create({
        payload: { name: "Beanie", patternIds: [beanie.id] },
      });
      const params = { id: project.id, projectPatternId: project.patterns[0].id };

      const progress = {
        stepId: Option.some(first.id),
        repeat: 2,
        piece: 2,
        tally: 12,
        done: true,
      };
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({ params, payload: changed(progress) }),
        progress,
      );
      const read = yield* client.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(read.patterns[0]?.progress, progress);

      const errors = yield* Effect.all([
        client.projects
          .saveProgress({ params, payload: changed({ ...fresh, stepId: Option.some(other.id) }) })
          .pipe(Effect.flip),
        client.projects
          .saveProgress({
            params: { ...params, projectPatternId: projectPatternId() },
            payload: changed(fresh),
          })
          .pipe(Effect.flip),
        client.projects
          .saveProgress({
            params: { ...params, id: ProjectId.make(randomUUID()) },
            payload: changed(progress),
          })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["StepNotFound", "ProjectPatternNotFound", "ProjectPatternNotFound"],
      );
      // The failed saves changed nothing.
      assert.deepStrictEqual(yield* client.projects.getById({ params: { id: project.id } }), read);

      // Back to not started.
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({ params, payload: changed(fresh) }),
        fresh,
      );
    }),
  );

  it.effect("holds a PDF Pattern, which is only marked done or not", () =>
    Effect.gen(function* () {
      const client = yield* signUp("reader@example.com");
      const form = new FormData();
      form.append("file", new Blob(["%PDF-1.7\n"], { type: "application/pdf" }), "Shawl.pdf");
      const shawl = yield* client.patterns.upload({ payload: form });
      const row = step("ch 20");
      const beanie = yield* createPattern(client, "Beanie", [row]);

      const project = yield* client.projects.create({
        payload: { name: "Winter set", patternIds: [shawl.id, beanie.id] },
      });
      assert.deepStrictEqual(
        project.patterns.map((pattern) => [pattern.patternName, pattern.patternKind]),
        [
          ["Shawl", "pdf"],
          ["Beanie", "written"],
        ],
      );
      const [first, second] = project.patterns;

      const params = { id: project.id, projectPatternId: first.id };

      // Anything but done is refused: a tally, a repeat or a Step, here the other Pattern's.
      const stepId = Option.some(row.id);
      for (const refused of [{ tally: 3 }, { repeat: 2 }, { stepId }]) {
        const error = yield* client.projects
          .saveProgress({ params, payload: changed({ ...fresh, ...refused, done: true }) })
          .pipe(Effect.flip);
        assert.strictEqual(error._tag, "NotAWrittenPattern");
        assert.strictEqual(String("id" in error && error.id), shawl.id);
      }
      // Nothing was saved.
      assert.deepStrictEqual(
        yield* client.projects.getById({ params: { id: project.id } }),
        project,
      );

      // Marked done, which the Project and the list show, then not done again.
      const done = { ...fresh, done: true };
      const at = DateTime.nowUnsafe();
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({ params, payload: { ...done, changedAt: at } }),
        done,
      );
      const marked = yield* client.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(marked.patterns[0]?.progress, done);
      const { items } = yield* client.projects.list(firstPage);
      assert.strictEqual(items[0]?.doneCount, 1);
      // An older change writes nothing: the latest wins, as for a Written Pattern.
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({
          params,
          payload: { ...fresh, changedAt: DateTime.subtract(at, { minutes: 1 }) },
        }),
        done,
      );
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({ params, payload: changed(fresh) }),
        fresh,
      );

      // The Written Pattern next to it still saves.
      const progress = { ...fresh, tally: 3, done: true };
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({
          params: { id: project.id, projectPatternId: second.id },
          payload: changed(progress),
        }),
        progress,
      );

      // Kept through an update of the Project, and gone with its pattern.
      const updated = yield* client.projects.update({
        params: { id: project.id },
        payload: {
          name: "Winter set",
          patterns: [{ id: first.id, patternId: shawl.id, yarns: [] }],
        },
      });
      assert.deepStrictEqual(updated.patterns, [first]);
      yield* client.patterns.remove({ params: { id: shawl.id } });
      const read = yield* client.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(read.patterns, []);
    }),
  );

  it.effect("keeps the latest change when a device syncs late", () =>
    Effect.gen(function* () {
      const client = yield* signUp("late@example.com");
      const [first, second] = [step("ch 20"), step("sc across")];
      const beanie = yield* createPattern(client, "Beanie", [first, second]);
      const project = yield* client.projects.create({
        payload: { name: "Beanie", patternIds: [beanie.id] },
      });
      const params = { id: project.id, projectPatternId: project.patterns[0].id };
      const earlier = DateTime.subtract(DateTime.nowUnsafe(), { minutes: 5 });

      const latest = { ...fresh, stepId: Option.some(second.id) };
      yield* client.projects.saveProgress({ params, payload: changed(latest) });

      // Changed offline before the save above: nothing is written, the latest comes back.
      const late = { ...fresh, stepId: Option.some(first.id), tally: 3, changedAt: earlier };
      assert.deepStrictEqual(
        yield* client.projects.saveProgress({ params, payload: late }),
        latest,
      );
      const read = yield* client.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(read.patterns[0]?.progress, latest);
    }),
  );

  it.effect("rejects invalid Progress", () =>
    Effect.gen(function* () {
      const cookie = yield* signUpCookie("invalid-progress@example.com");
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
      );
      const client = yield* HttpApiClient.make(Api, {
        transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
      });
      const beanie = yield* createPattern(client, "Beanie");
      const project = yield* client.projects.create({
        payload: { name: "Beanie", patternIds: [beanie.id] },
      });

      const progress = { stepId: null, repeat: 1, tally: 0, done: false, changedAt: Date.now() };
      const statuses = yield* Effect.forEach(
        [
          progress,
          { ...progress, repeat: 0 },
          { ...progress, tally: -1 },
          { ...progress, tally: 1.5 },
          { ...progress, stepId: "not-a-uuid" },
        ],
        (body) =>
          http
            .execute(
              HttpClientRequest.put(
                `/api/projects/${project.id}/patterns/${project.patterns[0].id}/progress`,
              ).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
            )
            .pipe(Effect.map((response) => response.status)),
      );
      assert.deepStrictEqual(statuses, [200, 400, 400, 400, 400]);
    }),
  );

  it.effect("keeps Progress on its Step when the pattern is edited, or moves it on", () =>
    Effect.gen(function* () {
      const client = yield* signUp("edited@example.com");
      const [a, b, c, d] = [step("ch 20"), step("sc across", 4), step("turn"), step("fasten off")];
      const pattern = yield* createPattern(client, "Scarf", [a, b, c, d]);
      const project = yield* client.projects.create({
        payload: { name: "Scarves", patternIds: [pattern.id, pattern.id, pattern.id, pattern.id] },
      });
      // On each Step in turn, the last one not started.
      const at = [b, c, d].map((line) => Option.some(line.id));
      yield* Effect.forEach(at, (stepId, index) =>
        client.projects.saveProgress({
          params: { id: project.id, projectPatternId: project.patterns[index].id },
          payload: changed({ stepId, repeat: 3, piece: 1, tally: 5, done: false }),
        }),
      );
      const save = (lines: ReadonlyArray<ReturnType<typeof step>>) =>
        client.patterns.update({
          params: { id: pattern.id },
          payload: { name: "Scarf", authorNotes: Option.none(), aliases: [], yarns: [], lines },
        });
      const progresses = client.projects
        .getById({ params: { id: project.id } })
        .pipe(Effect.map(({ patterns }) => patterns.map(({ progress }) => progress)));
      const moved = (line: ReturnType<typeof step>) => ({
        stepId: Option.some(line.id),
        repeat: 1,
        piece: 1,
        tally: 5,
        done: false,
      });

      // Reordered and edited: nothing moves.
      yield* save([c, { ...b, text: "hdc across" }, a, d]);
      assert.deepStrictEqual(yield* progresses, [
        ...at.map((stepId) => ({ stepId, repeat: 3, piece: 1, tally: 5, done: false })),
        fresh,
      ]);

      // Before the save the order is c, b, a, d. Without b and d, Progress on
      // b moves to the next Step and Progress on d, the last, to the one before.
      yield* save([a, c]);
      assert.deepStrictEqual(yield* progresses, [
        moved(a),
        { ...moved(c), repeat: 3 },
        moved(a),
        fresh,
      ]);

      // Without any Step left, nothing is started.
      yield* save([]);
      assert.deepStrictEqual(yield* progresses, [
        { ...fresh, tally: 5 },
        { ...fresh, tally: 5 },
        { ...fresh, tally: 5 },
        fresh,
      ]);

      // Deleting the pattern removes it from the project.
      yield* client.patterns.remove({ params: { id: pattern.id } });
      assert.deepStrictEqual(yield* progresses, []);
    }),
  );

  it.effect("chooses the user's colorways for the Pattern Yarns", () =>
    Effect.gen(function* () {
      const client = yield* signUp("colorful@example.com");
      const stranger = yield* signUp("colorless@example.com");
      const [main, accent, elsewhere] = [yarn("MC"), yarn("A"), yarn("MC")];
      const beanie = yield* createPattern(client, "Beanie", [], [main, accent]);
      yield* createPattern(client, "Scarf", [], [elsewhere]);
      const white = yield* createColorway(client);
      const foreign = yield* createColorway(stranger);
      const project = yield* client.projects.create({
        payload: { name: "Beanie", patternIds: [beanie.id] },
      });
      const { id } = project.patterns[0];
      const save = (yarns: ReadonlyArray<YarnChoice>) =>
        client.projects.update({
          params: { id: project.id },
          payload: { name: "Beanie", patterns: [{ id, patternId: beanie.id, yarns }] },
        });

      // Read in the order of the Pattern Yarns.
      const choices = [
        { patternYarnId: main.id, colorwayId: white.id },
        { patternYarnId: accent.id, colorwayId: white.id },
      ];
      const chosen = yield* save(choices.toReversed());
      assert.deepStrictEqual(chosen.patterns[0]?.yarns, choices);

      const errors = yield* Effect.all([
        save([{ patternYarnId: elsewhere.id, colorwayId: white.id }]).pipe(Effect.flip),
        save([{ patternYarnId: main.id, colorwayId: foreign.id }]).pipe(Effect.flip),
        save([{ patternYarnId: main.id, colorwayId: ColorwayId.make(randomUUID()) }]).pipe(
          Effect.flip,
        ),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["PatternYarnNotFound", "ColorwayNotFound", "ColorwayNotFound"],
      );
      // The failed saves changed nothing.
      assert.deepStrictEqual(
        yield* client.projects.getById({ params: { id: project.id } }),
        chosen,
      );

      // A choice goes away with its Pattern Yarn, and with its colorway.
      yield* client.patterns.update({
        params: { id: beanie.id },
        payload: {
          name: "Beanie",
          authorNotes: Option.none(),
          aliases: [],
          lines: [],
          yarns: [main],
        },
      });
      const without = yield* client.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(without.patterns[0]?.yarns, [choices[0]]);
      yield* client.colorways.remove({ params: { id: white.id } });
      const cleared = yield* client.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(cleared.patterns[0]?.yarns, []);
    }),
  );

  it.effect("hides the projects and patterns of other users", () =>
    Effect.gen(function* () {
      const owner = yield* signUp("project-owner@example.com");
      const stranger = yield* signUp("project-stranger@example.com");
      const pattern = yield* createPattern(owner, "Shawl");
      const project = yield* owner.projects.create({
        payload: { name: "Shawl", patternIds: [pattern.id] },
      });
      const params = { id: project.id };
      const own = yield* stranger.projects.create({ payload: { name: "Mine" } });
      const stolen = { id: projectPatternId(), patternId: pattern.id, yarns: [] };

      const errors = yield* Effect.all([
        stranger.projects.getById({ params }).pipe(Effect.flip),
        stranger.projects
          .update({ params, payload: { name: "Stolen", patterns: [] } })
          .pipe(Effect.flip),
        stranger.projects.remove({ params }).pipe(Effect.flip),
        stranger.projects
          .saveProgress({
            params: { ...params, projectPatternId: project.patterns[0].id },
            payload: changed({ ...fresh, done: true }),
          })
          .pipe(Effect.flip),
        // Someone else's pattern cannot be put in a project.
        stranger.projects
          .create({ payload: { name: "Stolen", patternIds: [pattern.id] } })
          .pipe(Effect.flip),
        stranger.projects
          .update({ params: { id: own.id }, payload: { name: "Mine", patterns: [stolen] } })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        [
          "ProjectNotFound",
          "ProjectNotFound",
          "ProjectNotFound",
          "ProjectPatternNotFound",
          "PatternNotFound",
          "PatternNotFound",
        ],
      );
      // Nothing was created or changed.
      assert.deepStrictEqual((yield* stranger.projects.list(firstPage)).total, 1);
      assert.deepStrictEqual(yield* stranger.projects.getById({ params: { id: own.id } }), own);
      assert.deepStrictEqual(yield* owner.projects.getById({ params }), project);

      // Another project's pattern is left alone when its id is sent.
      const attempt = yield* stranger.projects
        .update({
          params: { id: own.id },
          payload: {
            name: "Mine",
            patterns: [{ id: project.patterns[0].id, patternId: pattern.id, yarns: [] }],
          },
        })
        .pipe(Effect.result);
      assert.isTrue(Result.isFailure(attempt));
      assert.deepStrictEqual(yield* owner.projects.getById({ params }), project);
    }),
  );

  it.effect("keeps My notes per user and pattern", () =>
    Effect.gen(function* () {
      const client = yield* signUp("notes@example.com");
      const stranger = yield* signUp("nosy@example.com");
      const pattern = yield* createPattern(client, "Shawl");
      const params = { id: pattern.id };

      assert.deepStrictEqual(yield* client.patterns.getMyNotes({ params }), {
        notes: Option.none(),
      });
      const written = { notes: Option.some("Use a 4 mm hook") };
      assert.deepStrictEqual(
        yield* client.patterns.saveMyNotes({ params, payload: written }),
        written,
      );
      const rewritten = { notes: Option.some("Use a 4.5 mm hook") };
      yield* client.patterns.saveMyNotes({ params, payload: rewritten });
      assert.deepStrictEqual(yield* client.patterns.getMyNotes({ params }), rewritten);

      const errors = yield* Effect.all([
        stranger.patterns.getMyNotes({ params }).pipe(Effect.flip),
        stranger.patterns.saveMyNotes({ params, payload: written }).pipe(Effect.flip),
        stranger.patterns
          .saveMyNotes({ params, payload: { notes: Option.none() } })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["PatternNotFound", "PatternNotFound", "PatternNotFound"],
      );
      assert.deepStrictEqual(yield* client.patterns.getMyNotes({ params }), rewritten);

      // Cleared by an empty text, as by none.
      assert.deepStrictEqual(
        yield* client.patterns.saveMyNotes({ params, payload: { notes: Option.some("") } }),
        { notes: Option.none() },
      );
      const sql = yield* SqlClient.SqlClient;
      const rows = yield* sql`SELECT FROM pattern_my_notes WHERE pattern_id = ${pattern.id}`;
      assert.lengthOf(rows, 0);
    }),
  );

  it.effect("holds a Shared Pattern until its link is revoked, keeping My notes", () =>
    Effect.gen(function* () {
      const owner = yield* signUp("shared-owner@example.com");
      const viewer = yield* signUp("shared-viewer@example.com");
      const [first, second] = [step("ch 20", 3), step("sc across")];
      const pattern = yield* createPattern(owner, "Shawl", [first, second]);
      const params = { id: pattern.id };
      const mine = yield* owner.projects.create({
        payload: { name: "Mine", patternIds: [pattern.id] },
      });
      const shared = yield* owner.patterns.share({ params });
      const token = Option.getOrThrow(shared.shareToken);

      // Not before the link is opened.
      const early = yield* viewer.projects
        .create({ payload: { name: "Shawl", patternIds: [pattern.id] } })
        .pipe(Effect.flip);
      assert.strictEqual(early._tag, "PatternNotFound");
      yield* viewer.patterns.openShared({ params: { token } });

      // The viewer follows it in their own Projects, at their own pace.
      const project = yield* viewer.projects.create({
        payload: { name: "Shawl", patternIds: [pattern.id] },
      });
      const other = yield* viewer.projects.create({ payload: { name: "Someday" } });
      const added = { id: projectPatternId(), patternId: pattern.id, yarns: [] };
      yield* viewer.projects.update({
        params: { id: other.id },
        payload: { name: "Someday", patterns: [added] },
      });
      const progressOf = { id: project.id, projectPatternId: project.patterns[0].id };
      const progress = {
        stepId: Option.some(first.id),
        repeat: 2,
        piece: 1,
        tally: 12,
        done: false,
      };
      assert.deepStrictEqual(
        yield* viewer.projects.saveProgress({ params: progressOf, payload: changed(progress) }),
        progress,
      );
      const ownProgress = { ...fresh, stepId: Option.some(second.id) };
      yield* owner.projects.saveProgress({
        params: { id: mine.id, projectPatternId: mine.patterns[0].id },
        payload: changed(ownProgress),
      });
      const notes = { notes: Option.some("Use a 4 mm hook") };
      yield* viewer.patterns.saveMyNotes({ params, payload: notes });

      // The viewer reads the live pattern: their Progress follows its edits.
      yield* owner.patterns.update({
        params,
        payload: {
          name: "Wrap",
          authorNotes: Option.none(),
          aliases: [],
          yarns: [],
          lines: [second],
        },
      });
      const followed = yield* viewer.projects.getById({ params: { id: project.id } });
      assert.deepStrictEqual(
        followed.patterns.map((held) => [held.patternName, held.progress]),
        [["Wrap", { ...progress, stepId: Option.some(second.id), repeat: 1 }]],
      );
      assert.strictEqual(
        (yield* viewer.projects.list({ query: { ...firstPage.query, patternId: pattern.id } }))
          .total,
        2,
      );

      // Revoking takes it out of the viewer's Projects, which stay, and
      // leaves the owner's alone.
      yield* owner.patterns.unshare({ params });
      for (const id of [project.id, other.id]) {
        assert.deepStrictEqual((yield* viewer.projects.getById({ params: { id } })).patterns, []);
      }
      assert.strictEqual((yield* viewer.projects.list(firstPage)).total, 2);
      const kept = yield* owner.projects.getById({ params: { id: mine.id } });
      assert.deepStrictEqual(
        kept.patterns.map((held) => held.progress),
        [ownProgress],
      );
      const gone = yield* Effect.all([
        viewer.projects
          .saveProgress({ params: progressOf, payload: changed(fresh) })
          .pipe(Effect.flip),
        viewer.projects
          .update({ params: { id: other.id }, payload: { name: "Someday", patterns: [added] } })
          .pipe(Effect.flip),
        viewer.patterns.getMyNotes({ params }).pipe(Effect.flip),
        viewer.patterns.saveMyNotes({ params, payload: notes }).pipe(Effect.flip),
        viewer.patterns.openShared({ params: { token } }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        gone.map((error) => error._tag),
        [
          "ProjectPatternNotFound",
          "PatternNotFound",
          "PatternNotFound",
          "PatternNotFound",
          "ShareLinkNotFound",
        ],
      );

      // Shared again under a new link, which former viewers must open: their
      // My notes are back, their Progress is not.
      const reshared = yield* owner.patterns.share({ params });
      const newToken = Option.getOrThrow(reshared.shareToken);
      assert.notStrictEqual(newToken, token);
      const stale = yield* Effect.all([
        viewer.patterns.openShared({ params: { token } }).pipe(Effect.flip),
        viewer.patterns.getById({ params }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        stale.map((error) => error._tag),
        ["ShareLinkNotFound", "PatternNotFound"],
      );
      const reopened = yield* viewer.patterns.openShared({ params: { token: newToken } });
      assert.deepStrictEqual([reopened.name, reopened.owned], ["Wrap", false]);
      assert.deepStrictEqual(yield* viewer.patterns.getMyNotes({ params }), notes);
      assert.deepStrictEqual(
        (yield* viewer.projects.getById({ params: { id: project.id } })).patterns,
        [],
      );
    }),
  );

  it.effect("keeps project names unique per user, regardless of case", () =>
    Effect.gen(function* () {
      const client = yield* signUp("project-namer@example.com");
      const project = yield* client.projects.create({ payload: { name: "Cardigan" } });
      const other = yield* client.projects.create({ payload: { name: "Socks" } });

      const errors = yield* Effect.all([
        client.projects.create({ payload: { name: "CARDIGAN" } }).pipe(Effect.flip),
        client.projects
          .update({ params: { id: other.id }, payload: { name: "cardigan", patterns: [] } })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["ProjectNameTaken", "ProjectNameTaken"],
      );

      // Renaming a project to its own name, in another case, is no conflict.
      const renamed = yield* client.projects.update({
        params: { id: project.id },
        payload: { name: "CARDIGAN", patterns: [] },
      });
      assert.strictEqual(renamed.name, "CARDIGAN");

      // Another user may use the same name.
      const stranger = yield* signUp("project-namesake@example.com");
      const theirs = yield* stranger.projects.create({ payload: { name: "Cardigan" } });
      assert.strictEqual(theirs.name, "Cardigan");
    }),
  );

  it.effect("keeps concurrent creates within the per-user project limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("busy@example.com");
      const { id } = yield* client.projects.create({ payload: { name: "Coaster" } });
      // One project short of the limit.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO projects (id, user_id, name, created_at, updated_at)
        SELECT gen_random_uuid(), user_id, name || ' ' || n, now(), now()
        FROM projects, generate_series(1, ${MAX_PROJECTS_PER_USER - 2}) AS n
        WHERE id = ${id}
      `;

      const results = yield* Effect.all(
        Array.from({ length: 3 }, (_, n) =>
          client.projects.create({ payload: { name: `Mat ${n}` } }).pipe(Effect.result),
        ),
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure);
      assert.deepStrictEqual(
        failures.map((failure) => failure._tag),
        ["ProjectLimitReached", "ProjectLimitReached"],
      );
      assert.strictEqual((yield* client.projects.list(firstPage)).total, MAX_PROJECTS_PER_USER);
    }),
  );
});

import { assert, layer } from "@effect/vitest";
import {
  Api,
  FileContentType,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES_PER_USER,
  MAX_PATTERNS_PER_USER,
  MAX_PHOTOS_PER_USER,
  MAX_RESOURCES_PER_PATTERN,
  MAX_TEXT_LENGTH,
  PatternId,
  PatternYarnId,
  ResourceId,
  SectionId,
  ShareToken,
  StepId,
} from "@woolywonders/core";
import { Effect, Option, Result } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";

import { signUp, signUpCookie, storedObjects, TestServerLayer } from "#/core/http/test-server.ts";

type Client = Effect.Success<ReturnType<typeof signUp>>;

const section = (title: string) =>
  ({ kind: "section", id: SectionId.make(randomUUID()), title, count: 1, images: [] }) as const;
const step = (text: string, repeat = 1) =>
  ({ kind: "step", id: StepId.make(randomUUID()), text, repeat }) as const;
const yarn = (label: string) =>
  ({
    id: PatternYarnId.make(randomUUID()),
    label,
    weight: "medium",
    color: Option.none(),
  }) as const;

// As sent over the wire.
const jsonYarn = (label: string) => ({ ...yarn(label), color: null });

const empty = { authorNotes: Option.none(), yarns: [], aliases: [], lines: [] };

const firstPage = { query: { limit: 20, offset: 0 } };

// The first bytes of each type the server knows, and a file of none.
const bytesOf = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
const pdf = bytesOf("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const webp = bytesOf("RIFF\0\0\0\0WEBPVP8 ");
const text = bytesOf("Round 1: 6 sc in a magic ring");

// A multipart upload: the file under the name and content type the browser
// gives it, and the text field of the endpoint, if any.
const fileForm = (
  bytes: Uint8Array<ArrayBuffer>,
  fileName: string,
  type: string,
  fields: Record<string, string> = {},
) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), fileName);
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
};
const pdfForm = (fileName = "pattern.pdf") => fileForm(pdf, fileName, "application/pdf");

// The keys of the objects stored for a pattern.
const storedFor = (id: PatternId) =>
  [...storedObjects.keys()].filter((key) => key.includes(`/patterns/${id}/`));

// The raw HTTP client of a new user, next to their typed one.
const signUpRaw = Effect.fn(function* (email: string) {
  const cookie = yield* signUpCookie(email);
  const withCookie = HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie));
  const http = (yield* HttpClient.HttpClient).pipe(withCookie);
  const client = yield* HttpApiClient.make(Api, { transformClient: withCookie });
  return { http, client };
});

// A colorway of a new yarn of a new brand, to hold photos.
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

layer(TestServerLayer, { timeout: "2 minutes" })("Pattern HTTP API", (it) => {
  it.effect("rejects requests without a session", () =>
    Effect.gen(function* () {
      const anonymous = yield* HttpApiClient.make(Api);
      const error = yield* anonymous.patterns.list(firstPage).pipe(Effect.flip);
      assert.strictEqual(error._tag, "Unauthorized");
    }),
  );

  it.effect("creates an empty pattern, lists and deletes it", () =>
    Effect.gen(function* () {
      const client = yield* signUp("pattern@example.com");

      const created = yield* client.patterns.create({ payload: { name: "Granny square" } });
      assert.strictEqual(created.name, "Granny square");
      assert.deepStrictEqual(created.authorNotes, Option.none());
      assert.strictEqual(created.kind, "written");
      assert.deepStrictEqual(
        [created.yarns, created.aliases, created.lines, created.resources],
        [[], [], [], []],
      );
      assert.deepStrictEqual(
        yield* client.patterns.getById({ params: { id: created.id } }),
        created,
      );

      const second = yield* client.patterns.create({ payload: { name: "Beanie" } });
      // Under the test clock both are created in the same instant, so only
      // the paging is asserted, not which of the two comes first.
      const first = yield* client.patterns.list({ query: { limit: 1, offset: 0 } });
      const next = yield* client.patterns.list({ query: { limit: 1, offset: 1 } });
      assert.strictEqual(first.total, 2);
      assert.deepStrictEqual(Object.keys(first.items[0] ?? {}).toSorted(), [
        "createdAt",
        "id",
        "kind",
        "name",
        "owned",
        "updatedAt",
      ]);
      assert.deepStrictEqual(
        [...first.items, ...next.items].map((item) => item.id).toSorted(),
        [created.id, second.id].toSorted(),
      );

      yield* client.patterns.remove({ params: { id: created.id } });
      const error = yield* client.patterns
        .getById({ params: { id: created.id } })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "PatternNotFound");
    }),
  );

  it.effect("saves the whole pattern in order, with its errors", () =>
    Effect.gen(function* () {
      const client = yield* signUp("writer@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Beanie" } });

      const payload = {
        name: "Striped beanie",
        authorNotes: Option.some("Worked in the round"),
        yarns: [yarn("MC"), { ...yarn("A"), color: Option.some("red" as const) }],
        aliases: [
          { name: "puff", definition: "yo, insert hook, yo, pull up a loop" },
          { name: "shell", works: 1, makes: 5 },
        ],
        lines: [
          step("ch 4, join"),
          section("Crown"),
          step("6 sc in ring"),
          step("", 3),
          section("Body"),
          step("not a step at all", 12),
        ],
      } as const;
      const updated = yield* client.patterns.update({ params: { id }, payload });
      const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...document } = updated;
      assert.deepStrictEqual(document, {
        ...payload,
        kind: "written",
        resources: [],
        owned: true,
        shareToken: Option.none(),
      });
      assert.deepStrictEqual(yield* client.patterns.getById({ params: { id } }), updated);

      // Emptied again.
      const emptied = yield* client.patterns.update({
        params: { id },
        payload: { ...empty, name: "Beanie" },
      });
      assert.deepStrictEqual(
        [emptied.authorNotes, emptied.yarns, emptied.aliases, emptied.lines],
        [Option.none(), [], [], []],
      );
    }),
  );

  it.effect("keeps the ids of the lines and yarns sent again", () =>
    Effect.gen(function* () {
      const client = yield* signUp("editor@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Scarf" } });
      const [first, second, third] = [step("ch 20"), step("sc across"), step("turn")];
      const [main, accent] = [yarn("MC"), yarn("A")];
      yield* client.patterns.update({
        params: { id },
        payload: { ...empty, name: "Scarf", yarns: [main, accent], lines: [first, second, third] },
      });

      // Reordered, edited, one removed and one added.
      const added = section("Border");
      const lines = [{ ...third, text: "ch 1, turn", repeat: 4 }, added, first];
      const yarns = [{ ...accent, label: "CC" }];
      const updated = yield* client.patterns.update({
        params: { id },
        payload: { ...empty, name: "Scarf", yarns, lines },
      });
      assert.deepStrictEqual(updated.lines, lines);
      assert.deepStrictEqual(updated.yarns, yarns);

      const sql = yield* SqlClient.SqlClient;
      const rows = yield* sql`SELECT id FROM pattern_steps WHERE id = ${second.id}`;
      assert.lengthOf(rows, 0);
    }),
  );

  it.effect("keeps a section's count and its image Resources only", () =>
    Effect.gen(function* () {
      const client = yield* signUp("sections@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Bear" } });
      const params = { id };
      const add = (bytes: Uint8Array<ArrayBuffer>, name: string, type: string) =>
        client.patterns.addFile({ params, payload: fileForm(bytes, name, type) });
      const front = yield* add(png, "front.png", "image/png");
      const back = yield* add(jpeg, "back.jpg", "image/jpeg");
      const scan = yield* add(pdf, "scan.pdf", "application/pdf");

      const legs = { ...section("Legs"), count: 4, images: [back.id, scan.id, front.id] };
      const saved = yield* client.patterns.update({
        params,
        payload: { ...empty, name: "Bear", lines: [legs, step("6 sc in ring")] },
      });
      // In the order sent, without the PDF.
      assert.deepStrictEqual(saved.lines[0], { ...legs, images: [back.id, front.id] });

      // A removed image leaves the section.
      yield* client.patterns.removeResource({ params: { id, resourceId: back.id } });
      const read = yield* client.patterns.getById({ params });
      assert.deepStrictEqual(read.lines[0], { ...legs, images: [front.id] });
    }),
  );

  it.effect("hides the patterns of other users", () =>
    Effect.gen(function* () {
      const owner = yield* signUp("pattern-owner@example.com");
      const stranger = yield* signUp("pattern-stranger@example.com");
      const pattern = yield* owner.patterns.create({ payload: { name: "Shawl" } });
      const params = { id: pattern.id };

      const errors = yield* Effect.all([
        stranger.patterns.getById({ params }).pipe(Effect.flip),
        stranger.patterns
          .update({ params, payload: { ...empty, name: "Stolen" } })
          .pipe(Effect.flip),
        stranger.patterns.remove({ params }).pipe(Effect.flip),
        stranger.patterns
          .getById({ params: { id: PatternId.make(randomUUID()) } })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["PatternNotFound", "PatternNotFound", "PatternNotFound", "PatternNotFound"],
      );
      assert.deepStrictEqual((yield* stranger.patterns.list(firstPage)).total, 0);
      assert.deepStrictEqual(yield* owner.patterns.getById({ params }), pattern);
    }),
  );

  it.effect("leaves another pattern's rows alone when their ids are sent", () =>
    Effect.gen(function* () {
      const owner = yield* signUp("victim@example.com");
      const stranger = yield* signUp("thief@example.com");
      const target = yield* owner.patterns.create({ payload: { name: "Shawl" } });
      const victim = yield* owner.patterns.update({
        params: { id: target.id },
        payload: {
          ...empty,
          name: "Shawl",
          yarns: [yarn("MC")],
          lines: [section("Body"), step("ch 30")],
        },
      });
      const own = yield* stranger.patterns.create({ payload: { name: "Mine" } });

      const [title, first] = victim.lines;
      const attempts = yield* Effect.forEach(
        [
          { lines: [{ ...first, text: "stolen" }] },
          { lines: [{ ...title, title: "Stolen" }] },
          { yarns: [{ ...victim.yarns[0], label: "Stolen" }] },
        ],
        (stolen) =>
          stranger.patterns
            .update({ params: { id: own.id }, payload: { ...empty, name: "Renamed", ...stolen } })
            .pipe(Effect.result),
      );
      assert.isTrue(attempts.every(Result.isFailure));

      assert.deepStrictEqual(yield* owner.patterns.getById({ params: { id: target.id } }), victim);
      // The failed saves changed nothing.
      assert.deepStrictEqual(yield* stranger.patterns.getById({ params: { id: own.id } }), own);
    }),
  );

  it.effect("rejects invalid patterns", () =>
    Effect.gen(function* () {
      const cookie = yield* signUpCookie("invalid@example.com");
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
      );
      const client = yield* HttpApiClient.make(Api, {
        transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("cookie", cookie)),
      });
      const { id } = yield* client.patterns.create({ payload: { name: "Draft" } });

      const document = { name: "Draft", authorNotes: null, yarns: [], aliases: [], lines: [] };
      const repeated = step("sc");
      const statuses = yield* Effect.forEach(
        [
          document,
          { ...document, lines: [step("sc", 0)] },
          { ...document, lines: [repeated, repeated] },
          { ...document, yarns: [jsonYarn("A, B")] },
          { ...document, yarns: [jsonYarn("Main color"), jsonYarn(" main  COLOR")] },
          { ...document, name: "" },
        ],
        (body) =>
          http
            .execute(
              HttpClientRequest.put(`/api/patterns/${id}`).pipe(
                HttpClientRequest.bodyJsonUnsafe(body),
              ),
            )
            .pipe(Effect.map((response) => response.status)),
      );
      assert.deepStrictEqual(statuses, [200, 400, 400, 400, 400, 400]);
    }),
  );

  it.effect("keeps concurrent creates within the per-user pattern limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("prolific@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Coaster" } });
      // One pattern short of the limit.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO patterns (id, user_id, name, aliases, created_at, updated_at)
        SELECT gen_random_uuid(), user_id, name, aliases, now(), now()
        FROM patterns, generate_series(1, ${MAX_PATTERNS_PER_USER - 2})
        WHERE id = ${id}
      `;

      const results = yield* Effect.all(
        Array.from({ length: 3 }, () =>
          client.patterns.create({ payload: { name: "Coaster" } }).pipe(Effect.result),
        ),
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure);
      assert.deepStrictEqual(
        failures.map((failure) => failure._tag),
        ["PatternLimitReached", "PatternLimitReached"],
      );
      assert.strictEqual((yield* client.patterns.list(firstPage)).total, MAX_PATTERNS_PER_USER);
    }),
  );

  it.effect("uploads a PDF Pattern, serves its PDF and deletes both", () =>
    Effect.gen(function* () {
      const { http, client } = yield* signUpRaw("uploader@example.com");

      const created = yield* client.patterns.upload({ payload: pdfForm("Granny square.PDF") });
      assert.strictEqual(created.kind, "pdf");
      assert.strictEqual(created.name, "Granny square");
      assert.deepStrictEqual(
        [created.authorNotes, created.yarns, created.aliases, created.lines, created.resources],
        [Option.none(), [], [], [], []],
      );
      assert.deepStrictEqual(
        yield* client.patterns.getById({ params: { id: created.id } }),
        created,
      );
      const listed = yield* client.patterns.list(firstPage);
      assert.deepStrictEqual(
        listed.items.map((item) => [item.id, item.kind]),
        [[created.id, "pdf"]],
      );

      // Stored as sent under its owner's and its pattern's prefix, a key that
      // the API never gives away.
      const [key, ...others] = storedFor(created.id);
      assert.deepStrictEqual(others, []);
      assert.match(key ?? "", new RegExp(`^users/[^/]+/patterns/${created.id}/[0-9a-f-]{36}$`));
      assert.strictEqual(storedObjects.get(key ?? ""), "application/pdf");
      const json = yield* http.get(`/api/patterns/${created.id}`);
      assert.notInclude(yield* json.text, "users/");

      const response = yield* http.get(`/api/patterns/${created.id}/file`);
      assert.strictEqual(response.status, 200);
      assert.strictEqual(response.headers["content-type"], "application/pdf");
      assert.strictEqual(response.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(response.headers["cache-control"], "private, no-store");
      assert.strictEqual(
        response.headers["content-disposition"],
        `inline; filename="Granny square.pdf"; filename*=UTF-8''Granny%20square.pdf`,
      );
      assert.deepStrictEqual(new Uint8Array(yield* response.arrayBuffer), pdf);
      assert.deepStrictEqual(yield* client.patterns.getFile({ params: { id: created.id } }), pdf);

      // Named by the payload rather than the file, or by neither.
      const named = yield* client.patterns.upload({
        payload: fileForm(pdf, "scan-0042.pdf", "application/pdf", { name: "  Shawl " }),
      });
      assert.strictEqual(named.name, "Shawl");
      const unnamed = yield* client.patterns.upload({ payload: pdfForm(".pdf") });
      assert.strictEqual(unnamed.name, "Untitled pattern");
      const long = yield* client.patterns.upload({
        payload: pdfForm(`${"é".repeat(MAX_TEXT_LENGTH + 20)}.pdf`),
      });
      assert.strictEqual(long.name, "é".repeat(MAX_TEXT_LENGTH));

      // My notes, like any Pattern.
      const notes = { notes: Option.some("Use a 4 mm hook") };
      const params = { id: created.id };
      assert.deepStrictEqual(yield* client.patterns.saveMyNotes({ params, payload: notes }), notes);

      // A Written Pattern has no PDF.
      const written = yield* client.patterns.create({ payload: { name: "Beanie" } });
      const error = yield* client.patterns
        .getFile({ params: { id: written.id } })
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "PatternNotFound");

      yield* client.patterns.remove({ params });
      assert.deepStrictEqual(storedFor(created.id), []);
      const gone = yield* client.patterns.getFile({ params }).pipe(Effect.flip);
      assert.strictEqual(gone._tag, "PatternNotFound");
      // The others kept theirs.
      assert.lengthOf(storedFor(named.id), 1);
    }),
  );

  it.effect("saves a name and Author notes on a PDF Pattern, and nothing written", () =>
    Effect.gen(function* () {
      const client = yield* signUp("pdf-editor@example.com");
      const { id } = yield* client.patterns.upload({ payload: pdfForm("Scarf.pdf") });
      const params = { id };

      const renamed = yield* client.patterns.update({
        params,
        payload: { ...empty, name: "Lace scarf", authorNotes: Option.some("From the 1987 issue") },
      });
      assert.deepStrictEqual(
        [renamed.kind, renamed.name, renamed.authorNotes],
        ["pdf", "Lace scarf", Option.some("From the 1987 issue")],
      );

      const errors = yield* Effect.forEach(
        [
          { lines: [step("ch 20")] },
          { lines: [section("Body")] },
          { yarns: [yarn("MC")] },
          { aliases: [{ name: "shell", works: 1, makes: 5 }] },
        ],
        (written) =>
          client.patterns
            .update({ params, payload: { ...empty, name: "Rewritten", ...written } })
            .pipe(Effect.flip),
      );
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        ["NotAWrittenPattern", "NotAWrittenPattern", "NotAWrittenPattern", "NotAWrittenPattern"],
      );
      // The refused saves changed nothing, not even the name.
      assert.deepStrictEqual(yield* client.patterns.getById({ params }), renamed);
    }),
  );

  it.effect("reads the type of a file from its first bytes, whatever it claims", () =>
    Effect.gen(function* () {
      const client = yield* signUp("sniffed@example.com");
      const stored = storedObjects.size;

      // Named and typed as a PDF, but not one.
      const refused = yield* Effect.forEach([text, png, new Uint8Array()], (bytes) =>
        client.patterns
          .upload({ payload: fileForm(bytes, "pattern.pdf", "application/pdf") })
          .pipe(Effect.flip),
      );
      for (const error of refused) {
        assert.strictEqual(error._tag, "InvalidFile");
        assert.deepStrictEqual("expected" in error && error.expected, ["application/pdf"]);
      }
      assert.strictEqual(storedObjects.size, stored);
      assert.strictEqual((yield* client.patterns.list(firstPage)).total, 0);

      // A PDF, whatever its name and content type.
      const pattern = yield* client.patterns.upload({
        payload: fileForm(pdf, "photo.png", "image/png"),
      });
      assert.deepStrictEqual([pattern.kind, pattern.name], ["pdf", "photo.png"]);
      assert.deepStrictEqual(
        storedFor(pattern.id).map((key) => storedObjects.get(key)),
        ["application/pdf"],
      );

      // A Resource is a PDF or an image, typed by its bytes alone.
      const params = { id: pattern.id };
      const resources = yield* Effect.forEach([pdf, jpeg, png, webp], (bytes) =>
        client.patterns.addFile({ params, payload: fileForm(bytes, "file.txt", "text/plain") }),
      );
      assert.deepStrictEqual(
        resources.map((resource) => resource.kind === "file" && resource.contentType),
        ["application/pdf", "image/jpeg", "image/png", "image/webp"],
      );
      const error = yield* client.patterns
        .addFile({ params, payload: fileForm(text, "chart.png", "image/png") })
        .pipe(Effect.flip);
      assert.deepStrictEqual(
        [error._tag, "expected" in error && error.expected],
        ["InvalidFile", FileContentType.literals],
      );
      assert.lengthOf(storedFor(pattern.id), 5);
    }),
  );

  it.effect("refuses a file over the size limit while reading it, storing nothing", () =>
    Effect.gen(function* () {
      const { http, client } = yield* signUpRaw("oversized@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Blanket" } });
      const stored = storedObjects.size;
      // A few kilobytes and a single byte over: the first stops the upload, the
      // second is measured once read.
      const oversized = new Uint8Array(MAX_FILE_SIZE_BYTES + 2048);
      oversized.set(pdf);

      const statuses = yield* Effect.forEach(
        [
          ["/api/patterns/upload", oversized],
          [`/api/patterns/${id}/resources/file`, oversized],
          ["/api/patterns/upload", oversized.subarray(0, MAX_FILE_SIZE_BYTES + 1)],
          [`/api/patterns/${id}/resources/file`, oversized.subarray(0, MAX_FILE_SIZE_BYTES + 1)],
        ] as const,
        ([url, bytes]) =>
          http
            .execute(
              HttpClientRequest.post(url).pipe(
                HttpClientRequest.bodyFormData(fileForm(bytes, "big.pdf", "application/pdf")),
              ),
            )
            .pipe(Effect.map((response) => response.status)),
      );
      assert.deepStrictEqual(statuses, [413, 413, 413, 413]);
      assert.strictEqual(storedObjects.size, stored);
      assert.strictEqual((yield* client.patterns.list(firstPage)).total, 1);
      assert.deepStrictEqual((yield* client.patterns.getById({ params: { id } })).resources, []);

      // A file of exactly the limit is taken.
      const pattern = yield* client.patterns.upload({
        payload: fileForm(oversized.subarray(0, MAX_FILE_SIZE_BYTES), "big.pdf", "application/pdf"),
      });
      assert.strictEqual(pattern.kind, "pdf");
    }),
  );

  it.effect("adds, renames, reorders and removes Resources", () =>
    Effect.gen(function* () {
      const { http, client } = yield* signUpRaw("resources@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Cardigan" } });
      const params = { id };

      const link = yield* client.patterns.addLink({
        params,
        payload: { url: "https://example.com/watch?v=1", title: Option.some("Video") },
      });
      assert.deepStrictEqual(
        { ...link },
        {
          id: link.id,
          title: Option.some("Video"),
          kind: "link",
          url: "https://example.com/watch?v=1",
        },
      );
      const untitled = yield* client.patterns.addLink({
        params,
        payload: { url: "http://example.com", title: Option.none() },
      });
      assert.deepStrictEqual(untitled.title, Option.none());

      // A file is titled after itself unless given a title.
      const chart = yield* client.patterns.addFile({
        params,
        payload: fileForm(png, "Chart A.png", "image/png"),
      });
      assert.deepStrictEqual(
        { ...chart },
        { id: chart.id, title: Option.some("Chart A.png"), kind: "file", contentType: "image/png" },
      );
      const titled = yield* client.patterns.addFile({
        params,
        payload: fileForm(pdf, "scan.pdf", "application/pdf", { title: "Errata" }),
      });
      assert.deepStrictEqual(titled.title, Option.some("Errata"));
      const long = yield* client.patterns.addFile({
        params,
        payload: fileForm(jpeg, `${"a".repeat(MAX_TEXT_LENGTH + 20)}.jpg`, "image/jpeg"),
      });
      assert.deepStrictEqual(long.title, Option.some("a".repeat(MAX_TEXT_LENGTH)));
      const nameless = yield* client.patterns.addFile({
        params,
        payload: fileForm(webp, " ", "image/webp"),
      });
      assert.deepStrictEqual(nameless.title, Option.none());

      const added = [link, untitled, chart, titled, long, nameless];
      assert.deepStrictEqual((yield* client.patterns.getById({ params })).resources, added);
      assert.lengthOf(storedFor(id), 4);

      // Renamed, and cleared by null.
      const renamed = yield* client.patterns.renameResource({
        params: { id, resourceId: chart.id },
        payload: { title: Option.some("Chart") },
      });
      assert.deepStrictEqual(renamed, { ...chart, title: Option.some("Chart") });
      const cleared = yield* client.patterns.renameResource({
        params: { id, resourceId: link.id },
        payload: { title: Option.none() },
      });
      assert.deepStrictEqual(cleared, { ...link, title: Option.none() });

      // Reordered, all of them or not at all.
      const current = [cleared, untitled, renamed, titled, long, nameless];
      const reversed = current.toReversed();
      const ids = reversed.map((resource) => resource.id);
      assert.deepStrictEqual(
        yield* client.patterns.reorderResources({ params, payload: { ids } }),
        reversed,
      );
      const stray = ResourceId.make(randomUUID());
      const errors = yield* Effect.forEach([ids.slice(1), [...ids, stray], []], (partial) =>
        client.patterns.reorderResources({ params, payload: { ids: partial } }).pipe(Effect.flip),
      );
      assert.deepStrictEqual(
        errors.map((error) => [error._tag, "id" in error && error.id]),
        [
          ["ResourceNotFound", ids[0]],
          ["ResourceNotFound", stray],
          ["ResourceNotFound", ids[0]],
        ],
      );
      assert.deepStrictEqual((yield* client.patterns.getById({ params })).resources, reversed);

      // A file is served under its own type; a link has none.
      const response = yield* http.get(`/api/patterns/${id}/resources/${chart.id}/file`);
      assert.strictEqual(response.status, 200);
      assert.strictEqual(response.headers["content-type"], "image/png");
      assert.strictEqual(response.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(response.headers["cache-control"], "private, no-store");
      assert.strictEqual(
        response.headers["content-disposition"],
        `inline; filename="Chart.png"; filename*=UTF-8''Chart.png`,
      );
      assert.deepStrictEqual(new Uint8Array(yield* response.arrayBuffer), png);
      assert.deepStrictEqual(
        yield* client.patterns.getResourceFile({ params: { id, resourceId: titled.id } }),
        pdf,
      );
      const missing = yield* Effect.forEach([link.id, stray], (resourceId) =>
        client.patterns.getResourceFile({ params: { id, resourceId } }).pipe(Effect.flip),
      );
      assert.deepStrictEqual(
        missing.map((error) => error._tag),
        ["ResourceNotFound", "ResourceNotFound"],
      );

      // Removed with its file.
      yield* client.patterns.removeResource({ params: { id, resourceId: chart.id } });
      yield* client.patterns.removeResource({ params: { id, resourceId: link.id } });
      assert.lengthOf(storedFor(id), 3);
      const removed = yield* Effect.all([
        client.patterns.getResourceFile({ params: { id, resourceId: chart.id } }).pipe(Effect.flip),
        client.patterns.removeResource({ params: { id, resourceId: chart.id } }).pipe(Effect.flip),
        client.patterns
          .renameResource({
            params: { id, resourceId: chart.id },
            payload: { title: Option.none() },
          })
          .pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        removed.map((error) => error._tag),
        ["ResourceNotFound", "ResourceNotFound", "ResourceNotFound"],
      );
      assert.deepStrictEqual(
        (yield* client.patterns.getById({ params })).resources,
        reversed.filter((resource) => resource.id !== chart.id && resource.id !== link.id),
      );

      // The pattern takes the remaining files with it.
      yield* client.patterns.remove({ params });
      assert.deepStrictEqual(storedFor(id), []);
    }),
  );

  it.effect("keeps Resources on a PDF Pattern, deleted with its PDF", () =>
    Effect.gen(function* () {
      const client = yield* signUp("pdf-resources@example.com");
      const { id } = yield* client.patterns.upload({ payload: pdfForm() });
      const params = { id };

      const link = yield* client.patterns.addLink({
        params,
        payload: { url: "https://example.com", title: Option.none() },
      });
      const photo = yield* client.patterns.addFile({
        params,
        payload: fileForm(jpeg, "finished.jpg", "image/jpeg"),
      });
      assert.deepStrictEqual((yield* client.patterns.getById({ params })).resources, [link, photo]);
      assert.lengthOf(storedFor(id), 2);

      yield* client.patterns.remove({ params });
      assert.deepStrictEqual(storedFor(id), []);
    }),
  );

  it.effect("refuses links that are not http or https", () =>
    Effect.gen(function* () {
      const { http, client } = yield* signUpRaw("linker@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Mittens" } });

      const statuses = yield* Effect.forEach(
        [
          "javascript:alert(document.cookie)",
          "JavaScript:alert(1)",
          "data:text/html,<script>alert(1)</script>",
          "ftp://example.com/pattern.pdf",
          "example.com",
          "https://example.com/pattern",
        ],
        (url) =>
          http
            .execute(
              HttpClientRequest.post(`/api/patterns/${id}/resources/link`).pipe(
                HttpClientRequest.bodyJsonUnsafe({ url, title: null }),
              ),
            )
            .pipe(Effect.map((response) => response.status)),
      );
      assert.deepStrictEqual(statuses, [400, 400, 400, 400, 400, 201]);
      const { resources } = yield* client.patterns.getById({ params: { id } });
      assert.deepStrictEqual(
        resources.map((resource) => resource.kind === "link" && resource.url),
        ["https://example.com/pattern"],
      );
    }),
  );

  it.effect("hides the PDF, the Resources and their files of other users", () =>
    Effect.gen(function* () {
      const owner = yield* signUp("file-owner@example.com");
      const stranger = yield* signUp("file-stranger@example.com");
      const pattern = yield* owner.patterns.upload({ payload: pdfForm("Secret.pdf") });
      const params = { id: pattern.id };
      const chart = yield* owner.patterns.addFile({
        params,
        payload: fileForm(png, "chart.png", "image/png"),
      });
      const resource = { id: pattern.id, resourceId: chart.id };
      const stored = storedObjects.size;

      const errors = yield* Effect.all([
        stranger.patterns.getFile({ params }).pipe(Effect.flip),
        stranger.patterns.getResourceFile({ params: resource }).pipe(Effect.flip),
        stranger.patterns
          .addLink({ params, payload: { url: "https://example.com", title: Option.none() } })
          .pipe(Effect.flip),
        stranger.patterns
          .addFile({ params, payload: fileForm(png, "mine.png", "image/png") })
          .pipe(Effect.flip),
        stranger.patterns
          .reorderResources({ params, payload: { ids: [chart.id] } })
          .pipe(Effect.flip),
        stranger.patterns.reorderResources({ params, payload: { ids: [] } }).pipe(Effect.flip),
        stranger.patterns
          .renameResource({ params: resource, payload: { title: Option.some("Stolen") } })
          .pipe(Effect.flip),
        stranger.patterns.removeResource({ params: resource }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        errors.map((error) => error._tag),
        Array.from({ length: 8 }, () => "PatternNotFound"),
      );
      // A Resource is only reached through its own pattern.
      const own = yield* stranger.patterns.create({ payload: { name: "Mine" } });
      const through = yield* stranger.patterns
        .getResourceFile({ params: { id: own.id, resourceId: chart.id } })
        .pipe(Effect.flip);
      assert.strictEqual(through._tag, "ResourceNotFound");

      assert.strictEqual(storedObjects.size, stored);
      assert.deepStrictEqual((yield* owner.patterns.getById({ params })).resources, [chart]);
      assert.deepStrictEqual(yield* owner.patterns.getFile({ params }), pdf);
    }),
  );

  it.effect("shares a pattern read-only with those who open its link", () =>
    Effect.gen(function* () {
      const owner = yield* signUp("share-owner@example.com");
      const viewer = yield* signUp("share-viewer@example.com");
      const stranger = yield* signUp("share-stranger@example.com");
      const uploaded = yield* owner.patterns.upload({ payload: pdfForm("Shawl.pdf") });
      const params = { id: uploaded.id };
      const chart = yield* owner.patterns.addFile({
        params,
        payload: fileForm(png, "chart.png", "image/png"),
      });
      const resource = { id: uploaded.id, resourceId: chart.id };
      const link = { url: "https://example.com", title: Option.none() };
      assert.deepStrictEqual([uploaded.owned, uploaded.shareToken], [true, Option.none()]);

      const shared = yield* owner.patterns.share({ params });
      const token = Option.getOrThrow(shared.shareToken);
      assert.deepStrictEqual(shared, {
        ...uploaded,
        resources: [chart],
        shareToken: shared.shareToken,
      });
      // Shared again, it keeps its link.
      assert.deepStrictEqual(yield* owner.patterns.share({ params }), shared);
      assert.deepStrictEqual(yield* owner.patterns.getById({ params }), shared);

      // The link is only opened signed in, and sharing alone shows nothing
      // to who has not opened it.
      const anonymous = yield* HttpApiClient.make(Api);
      const unauthorized = yield* anonymous.patterns
        .openShared({ params: { token } })
        .pipe(Effect.flip);
      assert.strictEqual(unauthorized._tag, "Unauthorized");
      const hidden = yield* Effect.all([
        stranger.patterns.getById({ params }).pipe(Effect.flip),
        stranger.patterns.getFile({ params }).pipe(Effect.flip),
        stranger.patterns.getResourceFile({ params: resource }).pipe(Effect.flip),
        stranger.patterns.getMyNotes({ params }).pipe(Effect.flip),
        stranger.patterns
          .saveMyNotes({ params, payload: { notes: Option.some("Mine") } })
          .pipe(Effect.flip),
        stranger.projects
          .create({ payload: { name: "Stolen", patternIds: [uploaded.id] } })
          .pipe(Effect.flip),
        stranger.patterns.share({ params }).pipe(Effect.flip),
        stranger.patterns.unshare({ params }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        hidden.map((error) => error._tag),
        Array.from({ length: 8 }, () => "PatternNotFound"),
      );
      assert.strictEqual((yield* stranger.patterns.list(firstPage)).total, 0);
      const guess = yield* stranger.patterns
        .openShared({ params: { token: ShareToken.make(randomBytes(32).toString("base64url")) } })
        .pipe(Effect.flip);
      assert.strictEqual(guess._tag, "ShareLinkNotFound");

      // The viewer reads all of it, but neither owns it nor learns its link.
      const opened = yield* viewer.patterns.openShared({ params: { token } });
      assert.deepStrictEqual(opened, { ...shared, owned: false, shareToken: Option.none() });
      assert.deepStrictEqual(yield* viewer.patterns.openShared({ params: { token } }), opened);
      assert.deepStrictEqual(yield* viewer.patterns.getById({ params }), opened);
      assert.deepStrictEqual(yield* viewer.patterns.getFile({ params }), pdf);
      assert.deepStrictEqual(yield* viewer.patterns.getResourceFile({ params: resource }), png);
      const own = yield* viewer.patterns.create({ payload: { name: "Mine" } });
      const listed = yield* viewer.patterns.list(firstPage);
      assert.strictEqual(listed.total, 2);
      assert.deepStrictEqual(
        new Map(listed.items.map((item) => [item.id, item.owned])),
        new Map([
          [uploaded.id, false],
          [own.id, true],
        ]),
      );
      // The owner opening their own link stays its owner.
      assert.deepStrictEqual(yield* owner.patterns.openShared({ params: { token } }), shared);
      const sql = yield* SqlClient.SqlClient;
      const viewers = sql<{ readonly count: number }>`
        SELECT count(*)::int AS count FROM pattern_viewers WHERE pattern_id = ${uploaded.id}
      `;
      assert.strictEqual((yield* viewers)[0]?.count, 1);

      // Only My notes are the viewer's to write.
      const notes = { notes: Option.some("Use a 4 mm hook") };
      assert.deepStrictEqual(yield* viewer.patterns.saveMyNotes({ params, payload: notes }), notes);
      assert.deepStrictEqual(yield* owner.patterns.getMyNotes({ params }), {
        notes: Option.none(),
      });
      const stored = storedObjects.size;
      const refused = yield* Effect.all([
        viewer.patterns.update({ params, payload: { ...empty, name: "Stolen" } }).pipe(Effect.flip),
        viewer.patterns.remove({ params }).pipe(Effect.flip),
        viewer.patterns.addLink({ params, payload: link }).pipe(Effect.flip),
        viewer.patterns
          .addFile({ params, payload: fileForm(png, "mine.png", "image/png") })
          .pipe(Effect.flip),
        viewer.patterns
          .reorderResources({ params, payload: { ids: [chart.id] } })
          .pipe(Effect.flip),
        viewer.patterns
          .renameResource({ params: resource, payload: { title: Option.some("Stolen") } })
          .pipe(Effect.flip),
        viewer.patterns.removeResource({ params: resource }).pipe(Effect.flip),
        viewer.patterns.share({ params }).pipe(Effect.flip),
        viewer.patterns.unshare({ params }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        refused.map((error) => error._tag),
        Array.from({ length: 9 }, () => "PatternNotFound"),
      );
      assert.strictEqual(storedObjects.size, stored);
      assert.deepStrictEqual(yield* owner.patterns.getById({ params }), shared);
      assert.deepStrictEqual(yield* viewer.patterns.getById({ params }), opened);

      // Revoked, the link opens nothing and the files are out of reach.
      yield* owner.patterns.unshare({ params });
      const revoked = yield* Effect.all([
        viewer.patterns.getById({ params }).pipe(Effect.flip),
        viewer.patterns.getFile({ params }).pipe(Effect.flip),
        viewer.patterns.getResourceFile({ params: resource }).pipe(Effect.flip),
        viewer.patterns.getMyNotes({ params }).pipe(Effect.flip),
        viewer.patterns.openShared({ params: { token } }).pipe(Effect.flip),
      ]);
      assert.deepStrictEqual(
        revoked.map((error) => error._tag),
        [...Array.from({ length: 4 }, () => "PatternNotFound"), "ShareLinkNotFound"],
      );
      assert.strictEqual((yield* viewer.patterns.list(firstPage)).total, 1);
      assert.deepStrictEqual(yield* owner.patterns.getById({ params }), {
        ...shared,
        shareToken: Option.none(),
      });
      assert.deepStrictEqual(yield* owner.patterns.getFile({ params }), pdf);

      // Viewers go with a deleted pattern.
      const again = yield* owner.patterns.share({ params });
      yield* viewer.patterns.openShared({ params: { token: Option.getOrThrow(again.shareToken) } });
      assert.strictEqual((yield* viewers)[0]?.count, 1);
      yield* owner.patterns.remove({ params });
      assert.strictEqual((yield* viewers)[0]?.count, 0);
    }),
  );

  it.effect("limits the Resources of a pattern", () =>
    Effect.gen(function* () {
      const client = yield* signUp("collector@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Afghan" } });
      const params = { id };
      // One Resource short of the limit.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO pattern_resources (id, pattern_id, position, url)
        SELECT gen_random_uuid(), ${id}, position, 'https://example.com'
        FROM generate_series(1, ${MAX_RESOURCES_PER_PATTERN - 1}) AS position
      `;

      const link = { url: "https://example.com/last", title: Option.none() };
      const results = yield* Effect.forEach(
        [
          client.patterns.addLink({ params, payload: link }),
          client.patterns.addLink({ params, payload: link }),
          client.patterns.addFile({ params, payload: fileForm(png, "chart.png", "image/png") }),
        ],
        Effect.result,
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure);
      assert.deepStrictEqual(
        failures.map((failure) => failure._tag),
        ["ResourceLimitReached", "ResourceLimitReached"],
      );
      assert.strictEqual("limit" in failures[0] && failures[0].limit, MAX_RESOURCES_PER_PATTERN);
      const { resources } = yield* client.patterns.getById({ params });
      assert.lengthOf(resources, MAX_RESOURCES_PER_PATTERN);
      // A refused file is not left in storage.
      assert.lengthOf(
        storedFor(id),
        resources.filter((resource) => resource.kind === "file").length,
      );
    }),
  );

  it.effect("counts files against their own quota, apart from photos", () =>
    Effect.gen(function* () {
      const photo = new Uint8Array(
        yield* Effect.promise(() =>
          sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } })
            .png()
            .toBuffer(),
        ),
      );
      const photoForm = () => fileForm(photo, "photo.png", "image/png");
      const sql = yield* SqlClient.SqlClient;

      // The PDF of a PDF Pattern and the files of another's Resources fill
      // the quota: links, written patterns and photos still fit.
      const filer = yield* signUp("filer@example.com");
      const colorway = yield* createColorway(filer);
      const uploaded = yield* filer.patterns.upload({ payload: pdfForm() });
      const written = yield* filer.patterns.create({ payload: { name: "Blanket" } });
      yield* sql`
        INSERT INTO pattern_resources (id, pattern_id, position, file, content_type)
        SELECT gen_random_uuid(), ${written.id}, position, 'key', 'image/png'
        FROM generate_series(1, ${MAX_FILES_PER_USER - 2}) AS position
      `;
      const last = yield* filer.patterns.addFile({
        params: { id: uploaded.id },
        payload: fileForm(png, "chart.png", "image/png"),
      });
      const stored = storedObjects.size;

      const errors = yield* Effect.all([
        filer.patterns.upload({ payload: pdfForm() }).pipe(Effect.flip),
        filer.patterns
          .addFile({
            params: { id: uploaded.id },
            payload: fileForm(png, "chart.png", "image/png"),
          })
          .pipe(Effect.flip),
      ]);
      for (const error of errors) {
        assert.strictEqual(error._tag, "StorageQuotaExceeded");
        assert.strictEqual("limit" in error && error.limit, MAX_FILES_PER_USER);
      }
      assert.strictEqual(storedObjects.size, stored);
      assert.strictEqual((yield* filer.patterns.list(firstPage)).total, 2);

      yield* filer.patterns.addLink({
        params: { id: uploaded.id },
        payload: { url: "https://example.com", title: Option.none() },
      });
      const covered = yield* filer.colorways.setCoverPhoto({
        params: { id: colorway.id },
        payload: photoForm(),
      });
      assert.isTrue(Option.isSome(covered.coverPhoto));

      // Removing a file makes room for one.
      yield* filer.patterns.removeResource({
        params: { id: uploaded.id, resourceId: last.id },
      });
      yield* filer.patterns.upload({ payload: pdfForm() });

      // A full photo quota leaves the files theirs.
      const photographer = yield* signUp("photographer@example.com");
      const { id } = yield* createColorway(photographer);
      yield* sql`
        INSERT INTO colorways (id, yarn_id, name, color_family, cover_photo, photos,
          created_at, updated_at)
        SELECT gen_random_uuid(), yarn_id, name, color_family, 'cover', '["a", "b", "c"]',
          now(), now()
        FROM colorways, generate_series(1, ${MAX_PHOTOS_PER_USER / 4})
        WHERE id = ${id}
      `;
      const full = yield* photographer.colorways
        .setCoverPhoto({ params: { id }, payload: photoForm() })
        .pipe(Effect.flip);
      assert.deepStrictEqual(
        [full._tag, "limit" in full && full.limit],
        ["StorageQuotaExceeded", MAX_PHOTOS_PER_USER],
      );
      const pattern = yield* photographer.patterns.upload({ payload: pdfForm() });
      const resource = yield* photographer.patterns.addFile({
        params: { id: pattern.id },
        payload: fileForm(png, "chart.png", "image/png"),
      });
      assert.strictEqual(resource.kind, "file");
    }),
  );

  it.effect("counts a PDF Pattern against the per-user pattern limit", () =>
    Effect.gen(function* () {
      const client = yield* signUp("pdf-prolific@example.com");
      const { id } = yield* client.patterns.create({ payload: { name: "Coaster" } });
      // One pattern short of the limit.
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO patterns (id, user_id, name, aliases, created_at, updated_at)
        SELECT gen_random_uuid(), user_id, name, aliases, now(), now()
        FROM patterns, generate_series(1, ${MAX_PATTERNS_PER_USER - 2})
        WHERE id = ${id}
      `;
      const stored = storedObjects.size;

      const results = yield* Effect.all(
        Array.from({ length: 3 }, () =>
          client.patterns.upload({ payload: pdfForm() }).pipe(Effect.result),
        ),
        { concurrency: "unbounded" },
      );
      const failures = results.filter(Result.isFailure).map((result) => result.failure);
      assert.deepStrictEqual(
        failures.map((failure) => failure._tag),
        ["PatternLimitReached", "PatternLimitReached"],
      );
      assert.strictEqual((yield* client.patterns.list(firstPage)).total, MAX_PATTERNS_PER_USER);
      // The refused uploads are not left in storage.
      assert.strictEqual(storedObjects.size, stored + 1);
    }),
  );

  it.effect("limits how often a user uploads", () =>
    Effect.gen(function* () {
      const client = yield* signUp("flooder@example.com");
      const attempt = client.patterns
        .upload({ payload: fileForm(text, "pattern.pdf", "application/pdf") })
        .pipe(Effect.flip);

      const allowed = yield* Effect.all(Array.from({ length: 20 }, () => attempt));
      assert.isTrue(allowed.every((error) => error._tag === "InvalidFile"));
      assert.strictEqual((yield* attempt)._tag, "TooManyRequests");
    }),
  );

  it.effect("keeps Steps off PDF Patterns and files consistent in the database", () =>
    Effect.gen(function* () {
      const client = yield* signUp("constrained@example.com");
      const uploaded = yield* client.patterns.upload({ payload: pdfForm() });
      const written = yield* client.patterns.create({ payload: { name: "Beanie" } });
      yield* client.patterns.update({
        params: { id: written.id },
        payload: { ...empty, name: "Beanie", lines: [section("Body"), step("ch 20")] },
      });
      const sql = yield* SqlClient.SqlClient;
      const resource = (columns: string, values: string) =>
        sql.unsafe(
          `INSERT INTO pattern_resources (id, pattern_id, position, ${columns})
          VALUES (gen_random_uuid(), '${written.id}', 0, ${values})`,
        );

      const refused = yield* Effect.forEach(
        [
          // A Step or a Section of a PDF Pattern, whatever kind the row claims.
          sql`
            INSERT INTO pattern_steps (id, pattern_id, position, text, repeat)
            VALUES (gen_random_uuid(), ${uploaded.id}, 0, 'ch 20', 1)
          `,
          sql`
            INSERT INTO pattern_steps (id, pattern_id, pattern_kind, position, text, repeat)
            VALUES (gen_random_uuid(), ${uploaded.id}, 'pdf', 0, 'ch 20', 1)
          `,
          sql`
            INSERT INTO pattern_sections (id, pattern_id, position, title)
            VALUES (gen_random_uuid(), ${uploaded.id}, 0, 'Body')
          `,
          // A pattern with Steps turned into a PDF Pattern.
          sql`UPDATE patterns SET kind = 'pdf', pdf_file = 'key' WHERE id = ${written.id}`,
          // A PDF Pattern without its PDF, a Written Pattern with one, another kind.
          sql`UPDATE patterns SET pdf_file = NULL WHERE id = ${uploaded.id}`,
          sql`UPDATE patterns SET pdf_file = 'key' WHERE id = ${written.id}`,
          sql`UPDATE patterns SET kind = 'video' WHERE id = ${written.id}`,
          // A Resource that is neither or both a link and a file, or a file of no type.
          resource("title", "'Nothing'"),
          resource("url, file, content_type", "'https://example.com', 'key', 'image/png'"),
          resource("file", "'key'"),
          resource("url, content_type", "'https://example.com', 'image/png'"),
        ],
        (statement) => statement.pipe(Effect.result),
      );
      assert.deepStrictEqual(
        refused.map(Result.isFailure),
        refused.map(() => true),
      );

      // What the constraints allow.
      yield* sql`
        INSERT INTO pattern_steps (id, pattern_id, position, text, repeat)
        VALUES (gen_random_uuid(), ${written.id}, 2, 'sc across', 1)
      `;
      yield* resource("url", "'https://example.com'");
      yield* resource("file, content_type", "'key', 'image/png'");
      // Rows go with their pattern.
      yield* sql`DELETE FROM patterns WHERE id = ${written.id}`;
      const [left] = yield* sql<{ readonly count: number }>`
        SELECT (
          (SELECT count(*) FROM pattern_steps WHERE pattern_id = ${written.id})
          + (SELECT count(*) FROM pattern_sections WHERE pattern_id = ${written.id})
          + (SELECT count(*) FROM pattern_resources WHERE pattern_id = ${written.id})
        )::int AS count
      `;
      assert.strictEqual(left?.count, 0);
    }),
  );
});

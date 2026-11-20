import type { HttpClientRequest } from "effect/http";

import { assert, layer } from "@effect/vitest";
import { ConfigProvider, Effect, Fiber, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { createHash } from "node:crypto";

import { Storage } from "#/core/storage/storage-service.ts";

let lastRequest: { url: URL; request: HttpClientRequest.HttpClientRequest } | undefined;
const requests: Array<string> = [];
const deleteBodies: Array<string> = [];

const bodyText = (request: HttpClientRequest.HttpClientRequest) =>
  request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";

// Listing returns two pages of objects, by prefix then continuation token.
const listPages: Record<string, string> = {
  "users/1/": `<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>users/1/a</Key></Contents><Contents><Key>users/1/b&amp;c</Key></Contents><NextContinuationToken>next/page=</NextContinuationToken></ListBucketResult>`,
  "next/page=": `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>users/1/d</Key></Contents></ListBucketResult>`,
  "users/2/": `<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>users/2/locked</Key></Contents><Contents><Key>users/2/e</Key></Contents><NextContinuationToken>next/page=</NextContinuationToken></ListBucketResult>`,
};

// The bucket rejects any key starting with "forbidden", never answers for
// keys starting with "hang" and holds three bytes at keys starting with "file". DeleteObjects reports keys containing "locked" as
// failed.
const StubClientLayer = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request, url) =>
    Effect.suspend(() => {
      lastRequest = { url, request };
      requests.push(`${request.method} ${url.href}`);
      if (url.pathname.startsWith("/bucket/hang")) return Effect.never;
      if (url.searchParams.has("delete")) {
        const body = bodyText(request);
        deleteBodies.push(body);
        const errors = [...body.matchAll(/<Key>([^<]*locked[^<]*)<\/Key>/g)]
          .map(([, key]) => `<Error><Key>${key}</Key><Code>AccessDenied</Code></Error>`)
          .join("");
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            new Response(`<DeleteResult>${errors}</DeleteResult>`),
          ),
        );
      }
      if (url.searchParams.has("list-type")) {
        const page =
          listPages[
            url.searchParams.get("continuation-token") ?? url.searchParams.get("prefix") ?? ""
          ];
        return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(page)));
      }
      const status = url.pathname.startsWith("/bucket/forbidden") ? 403 : 200;
      const body = url.pathname.startsWith("/bucket/file") ? new Uint8Array([1, 2, 3]) : null;
      return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, { status })));
    }),
  ),
);

const TestLayer = Storage.layerNoDeps.pipe(
  Layer.provide(StubClientLayer),
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        STORAGE_ENDPOINT: "https://account.r2.test",
        STORAGE_BUCKET: "bucket",
        STORAGE_PUBLIC_URL: "https://images.test",
        STORAGE_ACCESS_KEY_ID: "access-key",
        STORAGE_SECRET_ACCESS_KEY: "secret-key",
      }),
    ),
  ),
);

layer(TestLayer)("Storage", (it) => {
  it.effect("puts the object into the bucket with a SigV4 signature", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      yield* storage.put("yarns/1.webp", new Uint8Array([1, 2, 3]), "image/webp");

      assert.strictEqual(lastRequest?.request.method, "PUT");
      assert.strictEqual(lastRequest?.url.href, "https://account.r2.test/bucket/yarns/1.webp");
      assert.strictEqual(lastRequest?.request.headers["content-type"], "image/webp");
      assert.strictEqual(
        lastRequest?.request.headers["cache-control"],
        "public, max-age=31536000, immutable",
      );
      assert.match(
        lastRequest?.request.headers["authorization"] ?? "",
        /^AWS4-HMAC-SHA256 Credential=access-key\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=cache-control;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
      );
    }),
  );

  it.effect("gets the bytes of an object with a signed request", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      const bytes = yield* storage.get("files/1");

      assert.deepStrictEqual([...bytes], [1, 2, 3]);
      assert.strictEqual(lastRequest?.request.method, "GET");
      assert.strictEqual(lastRequest?.url.href, "https://account.r2.test/bucket/files/1");
      assert.match(lastRequest?.request.headers["authorization"] ?? "", /^AWS4-HMAC-SHA256 /);

      const error = yield* storage.get("forbidden").pipe(Effect.flip);
      assert.strictEqual(error._tag, "StorageError");
    }),
  );

  it.effect("deletes the object from the bucket", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      yield* storage.delete("yarns/1.webp");

      assert.strictEqual(lastRequest?.request.method, "DELETE");
      assert.strictEqual(lastRequest?.url.href, "https://account.r2.test/bucket/yarns/1.webp");
    }),
  );

  it.effect("deletes every object under a prefix, one request per page", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      requests.length = 0;
      deleteBodies.length = 0;
      yield* storage.deletePrefix("users/1/");

      assert.deepStrictEqual(requests, [
        "GET https://account.r2.test/bucket/?list-type=2&prefix=users%2F1%2F",
        "POST https://account.r2.test/bucket/?delete",
        "GET https://account.r2.test/bucket/?list-type=2&prefix=users%2F1%2F&continuation-token=next%2Fpage%3D",
        "POST https://account.r2.test/bucket/?delete",
      ]);
      assert.deepStrictEqual(deleteBodies, [
        "<Delete><Quiet>true</Quiet><Object><Key>users/1/a</Key></Object><Object><Key>users/1/b&amp;c</Key></Object></Delete>",
        "<Delete><Quiet>true</Quiet><Object><Key>users/1/d</Key></Object></Delete>",
      ]);
      assert.strictEqual(
        lastRequest?.request.headers["content-md5"],
        createHash("md5")
          .update(deleteBodies[1] ?? "")
          .digest("base64"),
      );
      assert.include(lastRequest?.request.headers["authorization"], "content-md5");
    }),
  );

  it.effect("keeps deleting later pages when some keys fail, then fails", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      requests.length = 0;
      deleteBodies.length = 0;
      const error = yield* storage.deletePrefix("users/2/").pipe(Effect.flip);

      assert.strictEqual(error._tag, "StorageError");
      assert.include(error.message, "Failed to delete 1 objects");
      // The second page was still deleted.
      assert.strictEqual(deleteBodies.length, 2);
      assert.include(deleteBodies[1], "<Key>users/1/d</Key>");
    }),
  );

  it.effect("checks the bucket with a one-key listing", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      requests.length = 0;
      yield* storage.check;

      assert.deepStrictEqual(requests, [
        "GET https://account.r2.test/bucket/?list-type=2&max-keys=1",
      ]);
    }),
  );

  it.effect("refuses prefixes that could match more than one folder", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      requests.length = 0;
      for (const prefix of ["", "/", "users/1"]) {
        const error = yield* storage.deletePrefix(prefix).pipe(Effect.flip);
        assert.strictEqual(error._tag, "StorageError");
      }
      assert.deepStrictEqual(requests, []);
    }),
  );

  it.effect("fails with StorageError when the bucket rejects the request", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      const error = yield* storage
        .put("forbidden.webp", new Uint8Array(), "image/webp")
        .pipe(Effect.flip);
      assert.strictEqual(error._tag, "StorageError");
      assert.notInclude(JSON.stringify(error), "secret-key");
    }),
  );

  it.effect("fails with StorageError when the bucket never answers", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      const fiber = yield* storage
        .put("hang.webp", new Uint8Array(), "image/webp")
        .pipe(Effect.flip, Effect.forkChild);
      // Four attempts of 20 seconds each, and the waits between them.
      yield* TestClock.adjust("2 minutes");
      const error = yield* Fiber.join(fiber);
      assert.strictEqual(error._tag, "StorageError");
      assert.include(error.message, "timed out");
    }),
  );

  it.effect("builds public URLs from the public bucket domain", () =>
    Effect.gen(function* () {
      const storage = yield* Storage;
      assert.strictEqual(storage.url("yarns/1.webp"), "https://images.test/yarns/1.webp");
    }),
  );
});

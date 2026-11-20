import { Result, Schema } from "effect";
import { assert, describe, it } from "vitest";

import { HttpUrl, Pattern } from "./pattern-model.ts";

const decode = Schema.decodeUnknownResult(Pattern.jsonUpdate);

const yarn = (id: number, label: string) => ({
  id: `019a1200-0000-7000-8000-00000000000${id}`,
  label,
  weight: "medium",
  color: null,
});
const step = (id: number, repeat = 1) => ({
  kind: "step",
  id: `019a1200-0000-7000-8000-00000000001${id}`,
  text: "",
  repeat,
});
const pattern = { name: "Granny square", authorNotes: null, yarns: [], aliases: [], lines: [] };

describe("Pattern", () => {
  it("accepts Steps and Aliases with errors", () => {
    const result = decode({
      ...pattern,
      yarns: [yarn(1, " MC "), yarn(2, "A")],
      aliases: [
        { name: "", definition: "not a stitch" },
        { name: "puff", works: 1, makes: 1 },
      ],
      lines: [{ ...step(1), kind: "section", title: "Body" }, step(2), step(3, 10_000)],
    });
    assert.strictEqual(Result.getOrThrow(result).yarns[0].label, "MC");
  });

  it("keeps yarn labels free of commas and unique regardless of case and spacing", () => {
    assert.isTrue(Result.isFailure(decode({ ...pattern, yarns: [yarn(1, "A, B")] })));
    assert.isTrue(
      Result.isFailure(
        decode({ ...pattern, yarns: [yarn(1, "Main  color"), yarn(2, "main COLOR")] }),
      ),
    );
  });

  it("rejects ids sent twice and repeats out of range", () => {
    assert.isTrue(Result.isFailure(decode({ ...pattern, yarns: [yarn(1, "A"), yarn(1, "B")] })));
    assert.isTrue(Result.isFailure(decode({ ...pattern, lines: [step(1), step(1)] })));
    assert.isTrue(Result.isFailure(decode({ ...pattern, lines: [step(1, 0)] })));
    assert.isTrue(Result.isFailure(decode({ ...pattern, lines: [step(1, 10_001)] })));
  });
});

describe("HttpUrl", () => {
  const isHttpUrl = Schema.is(HttpUrl);

  it("accepts http and https URLs", () => {
    assert.isTrue(isHttpUrl("http://example.com"));
    assert.isTrue(isHttpUrl("https://www.youtube.com/watch?v=abc#t=10"));
  });

  it("rejects every other protocol, relative and overlong URLs", () => {
    for (const url of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "ftp://example.com/pattern.pdf",
      "example.com",
      "/patterns",
      "//example.com",
      "",
      `https://example.com/${"a".repeat(2000)}`,
    ]) {
      assert.isFalse(isHttpUrl(url), url);
    }
  });
});

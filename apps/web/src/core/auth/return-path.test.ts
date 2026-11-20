import { loginUrl, returnPath } from "./return-path.ts";

test("signing in only ever lands on a path of this app", () => {
  expect(returnPath("/shared/abc?x=1#y")).toBe("/shared/abc?x=1#y");
  for (const elsewhere of [
    undefined,
    "",
    "https://evil.example/shared/abc",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
  ]) {
    expect(returnPath(elsewhere)).toBe("/");
  }
});

test("the login link sent by email keeps where to go", () => {
  expect(loginUrl(undefined)).toBe(`${window.location.origin}/login`);
  expect(loginUrl("/shared/abc")).toBe(`${window.location.origin}/login?redirect=%2Fshared%2Fabc`);
});

import { FIL, filPath } from "#/components/progress.tsx";

const peak = (d: string) => Number(d.split(" ")[2]);
const halfWaves = (d: string) => (d.match(/[QT]/g) ?? []).length;

test("no fil under one wavelength", () => {
  expect(filPath(FIL.sm.lambda + FIL.sm.stroke - 1)).toBe("");
});

test("half-waves = round(width / (λ / 2)), at least two, ending on the right edge", () => {
  expect(halfWaves(filPath(FIL.sm.lambda + FIL.sm.stroke))).toBe(2);
  const d = filPath(404); // 400px drawable → 400 / 56 ≈ 7.14 → 7
  expect(halfWaves(d)).toBe(7);
  expect(d.endsWith(`T402 ${FIL.sm.height / 2}`)).toBe(true);
});

test("amplitude never changes with width", () => {
  expect(peak(filPath(300, "lg"))).toBe(peak(filPath(1200, "lg")));
});

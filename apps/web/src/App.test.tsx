import { render } from "vitest-browser-react";

import App from "./App.tsx";

describe("App", () => {
  it("renders the title", async () => {
    const screen = await render(<App />);

    await expect.element(screen.getByRole("heading", { name: "Woolywonders" })).toBeVisible();
  });

  it("increments the counter on click", async () => {
    const screen = await render(<App />);
    const button = screen.getByRole("button");

    await expect.element(button).toHaveTextContent("0");
    await button.click();
    await button.click();
    await expect.element(button).toHaveTextContent("2");
  });
});

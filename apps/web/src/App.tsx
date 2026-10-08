import { add } from "@woolywonders/core";
import { Effect } from "effect";
import { useState } from "react";

function App() {
  const [count, setCount] = useState(0);

  const increment = () => setCount(Effect.runSync(add(count, 1)));

  return (
    <>
      <h1>Woolywonders</h1>

      <button onClick={increment}>{count}</button>
    </>
  );
}

export default App;

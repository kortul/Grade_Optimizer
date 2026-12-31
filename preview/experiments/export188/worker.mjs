import "./exceljs.min.js";
import { write } from "./book.mjs";
onmessage = async (e) => {
  try {
    const start = performance.now(),
      bytes = await write(e.data);
    postMessage({ bytes, ms: performance.now() - start });
  } catch (err) {
    postMessage({ error: String(err) });
  }
};

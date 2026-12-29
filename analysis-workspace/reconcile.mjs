import fs from "node:fs";
import assert from "node:assert/strict";
import Excel from "../experiments/export188/exceljs.min.js";
Uint8Array.prototype.toHex ??= function () {
  return Buffer.from(this).toString("hex");
};
Promise.try ??= (fn, ...args) => new Promise((resolve) => resolve(fn(...args)));
globalThis.DOMMatrix ??= class {};
const pdf = await import("../experiments/reports192/pdf.min.mjs");
pdf.GlobalWorkerOptions.workerSrc = new URL(
  "../experiments/reports192/pdf.worker.min.mjs",
  import.meta.url,
).href;
const dir = process.env.REPORT_DIR || "..";
async function extract(file) {
  const doc = await pdf.getDocument({
    data: new Uint8Array(fs.readFileSync(dir + "/Светлое_" + file + ".pdf")),
    useSystemFonts: true,
  }).promise;
  let text = "";
  for (let i = 1; i <= doc.numPages; i++)
    text +=
      " " +
      (await (await doc.getPage(i)).getTextContent()).items
        .map((x) => x.str)
        .join(" ");
  await doc.destroy();
  return text.replace(/\s+/g, " ");
}
const book = new Excel.Workbook();
await book.xlsx.load(fs.readFileSync(dir + "/Светлое_F2_xlsx.xlsx"));
const sheet = book.getWorksheet("Трассы"),
  text = await extract("F2_pass");
console.log(text.slice(0, 480));
for (const col of ["G", "H"]) {
  const quantity = sheet
    .getCell(col + "3")
    .value.toFixed(2)
    .replace(".", ",");
  assert.ok(text.includes(quantity), quantity);
  assert.ok(sheet.getCell(col + "2").value.includes("м"));
}
assert.ok(text.includes(sheet.getCell("S3").value.slice(0, 12)));
const h4 = await extract("H4_tech");
assert.match(h4, /Нет подтверждённой пары|Без подтверждённой пары/);
console.log("F2 and H4 verified");

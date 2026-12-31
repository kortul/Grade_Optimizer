import { colors, names } from "../passport170/model.js";
const palette = Object.fromEntries(
  Object.entries(names).map(([k, v]) => [v, colors[k].slice(1)]),
);
const fill = (color) => ({
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF" + color },
});
export async function write(tables) {
  const ExcelJS = globalThis.ExcelJS;
  const book = new ExcelJS.Workbook();
  for (const { name, cols, values } of tables) {
    const ws = book.addWorksheet(name, {
      views: [
        {
          state: "frozen",
          ySplit: 2,
          xSplit: cols.length > 6 ? 2 : 0,
          showGridLines: false,
        },
      ],
      pageSetup: {
        paperSize: 9,
        orientation: cols.length > 4 ? "landscape" : "portrait",
        fitToPage: true,
        fitToWidth: cols.length > 13 ? 2 : 1,
        fitToHeight: 0,
        printTitlesRow: "1:2",
      },
      headerFooter: { oddFooter: "&LСветлое  /  " + name + "&R&P  /  &N" },
    });
    const last = ws.getColumn(cols.length).letter;
    ws.pageSetup.printArea = "A1:" + last + (values.length + 2);
    const widths = cols.map((h, i) =>
      cols.length === 2
        ? [34, 72][i]
        : Math.min(
            54,
            Math.max(
              14,
              h.length + 3,
              ...values.map((r) =>
                typeof r[i] === "string" ? r[i].length + 3 : 0,
              ),
            ),
          ),
    );
    widths.forEach((v, i) => (ws.getColumn(i + 1).width = v));
    function row(items, level) {
      const r = ws.addRow(
        items.map((x) =>
          typeof x === "number" && !Number.isFinite(x) ? null : (x ?? null),
        ),
      );
      r.height = level
        ? 38
        : Math.max(
            22,
            ...items.map((v, i) =>
              typeof v === "string"
                ? 16 * Math.ceil((v.length * 1.22) / (widths[i] - 2)) + 6
                : 0,
            ),
          );
      r.eachCell({ includeEmpty: true }, (c, i) => {
        const color = palette[c.value];
        c.fill = fill(
          color ||
            (level === 2
              ? "142F48"
              : level
                ? "106D70"
                : r.number % 2
                  ? "EDF4F7"
                  : "FFFFFF"),
        );
        c.font = {
          name: "Calibri",
          size: level === 2 ? 15 : 11,
          bold: !!level || i === 1 || !!color,
          color: { argb: level || color ? "FFFFFFFF" : "FF19374C" },
        };
        c.alignment = {
          vertical: "middle",
          horizontal: typeof c.value === "number" ? "right" : "left",
          wrapText: level !== 2,
          indent: 1,
        };
        if (typeof c.value === "number")
          c.numFmt = Number.isInteger(c.value)
            ? "#,##0"
            : "#,##0.00;[Red](#,##0.00);0.00";
      });
    }
    row(
      [(name.startsWith("ДЕМО") ? "ДЕМО" : "СВЕТЛОЕ") + "    /    " + name],
      2,
    );
    ws.mergeCells("A1:" + last + "1");
    row(cols, 1);
    values.forEach((v) => row(v, 0));
    ws.autoFilter = "A2:" + last + (values.length + 2);
    const idx = cols.findIndex((h) =>
      ["План, м", "Длина, м", "Ширина, м", "Окно, м", "B − A"].includes(h),
    );
    if (idx >= 0) {
      const l = ws.getColumn(idx + 1).letter;
      ws.addConditionalFormatting({
        ref: l + "3:" + l + (values.length + 2),
        rules: [
          {
            type: "colorScale",
            cfvo: [{ type: "min" }, { type: "max" }],
            color: [{ argb: "FFF4FAFB" }, { argb: "FF85CFC2" }],
          },
        ],
      });
    }
  }
  return book.xlsx.writeBuffer();
}

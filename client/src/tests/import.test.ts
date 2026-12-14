import { expect, it } from "vitest";
import { csvHeaders } from "../features/finance/ImportDialog";

it("reads BOM, quoted commas, escaped quotes and a multiline CSV header", () => {
  expect(
    csvHeaders(
      '\ufefftype,"money, exact","a""b","multi\nline"\r\nexpense,1,x,y',
    ),
  ).toEqual(["type", "money, exact", 'a"b', "multi\nline"]);
});

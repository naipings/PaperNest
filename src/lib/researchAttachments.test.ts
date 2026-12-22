// @vitest-environment node
import { expect, it, vi } from "vitest";
import { utils, write } from "xlsx";
import { readAttachment } from "./researchAttachments";

vi.mock("./pdfSession", () => ({ withPdfDocument: vi.fn() }));

it("提取工作簿的中文表名、数值和带逗号的单元格", async () => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["方法", "得分"], ["A,B", 91]]), "实验");
  utils.book_append_sheet(book, utils.aoa_to_sheet([["样本数", 42]]), "附录");
  const bytes = write(book, { type: "array", bookType: "xlsx" });
  const result = await readAttachment(new File([bytes], "结果.xlsx"));
  expect(result.text).toBe('# 实验\n方法,得分\n"A,B",91\n\n# 附录\n样本数,42');
});

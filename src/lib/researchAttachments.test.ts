import { File } from "node:buffer";
import JSZip from "jszip";
import { expect, it, vi } from "vitest";
import { utils, write } from "xlsx";
import { readAttachment } from "./researchAttachments";

vi.mock("./pdfSession", () => ({ withPdfDocument: vi.fn() }));

it("提取工作簿的中文表名、数值和带逗号的单元格", async () => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["方法", "得分"], ["A,B", 91]]), "实验");
  utils.book_append_sheet(book, utils.aoa_to_sheet([]), "空白页");
  utils.book_append_sheet(book, utils.aoa_to_sheet([["样本数", 42]]), "附录");
  const bytes = write(book, { type: "array", bookType: "xlsx" });
  const result = await readAttachment(new File([bytes], "结果.xlsx"));
  expect(result.text).toBe('# 实验\n方法,得分\n"A,B",91\n\n# 附录\n样本数,42');
});

it("只有多列空白单元格的工作簿没有可提取的正文", async () => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["", ""], [" ", ""]]), "Sheet1");
  const bytes = write(book, { type: "array", bookType: "xlsx" });
  await expect(readAttachment(new File([bytes], "空白.xlsx"))).rejects.toThrow("没有可提取的文本");
});

it("仅包含逗号的单元格、零和布尔值都是有效正文", async () => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([[","]]), "符号");
  utils.book_append_sheet(book, utils.aoa_to_sheet([[0, false]]), "数据");
  const bytes = write(book, { type: "array", bookType: "xlsx" });
  const result = await readAttachment(new File([bytes], "有效.xlsx"));
  expect(result.text).toBe('# 符号\n","\n\n# 数据\n0,FALSE');
});

it("提取幻灯片文本时保留数学符号、解码转义字符并跳过空白页", async () => {
  const zip = new JSZip();
  zip.file("ppt/slides/slide1.xml", '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>');
  zip.file("ppt/slides/slide2.xml", `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
    xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
    <a:t>R&amp;D</a:t><a:t xml:space="preserve">x &lt; 5</a:t></p:sld>`);
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  const result = await readAttachment(new File([bytes], "实验.pptx"));
  expect(result.text).toBe("# slide2.xml\nR&D x < 5");
});

it("损坏的幻灯片会报告具体页，避免只提取部分正文", async () => {
  const zip = new JSZip();
  zip.file("ppt/slides/slide1.xml", "<slide><t>第一张</t></slide>");
  zip.file("ppt/slides/slide2.xml", "<slide><t>未结束");
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  await expect(readAttachment(new File([bytes], "报告.pptx"))).rejects.toThrow("无法解析幻灯片 ppt/slides/slide2.xml");
});

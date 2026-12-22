import type { DeepReadFigure } from "../types";
import { figureCropPixels } from "./figureCrop";
import { withPdfDocument } from "./pdfSession";

/** 按图表在 PDF 页上的区域重绘。倍率跟屏幕像素走，不用提取时的小图拉伸。 */
export async function renderFigureCrop(bytes: Uint8Array, figure: DeepReadFigure): Promise<Blob> {
  const crop = figureCropPixels(figure.regionBoundary, Math.min(window.innerWidth * 0.94, 1600), window.devicePixelRatio || 1);
  return withPdfDocument(bytes, async pdf => {
    const page = await pdf.getPage(figure.page);
    const viewport = page.getViewport({ scale: crop.scale, offsetX: crop.offsetX, offsetY: crop.offsetY });
    const canvas = document.createElement("canvas");
    canvas.width = crop.width;
    canvas.height = crop.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建画布");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport, canvas }).promise;
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("无法生成高清图");
    return blob;
  });
}

import type { FigureBoundary } from "../types";

/** 裁图目标宽度用 rem 无关的像素，避免小字号标题把栏宽算窄。放大时按屏幕像素密度取倍率，上限 12。 */
export function figureCropPixels(boundary: FigureBoundary, cssMaxWidth: number, dpr: number) {
  const widthPt = Math.max(1, boundary.x2 - boundary.x1);
  const heightPt = Math.max(1, boundary.y2 - boundary.y1);
  const scale = Math.min(12, Math.max(2, (cssMaxWidth * Math.max(1, dpr)) / widthPt));
  return {
    scale,
    width: Math.ceil(widthPt * scale),
    height: Math.ceil(heightPt * scale),
    offsetX: -boundary.x1 * scale,
    offsetY: -boundary.y1 * scale,
  };
}

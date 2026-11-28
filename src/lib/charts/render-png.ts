import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { FONT_FAMILY } from "./chart-card-svg";

// The site's sans font (Geist), bundled with the /api/chart function via
// outputFileTracingIncludes in next.config.ts.
const fontFiles = ["Regular", "SemiBold", "Bold", "Black"].map((weight) =>
  path.join(process.cwd(), "assets", "fonts", `Geist-${weight}.ttf`)
);

export function svgToPng(svg: string): Buffer {
  const resvg = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY, sansSerifFamily: FONT_FAMILY },
    textRendering: 1,
    shapeRendering: 2,
  });
  return resvg.render().asPng();
}

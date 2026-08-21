import { describe, expect, it } from "vitest";
import { DOCUMENT_ACCEPT, DOCUMENT_MAX_BYTES, documentMimeType, documentParsingMode, isSupportedDocument } from "./document-formats";

describe("document formats", () => {
  it("routes complex documents through MinerU", () => {
    for (const name of ["方案.PDF", "brief.docx", "deck.pptx", "budget.xlsx", "scan.jpeg", "page.html"]) {
      expect(documentParsingMode(name)).toBe("mineru");
    }
  });

  it("keeps text formats inside the unified job pipeline", () => {
    for (const name of ["notes.txt", "readme.md", "data.csv", "config.json", "outline.yaml"]) {
      expect(documentParsingMode(name)).toBe("local_text");
    }
  });

  it("rejects formats that are not declared as AI-readable", () => {
    expect(isSupportedDocument("archive.zip")).toBe(false);
    expect(isSupportedDocument("program.exe")).toBe(false);
  });

  it("publishes the shared frontend contract", () => {
    expect(DOCUMENT_ACCEPT).toContain(".pdf");
    expect(DOCUMENT_ACCEPT).toContain(".pptx");
    expect(DOCUMENT_ACCEPT).toContain(".png");
    expect(DOCUMENT_MAX_BYTES).toBe(200 * 1024 * 1024);
    expect(documentMimeType("slides.pptx")).toContain("presentationml");
  });
});

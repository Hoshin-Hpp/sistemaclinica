import { describe, expect, it } from "vitest";
import { extensionFor, photoKey, sniffImage } from "../photo-validation";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe("sniffImage", () => {
  it("reconhece JPEG, PNG e WebP pelo conteúdo", () => {
    expect(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a))).toBe("image/png");
    expect(sniffImage(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")))).toBe("image/webp");
  });
  it("recusa outros arquivos, mesmo com nome de foto", () => {
    expect(sniffImage(bytes(...ascii("%PDF-1.7")))).toBeNull();
    expect(sniffImage(bytes(...ascii("<svg")))).toBeNull();
    expect(sniffImage(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WAVE")))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe("photoKey", () => {
  it("separa por clínica, cliente e atendimento", () => {
    expect(photoKey("c1", "cl2", "a3", "id4", "image/png")).toBe("clinicas/c1/clientes/cl2/atendimentos/a3/id4.png");
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("text/html")).toBe("bin");
  });
});

import { describe, expect, it } from "vitest";
import { cleanRows, decodeText, parseCsv } from "../migration/csv";
import { findCpfs, matchClient } from "../migration/documents";
import { guessMapping, parseClientRow, parseDate, parseDuration, parsePhone, parseProfessionalRow, parseServiceRow, pick } from "../migration/fields";

describe("csv", () => {
  it("detecta ponto e vírgula, aspas e quebra de linha dentro das aspas", () => {
    const rows = parseCsv('Nome;Obs\r\n"Silva; Ana";"linha 1\nlinha 2"\r\nBia;"diz ""oi"""\r\n');
    expect(rows).toEqual([["Nome", "Obs"], ["Silva; Ana", "linha 1\nlinha 2"], ["Bia", 'diz "oi"']]);
  });
  it("usa vírgula quando é o separador do cabeçalho", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("lê acentos em Windows-1252 quando não é UTF-8", () => {
    expect(decodeText(new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]))).toBe("João");
    expect(decodeText(new TextEncoder().encode("﻿João"))).toBe("João");
  });
  it("guarda as linhas vazias do meio, tira as do fim e iguala a largura", () => {
    expect(cleanRows([[" ", ""], ["a", "b"], [""], ["c"], [""]])).toEqual({ rows: [["a", "b"], ["", ""], ["c", ""]], headerLine: 2 });
  });
  it("pula o título acima do cabeçalho", () => {
    expect(cleanRows([["Lista de preços 2026"], [], ["Nome", "Preço"], ["Peeling", "180"]])).toEqual({ rows: [["Nome", "Preço"], ["Peeling", "180"]], headerLine: 3 });
  });
});

describe("ligação de colunas", () => {
  it("reconhece nomes comuns, sem acento e sem repetir coluna", () => {
    const m = guessMapping("CLIENTS", ["Paciente", "Data de Nascimento:", "Celular", "E-mail", "CPF", "Observações", "Endereço", "Nº"]);
    expect(m).toMatchObject({ name: 0, birthDate: 1, phone: 2, email: 3, cpf: 4, notes: 5, street: 6, number: 7 });
  });
  it("aceita o rótulo do modelo e o começo do nome", () => {
    expect(guessMapping("SERVICES", ["Nome do serviço", "Duração (min)", "Preço (R$)", "Preparo da sala"])).toMatchObject({ name: 0, durationMin: 1, price: 2, prepMin: 3 });
    expect(guessMapping("SERVICES", ["Valor cobrado"])).toEqual({ price: 0 });
  });
});

describe("conversões", () => {
  it("datas brasileiras, ISO e série do Excel", () => {
    expect(parseDate("15/03/1988")?.toISOString().slice(0, 10)).toBe("1988-03-15");
    expect(parseDate("5-3-88")?.toISOString().slice(0, 10)).toBe("1988-03-05");
    expect(parseDate("1988-03-15")?.toISOString().slice(0, 10)).toBe("1988-03-15");
    expect(parseDate("32143")?.toISOString().slice(0, 10)).toBe("1988-01-01");
    expect(parseDate("31/02/1990")).toBeNull();
    expect(parseDate("01/01/2999")).toBeNull();
  });
  it("telefone com DDD, com ou sem +55", () => {
    expect(parsePhone("+55 (11) 98765-4321")).toBe("11987654321");
    expect(parsePhone("(11) 3333-4444")).toBe("1133334444");
    expect(parsePhone("98765-4321")).toBeNull();
  });
  it("duração em vários formatos", () => {
    expect(parseDuration("90")).toBe(90);
    expect(parseDuration("45 min")).toBe(45);
    expect(parseDuration("1h30")).toBe(90);
    expect(parseDuration("1:15")).toBe(75);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("1,5h")).toBe(90);
    expect(parseDuration("rápido")).toBeNull();
  });
});

describe("linhas", () => {
  it("cliente válido é normalizado", () => {
    const r = parseClientRow(pick(["Ana  Souza", "529.982.247-25", "15/03/1988", "(11) 98765-4321", "ANA@X.COM", "1310100", "sp"], { name: 0, cpf: 1, birthDate: 2, phone: 3, email: 4, zipCode: 5, state: 6 }));
    expect(r.data).toMatchObject({ name: "Ana Souza", cpf: "52998224725", phone: "11987654321", email: "ana@x.com", zipCode: "01310100", state: "SP" });
  });
  it("cliente com erros lista todos", () => {
    const r = parseClientRow({ name: "", cpf: "111.111.111-11", birthDate: "ontem", state: "XX" });
    expect(r.errors).toHaveLength(4);
  });
  it("serviço exige duração e preço", () => {
    expect(parseServiceRow({ name: "Peeling", durationMin: "1h", price: "R$ 1.250,50" }).data).toMatchObject({ durationMin: 60, price: 1250.5, prepMin: 0 });
    expect(parseServiceRow({ name: "Peeling", durationMin: "", price: "0" }).errors).toHaveLength(2);
  });
  it("profissional separa especialidades", () => {
    expect(parseProfessionalRow({ name: "Dani Lima", specialties: "Facial; Laser / Corporal" }).data?.specialties).toEqual(["Facial", "Laser", "Corporal"]);
  });
});

describe("fichas em Word", () => {
  const clients = [
    { id: "a", name: "Maria Souza", cpf: "52998224725" },
    { id: "b", name: "Maria Aparecida Souza", cpf: null },
    { id: "c", name: "João Lima", cpf: null },
    { id: "d", name: "João Lima", cpf: null },
  ];
  it("acha só CPFs válidos", () => {
    expect(findCpfs("CPF: 529.982.247-25, tel 11987654321, outro 111.111.111-11")).toEqual(["52998224725"]);
  });
  it("prefere o CPF do texto", () => {
    expect(matchClient("ficha.docx", "Cliente: x\nCPF 529.982.247-25", clients)).toEqual({ clientId: "a", by: "CPF" });
  });
  it("usa o nome mais longo no nome do arquivo", () => {
    expect(matchClient("Ficha - Maria_Aparecida Souza (2023).docx", "", clients)).toEqual({ clientId: "b", by: "NAME" });
    expect(matchClient("maria souza.docx", "", clients)).toEqual({ clientId: "a", by: "NAME" });
  });
  it("não liga quando há dois clientes com o mesmo nome ou nenhum", () => {
    expect(matchClient("Joao Lima.docx", "", clients)).toBeNull();
    expect(matchClient("anamnese.docx", "", clients)).toBeNull();
  });
});

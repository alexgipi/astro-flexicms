/**
 * select anidado (specs/queries/select R8/R14). Check puro de `src/lib/select.ts`:
 * sin BD ni adapters, cubre la semántica de include/exclude por nivel, la
 * proyección de `group`/`array`/`blocks` y el parseo de la bracket notation.
 * El cableado end-to-end (REST + Local API) se verifica en
 * `scripts/local-api-test.ts`.
 */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import type { CollectionField } from "@flexicms/core/flexi";
import {
  isIncludeSelect,
  knownColumns,
  parsePopulate,
  parseSelect,
  projectNested,
  projectNestedDocs,
  resolveSelectColumns,
} from "@flexicms/core/select";

const fields: CollectionField[] = [
  { name: "title", type: "text" },
  {
    name: "address",
    type: "group",
    fields: [
      { name: "street", type: "text" },
      { name: "city", type: "text" },
      { name: "zip", type: "text" },
      {
        name: "geo",
        type: "group",
        fields: [
          { name: "lat", type: "number" },
          { name: "lng", type: "number" },
        ],
      },
    ],
  },
  {
    name: "gallery",
    type: "array",
    fields: [
      { name: "url", type: "text" },
      { name: "alt", type: "text" },
      { name: "caption", type: "text" },
    ],
  },
  {
    name: "layout",
    type: "blocks",
    blocks: [
      {
        slug: "quote",
        fields: [
          { name: "text", type: "text" },
          { name: "author", type: "text" },
        ],
      },
      {
        slug: "cta",
        fields: [
          { name: "title", type: "text" },
          { name: "url", type: "text" },
        ],
      },
    ],
  },
  { name: "metadata", type: "json" },
];

const collection = { fields };

const buildDoc = (): Record<string, unknown> => ({
  id: "doc-1",
  title: "Título",
  address: {
    street: "Calle 1",
    city: "Madrid",
    zip: "28001",
    geo: { lat: 40.4, lng: -3.7 },
  },
  gallery: [
    { url: "u1", alt: "a1", caption: "c1" },
    { url: "u2", alt: "a2", caption: "c2" },
  ],
  layout: [
    { blockType: "quote", text: "cita", author: "autor" },
    { blockType: "cta", title: "CTA", url: "https://example.test" },
  ],
  metadata: { secret: "s", other: "o" },
});

/** Agrupa aserciones bajo un nombre: el fallo lo reporta el `assert` interno. */
const check = (_name: string, fn: () => void): void => {
  fn();
};

// ---------------------------------------------------------------- parseo
it("parseSelect anidado (bracket notation)", () => {
  const parsed = parseSelect(new URLSearchParams("select[address][city]=true"));
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  assert.deepEqual(parsed.select, { address: { city: true } });
});

it("parseSelect acepta mixto top-level + anidado", () => {
  const parsed = parseSelect(
    new URLSearchParams("select[title]=true&select[address][city]=true&select[layout][text]=false"),
  );
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  assert.deepEqual(parsed.select, {
    title: true,
    address: { city: true },
    layout: { text: false },
  });
});

it("parseSelect sigue rechazando escalares inválidos", () => {
  const parsed = parseSelect(new URLSearchParams("select[address]=[1]"));
  assert.ok("error" in parsed, JSON.stringify(parsed));
});

it("parseSelect error de anidado reporta el path completo", () => {
  const parsed = parseSelect(new URLSearchParams("select[address][city][deep]=1"));
  assert.ok("error" in parsed);
  assert.match(parsed.error, /address\.city\.deep/);
});

it("parseSelect no contamina el prototipo", () => {
  const parsed = parseSelect(new URLSearchParams("select[__proto__][polluted]=true"));
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  assert.deepEqual(parsed.select, {});
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

it("parsePopulate anidado", () => {
  const parsed = parsePopulate(
    new URLSearchParams("populate[pages][address][city]=true&populate[media][alt]=true"),
  );
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  assert.deepEqual(parsed.populate, {
    pages: { address: { city: true } },
    media: { alt: true },
  });
});

// ---------------------------------------------------------- include/exclude
it("isIncludeSelect cuenta hojas anidadas", () => {
  assert.equal(isIncludeSelect({ address: { city: true } }), true);
  assert.equal(isIncludeSelect({ title: true, address: { city: false } }), true);
  assert.equal(isIncludeSelect({ address: { city: false } }), false);
  assert.equal(isIncludeSelect({ address: {} }), false);
  assert.equal(isIncludeSelect(undefined), false);
});

it("knownColumns solo expone el primer nivel", () => {
  const known = knownColumns(collection);
  assert.deepEqual(known, ["id", "createdAt", "updatedAt", "globalType", "title", "address", "gallery", "layout", "metadata"]);
  assert.equal(known.includes("city"), false);
});

it("resolveSelectColumns include con objeto trae la columna", () => {
  assert.deepEqual(resolveSelectColumns(knownColumns(collection), { address: { city: true } }), [
    "id",
    "address",
  ]);
  assert.deepEqual(
    resolveSelectColumns(knownColumns(collection), { title: true, address: { city: true } }),
    ["id", "title", "address"],
  );
});

it("resolveSelectColumns exclude con objeto conserva la columna", () => {
  assert.deepEqual(
    resolveSelectColumns(knownColumns(collection), { address: { city: false } }),
    ["id", "createdAt", "updatedAt", "globalType", "title", "address", "gallery", "layout", "metadata"],
  );
  assert.deepEqual(resolveSelectColumns(knownColumns(collection), { gallery: false }), [
    "id",
    "createdAt",
    "updatedAt",
    "globalType",
    "title",
    "address",
    "layout",
    "metadata",
  ]);
});

it("resolveSelectColumns conserva vacíos e id forzado con force", () => {
  assert.deepEqual(resolveSelectColumns(knownColumns(collection), {}), ["id"]);
  assert.deepEqual(resolveSelectColumns(knownColumns(collection), undefined), undefined);
  assert.deepEqual(
    resolveSelectColumns(knownColumns(collection), { title: true }, ["gallery", "nope"]),
    ["id", "title", "gallery"],
  );
});

// ------------------------------------------------------------- proyección
it("include en group deja solo las sub-claves pedidas", () => {
  const doc = buildDoc();
  const out = projectNested(doc, { address: { city: true } }, fields);
  assert.deepEqual(out.address, { city: "Madrid" });
  assert.equal("gallery" in out, true, "sin regla anidada el resto intacto");
  assert.equal("title" in out, true);
});

it("exclude en group quita solo la sub-clave", () => {
  const out = projectNested(buildDoc(), { address: { city: false } }, fields);
  assert.deepEqual(out.address, { street: "Calle 1", zip: "28001", geo: { lat: 40.4, lng: -3.7 } });
});

it("group con todas las sub-claves excluidas omite la columna", () => {
  const out = projectNested(
    buildDoc(),
    { address: { street: false, city: false, zip: false, geo: false } },
    fields,
  );
  assert.equal("address" in out, false);
  assert.equal("title" in out, true);
});

it("group con objeto vacío no recorta (exclude sin exclusiones)", () => {
  const out = projectNested(buildDoc(), { address: {} }, fields);
  assert.deepEqual(out.address, {
    street: "Calle 1",
    city: "Madrid",
    zip: "28001",
    geo: { lat: 40.4, lng: -3.7 },
  });
});

it("include anidado en array proyecta cada fila", () => {
  const out = projectNested(buildDoc(), { gallery: { alt: true } }, fields);
  assert.deepEqual(out.gallery, [{ alt: "a1" }, { alt: "a2" } ]);
});

it("exclude en array quita la sub-clave de cada fila", () => {
  const out = projectNested(buildDoc(), { gallery: { caption: false } }, fields);
  assert.deepEqual(out.gallery, [
    { url: "u1", alt: "a1" },
    { url: "u2", alt: "a2" },
  ]);
});

it("array con todas las sub-claves excluidas conserva las filas vacías", () => {
  const out = projectNested(buildDoc(), { gallery: { url: false, alt: false, caption: false } }, fields);
  assert.deepEqual(out.gallery, [{}, {}]);
});

it("include en blocks conserva blockType y solo los campos del bloque", () => {
  const out = projectNested(buildDoc(), { layout: { text: true } }, fields);
  assert.deepEqual(out.layout, [
    { blockType: "quote", text: "cita" },
    { blockType: "cta" },
  ]);
});

it("exclude en blocks quita el campo sin tocar blockType", () => {
  const out = projectNested(buildDoc(), { layout: { text: false } }, fields);
  assert.deepEqual(out.layout, [
    { blockType: "quote", author: "autor" },
    { blockType: "cta", title: "CTA", url: "https://example.test" },
  ]);
});

it("include anidado conserva el id estructural de filas de array y blocks", () => {
  const doc = {
    ...buildDoc(),
    gallery: [
      { id: "g-1", url: "u1", alt: "a1", caption: "c1" },
      { id: "g-2", url: "u2", alt: "a2", caption: "c2" },
    ],
    layout: [
      { id: "b-1", blockType: "quote", text: "cita", author: "autor" },
      { id: "b-2", blockType: "cta", title: "CTA", url: "https://example.test" },
    ],
  };
  const out = projectNested(doc, { gallery: { alt: true }, layout: { text: true } }, fields);
  assert.deepEqual(out.gallery, [
    { id: "g-1", alt: "a1" },
    { id: "g-2", alt: "a2" },
  ]);
  assert.deepEqual(out.layout, [
    { id: "b-1", blockType: "quote", text: "cita" },
    { id: "b-2", blockType: "cta" },
  ]);
});

it("json es hoja: su sub-select no recorta", () => {
  const out = projectNested(buildDoc(), { metadata: { secret: true } }, fields);
  assert.deepEqual(out.metadata, { secret: "s", other: "o" });
});

it("group dentro de group se proyecta por nivel", () => {
  const out = projectNested(buildDoc(), { address: { geo: { lat: true } } }, fields);
  assert.deepEqual(out.address, { geo: { lat: 40.4 } });
});

it("forceSelect no recorta la columna forzada", () => {
  const out = projectNested(buildDoc(), { address: { city: true } }, fields, ["address"]);
  assert.deepEqual(out.address, { street: "Calle 1", city: "Madrid", zip: "28001", geo: { lat: 40.4, lng: -3.7 } });
});

it("columna sin field declarado (p.ej. de un hook) no se recorta", () => {
  const doc = { ...buildDoc(), extra: { a: 1, b: 2 } };
  const out = projectNested(doc, { extra: { a: true } }, fields);
  assert.deepEqual(out.extra, { a: 1, b: 2 });
});

it("group null/vacío no se inventa nada", () => {
  const out = projectNested({ id: "x", address: null }, { address: { city: true } }, fields);
  assert.deepEqual(out, { id: "x", address: null });
});

it("projectNested no muta el doc original", () => {
  const doc = buildDoc();
  const before = JSON.stringify(doc);
  projectNested(doc, { address: { city: true }, gallery: { alt: true } }, fields);
  assert.equal(JSON.stringify(doc), before);
});

it("projectNestedDocs es no-op sin select anidado", () => {
  const docs = [buildDoc()];
  assert.equal(projectNestedDocs(docs, { title: true }, fields), docs);
  assert.equal(projectNestedDocs(docs, undefined, fields), docs);
  assert.equal(projectNestedDocs(docs, { title: true }, fields)[0], docs[0]);
  assert.notEqual(projectNestedDocs(docs, { title: true, address: { city: true } }, fields)[0], docs[0]);
});


import assert from "node:assert/strict";
import config from "../../flexicms.config";
import { sanitizeFields, toClientField } from "@flexicms/core/flexi/client-field";
import { validateConfig, validateFieldConfig } from "@flexicms/core/flexi/config-helpers";
import { flattenContainerFields } from "@flexicms/core/layout";
import { buildPatch, castValue, emptyValue } from "@flexicms/core/casting";
import { defaultValidateType, validateFieldsData } from "@flexicms/core/validation";

const posts = config.collections.find((c) => c.slug === "posts");
assert.ok(posts, "colección posts existe");

// 1. Config válida tras añadir tipos nuevos
const errors = validateConfig(config);
assert.deepEqual(errors, [], `validateConfig sin errores: ${errors.join("; ")}`);

// 2. sanitize + toClientField serializa options e admin.language sin funciones
const sanitized = sanitizeFields(posts.fields);
const flatSanitized = flattenContainerFields(sanitized);
const status = flatSanitized.find((f) => f.name === "status");
assert.equal(status?.type, "select");
assert.equal(status?.defaultValue, "draft");

const clientStatus = toClientField(status!);
assert.equal(clientStatus.options?.length, 3);
assert.equal(clientStatus.defaultValue, "draft");
assert.equal(clientStatus.hasMany, undefined);

const snippet = flatSanitized.find((f) => f.name === "snippet");
const clientSnippet = toClientField(snippet!);
assert.equal(clientSnippet.admin?.language, "typescript");

const tags = flatSanitized.find((f) => f.name === "tags");
assert.equal(tags?.hasMany, true);
assert.equal(toClientField(tags!).admin?.isClearable, undefined);

// 3. casting
assert.equal(castValue("email", "a@b.co"), "a@b.co");
assert.equal(castValue("code", "const x = 1"), "const x = 1");
assert.equal(castValue("radio", "news"), "news");
assert.equal(castValue("select", ["a", "b"]), "a");
assert.deepEqual(castFieldLike("select", true, ["guide", "tutorial"]), ["guide", "tutorial"]);
assert.equal(castValue("select", "draft"), "draft");
assert.deepEqual(castValue("json", '{"a":1}'), { a: 1 });
assert.equal(castValue("json", "no-soy-json"), "no-soy-json");
assert.deepEqual(emptyValue({ name: "x", type: "select", hasMany: true } as never), []);
assert.equal(emptyValue({ name: "x", type: "json" } as never), null);
assert.equal(emptyValue({ name: "x", type: "email" } as never), "");
assert.equal(emptyValue({ name: "x", type: "radio" } as never), "");

// buildPatch con los campos nuevos
const patch = buildPatch(posts, {
  status: "published",
  tags: ["guide", "tutorial"],
  metadata: '{"seo": true}',
});
assert.equal(patch.status, "published");
assert.deepEqual(patch.tags, ["guide", "tutorial"]);
assert.deepEqual(patch.metadata, { seo: true });

// 4. validación default por tipo
const emailField = { name: "mail", label: "Mail", type: "email", required: true } as never;
assert.equal(defaultValidateType(emailField, ""), "El campo Mail es obligatorio");
assert.equal(defaultValidateType(emailField, "not-an-email"), "El campo Mail no es una dirección de email válida");
assert.equal(defaultValidateType(emailField, "a@b.co"), true);

const selectField = {
  name: "status",
  label: "Status",
  type: "select",
  required: true,
  options: [
    { label: "A", value: "a" },
    { label: "B", value: "b" },
  ],
} as never;
assert.equal(defaultValidateType(selectField, null), "El campo Status es obligatorio");
assert.equal(defaultValidateType(selectField, "zzz"), "El campo Status contiene un valor no permitido");
assert.equal(defaultValidateType(selectField, "a"), true);

const multiSelect = {
  name: "tags",
  label: "Tags",
  type: "select",
  hasMany: true,
  required: true,
  options: [{ label: "G", value: "g" }],
} as never;
assert.equal(defaultValidateType(multiSelect, []), "El campo Tags es obligatorio");
assert.equal(defaultValidateType(multiSelect, ["nope"]), "El campo Tags contiene un valor no permitido");
assert.equal(defaultValidateType(multiSelect, ["g"]), true);
assert.equal(
  defaultValidateType(
    { ...(multiSelect as { options: { label: string; value: string }[] }), required: false } as never,
    [],
  ),
  true,
);

const jsonField = { name: "meta", label: "Meta", type: "json" } as never;
assert.equal(defaultValidateType(jsonField, "{bad"), "El campo Meta debe ser JSON válido");
assert.equal(defaultValidateType(jsonField, '{"a":1}'), true);
assert.equal(defaultValidateType(jsonField, { a: 1 }), true);

const numField = { name: "n", label: "N", type: "number", min: 1, max: 10, required: true } as never;
assert.equal(defaultValidateType(numField, 0), "El campo N debe ser mayor o igual que 1");
assert.equal(defaultValidateType(numField, 11), "El campo N debe ser menor o igual que 10");
assert.equal(defaultValidateType(numField, 5), true);

const dateField = { name: "d", label: "D", type: "date", required: true } as never;
assert.equal(defaultValidateType(dateField, "no-es-fecha"), "El campo D debe ser una fecha válida (ISO 8601 o timestamp)");
assert.equal(defaultValidateType(dateField, "2026-01-01T00:00:00.000Z"), true);

const cbReq = { name: "c", label: "C", type: "checkbox", required: true } as never;
assert.equal(defaultValidateType(cbReq, false), true);

// validateFieldsData integrado (create sin campo select required)
const errors2 = validateFieldsData(
  sanitized,
  { title: "Hola", slug: "hola", status: "published" },
  { data: {}, operation: "create" },
);
assert.deepEqual(errors2, [], `create válida sin errores: ${errors2.map((e) => e.message).join("; ")}`);

const errors3 = validateFieldsData(sanitized, { status: "bogus" }, { data: {}, operation: "create" });
assert.ok(errors3.some((e) => e.field === "status" && e.message.includes("no permitido")));
assert.ok(errors3.some((e) => e.field === "title" && e.message.toLowerCase().includes("obligatorio")));

// 6. Regla de config: options vacías falla (spec radio/select)
const emptyOptionsErrors: string[] = [];
validateFieldConfig(
  "posts.radioBad",
  { name: "radioBad", type: "radio", options: [] } as never,
  emptyOptionsErrors,
  [],
  new Set(),
);
assert.ok(
  emptyOptionsErrors.some((e) => e.includes("'options' no puede estar vacío")),
  `options vacías debe fallar: ${emptyOptionsErrors.join("; ")}`,
);

// 7. Casting: code multilínea preserva los saltos de línea
assert.equal(castValue("code", "const x = 1;\nconst y = 2;"), "const x = 1;\nconst y = 2;");

// 8. Casting: json anidado round-trip (viene como string y como objeto)
const nestedJson = { seo: { title: "Hola", tags: ["a", "b"] }, list: [1, { ok: true }] };
assert.deepEqual(castValue("json", JSON.stringify(nestedJson)), nestedJson);
assert.deepEqual(castValue("json", nestedJson), nestedJson);

console.log("OK: oleada A asserts pasan");

function castFieldLike(type: string, hasMany: boolean, value: unknown): unknown {
  const field = { name: "f", type, hasMany } as never;
  return buildPatch({ fields: [field] } as never, { f: value }).f;
}
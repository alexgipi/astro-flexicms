import { readFileSync } from "node:fs";
import { compile } from "svelte/compiler";

const src = readFileSync("./src/components/admin/DocForm.svelte", "utf8");
const compiled = compile(src, { filename: "DocForm.svelte", generate: "server" }).js.code;
const mod = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
const Ctor = mod.default;

const fields = [
  {
    name: "title",
    type: "text",
    label: "Title",
    required: true,
    allowedCreate: true,
    allowedUpdate: true,
    allowedRead: true,
  },
  {
    name: "gallery",
    type: "array",
    label: "Galería",
    labels: { singular: "Imagen", plural: "Imágenes" },
    minRows: 1,
    maxRows: 5,
    isSortable: true,
    addRowLabel: "Añadir imagen",
    allowedCreate: true,
    allowedUpdate: true,
    allowedRead: true,
    fields: [
      { name: "url", type: "text", label: "URL", required: true, allowedCreate: true, allowedUpdate: true, allowedRead: true },
      { name: "alt", type: "text", label: "Alt", allowedCreate: true, allowedUpdate: true, allowedRead: true },
    ],
  },
];

const html = Ctor.render({
  slug: "posts",
  label: "Posts",
  mode: "edit",
  fields,
  initial: { title: "Hola", gallery: [{ url: "/a.jpg", alt: "foto" }] },
}).html;

if (!html.includes("Hola") || !html.includes("Galería")) throw new Error("SSR output incompleto");
console.log("SSR OK");
process.exit(0);
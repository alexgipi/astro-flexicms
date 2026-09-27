import { readFileSync } from "node:fs";
import { compile } from "svelte/compiler";

const src = readFileSync("./src/components/admin/DocForm.svelte", "utf8");
const compiled = compile(src, { filename: "DocForm.svelte", generate: "server" }).js.code;
if (!compiled.includes("upload.hideRemoveFile")) throw new Error("Compiled DocForm does not apply hideRemoveFile");
if (!src.includes('class="admin-upload-card"')) throw new Error("DocForm is missing the upload file card");
if (!src.includes('class="admin-upload-picker"')) throw new Error("DocForm is missing the file replacement picker");
if (!src.includes('aria-label="Quitar archivo"')) throw new Error("DocForm is missing the remove-file control");
if (!src.includes('upload?.hideRemoveFile && hasCurrentUpload')) throw new Error("hideRemoveFile must also hide replacement for an existing file");
if (!src.includes('href={currentFileUrl}')) throw new Error("File preview link must open the original upload, not its thumbnail");
if (!src.includes("{#if canDelete}")) throw new Error("hideRemoveFile must not hide document deletion");
console.log("DocForm SSR compilation and remove-file checks passed");
process.exit(0);
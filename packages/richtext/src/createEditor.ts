import type { EditorOptions } from '@tiptap/core';
import { Editor } from './Editor';

const createEditor = (options: Partial<EditorOptions>): Editor => {
  return new Editor(options)
};

export default createEditor;

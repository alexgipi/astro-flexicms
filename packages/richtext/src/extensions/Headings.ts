import { Heading } from "@tiptap/extension-heading";

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    h1: {
      toggleH1: () => ReturnType;
    };

    h2: {
      toggleH2: () => ReturnType;
    };

    h3: {
      toggleH3: () => ReturnType;
    };

    h4: {
      toggleH4: () => ReturnType;
    };

    h5: {
      toggleH5: () => ReturnType;
    };

    h6: {
      toggleH6: () => ReturnType;
    };
  }
}

export const H1 = Heading.extend({
  name: "h1",

  addAttributes() {
    return {};
  },

  parseHTML() {
    return [{ tag: "h1" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, any> }) {
    return ["h1", HTMLAttributes, 0];
  },

  addCommands() {
    return {
      toggleH1:
        () =>
        ({ commands }:any) => {
          return commands.toggleNode("h1", "paragraph");
        },
    };
  },
}).configure({ levels: [1] });

export const H2 = Heading.extend({
  name: "h2",

  addAttributes() {
    return {};
  },

  parseHTML() {
    return [{ tag: "h2" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, any> }) {
    return ["h2", HTMLAttributes, 0];
  },

  addCommands() {
    return {
      toggleH2:
        () =>
        ({ commands }:any) => {
          return commands.toggleNode("h2", "paragraph");
        },
    };
  },
});


export const H3 = Heading.extend({
  name: "h3",

  addAttributes() {
    return {};
  },

  parseHTML() {
    return [{ tag: "h3" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, any> }) {
    return ["h3", HTMLAttributes, 0];
  },

  addCommands() {
    return {
      toggleH3:
        () =>
        ({ commands }:any) => {
          return commands.toggleNode("h3", "paragraph");
        },
    };
  },
});

export const H4 = Heading.extend({
  name: "h4",

  addAttributes() {
    return {};
  },

  parseHTML() {
    return [{ tag: "h4" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, any> }) {
    return ["h4", HTMLAttributes, 0];
  },

  addCommands() {
    return {
      toggleH4:
        () =>
        ({ commands }:any) => {
          return commands.toggleNode("h4", "paragraph");
        },
    };
  },
});

export const H5 = Heading.extend({
  name: "h5",

  addAttributes() {
    return {};
  },

  parseHTML() {
    return [{ tag: "h5" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, any> }) {
    return ["h5", HTMLAttributes, 0];
  },

  addCommands() {
    return {
      toggleH5:
        () =>
        ({ commands }:any) => {
          return commands.toggleNode("h5", "paragraph");
        },
    };
  },
});

export const H6 = Heading.extend({
  name: "h6",

  addAttributes() {
    return {};
  },

  parseHTML() {
    return [{ tag: "h6" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, any> }) {
    return ["h6", HTMLAttributes, 0];
  },

  addCommands() {
    return {
      toggleH6:
        () =>
        ({ commands }:any) => {
          return commands.toggleNode("h6", "paragraph");
        },
    };
  },
});

/**
 * Los seis nodos de título, en el orden en que deben registrarse.
 *
 * Son nodos **propios**, no `heading` con `attrs.level`: el `type` del nodo es lo que
 * se persiste en el documento, así que `h1`…`h6` son parte del contrato de formato
 * (`specs/fields/rich-text/`) y no se pueden renombrar sin migrar los documentos ya
 * guardados.
 */
export const HEADINGS = [H1, H2, H3, H4, H5, H6];

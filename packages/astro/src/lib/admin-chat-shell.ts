/**
 * Estado visual del panel de chat del Admin.
 *
 * Igual que `admin-nav-shell.ts`: un único helper sincroniza la variable de
 * ancho de la columna, la clase del shell y la accesibilidad del panel.
 */
export const CHAT_OPEN_CHANGE_EVENT = "flexicms:chat-open-change";

/** Ancho máximo (px) en el que el chat deja de ser columna y pasa a overlay. */
export const CHAT_COMPACT_BREAKPOINT_PX = 1024;
export const CHAT_COMPACT_MEDIA_QUERY = `(max-width: ${CHAT_COMPACT_BREAKPOINT_PX}px)`;

export function isAdminChatCompactViewport(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return false;
    }
    return window.matchMedia(CHAT_COMPACT_MEDIA_QUERY).matches;
}

export function syncAdminChatShell(open: boolean): void {
    if (typeof document === "undefined") return;

    const adminShell = document.querySelector<HTMLElement>(".admin-shell");
    const chatPanel = document.querySelector<HTMLElement>(
        ".admin-shell-chat",
    );

    adminShell?.style.setProperty(
        "--admin-chat-current-width",
        open ? "var(--admin-chat-width)" : "0px",
    );
    adminShell?.classList.toggle("template-default--chat-open", open);
    chatPanel?.setAttribute("aria-hidden", open ? "false" : "true");
    chatPanel?.toggleAttribute("inert", !open);
}

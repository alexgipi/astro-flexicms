/**
 * Estado visual del shell del Admin para la navegación lateral.
 *
 * Un único lugar sincroniza la variable que colapsa la columna en desktop y
 * las clases que controlan opacidad (desktop) y el drawer (móvil). Así el
 * toggle y la sidebar no pueden quedar desincronizados.
 */
export const NAV_OPEN_CHANGE_EVENT = "flexicms:nav-open-change";

export function syncAdminNavShell(open: boolean): void {
    if (typeof document === "undefined") return;

    const adminShell = document.querySelector<HTMLElement>(".admin-shell");
    const sidebarNav = document.querySelector<HTMLElement>(
        ".admin-shell-sidebar",
    );

    adminShell?.style.setProperty(
        "--admin-sidebar-current-width",
        open ? "var(--admin-sidebar-width)" : "0px",
    );
    adminShell?.classList.toggle("template-default--nav-open", open);
    sidebarNav?.classList.toggle("sidebar-nav--open", open);
}

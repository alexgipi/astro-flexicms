<header class="site-header">
    <div class="container site-header__container">
        <nav class="site-header__nav">
            <button
                is="menu-hamburger"
                class="hamburger"
                aria-label="Abrir menú"
            >
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-menu preview-icon"><path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h16"/></svg>
            </button>
            <ul class="menu">
                <li><a href="/new-in">New in</a></li>
                <li><a href="/joyas">Joyas</a></li>
                <li><a href="/contact">Contacto</a></li>
            </ul>
        </nav>

        <div class="site-header__logo">
            <a
                href="/"
                class="svelte-1h45dpx"
                style="
                font-size: 1.25rem;
                display: flex;
                gap: 2px;
                align-items: center;
            "
            >
                <div
                    style="
                display: flex;
                /* letter-spacing: 0px; */
                font-size: 2rem;
                position: relative;
                justify-content: center;
                line-height: 1.4;
                font-weight: 300;
                color: #1c1c1c;
                font-family: cursive;
            "
                >
                    <span
                        style="
                width: 7px;
                height: 7px;
                background: #000000;
                border-radius: 100%;
                position: absolute;
            "
                    ></span>
                    <span
                        style="
                transform: scaleX(-1) translateX(-3.5px);
            ">B</span
                    >
                    <span style="transform: translateX(-3.5px);">B</span>
                </div>
                <div>
                    <span
                        style="
            ">Brilli</span
                    ><b>Brilla</b>
                </div>
            </a>
        </div>

        <div class="site-header__actions">
            <button type="button">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="lucide lucide-search preview-icon"
                    ><path d="m21 21-4.34-4.34" /><circle
                        cx="11"
                        cy="11"
                        r="8"
                    /></svg
                >
                <span class="sr-only">Buscar</span>
            </button>

            <a href="/account/profile" class="site-header__account">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="lucide lucide-user-round preview-icon"
                    ><circle cx="12" cy="8" r="5" /><path
                        d="M20 21a8 8 0 0 0-16 0"
                    /></svg
                >
                <span class="sr-only">Mi cuenta</span>
            </a>

            <button type="button">
                <span
                    style="
                    position: absolute;
                    width: 18px;
                    height: 18px;
                    font-size: 10px;
                    top: -4px;
                    background: #242424;
                    border-radius: 100%;
                    color: #fff;
                    left: 9px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    line-height: 1;
                ">1</span
                >
                <!-- <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-handbag preview-icon"><path d="M2.048 18.566A2 2 0 0 0 4 21h16a2 2 0 0 0 1.952-2.434l-2-9A2 2 0 0 0 18 8H6a2 2 0 0 0-1.952 1.566z"/><path d="M8 11V6a4 4 0 0 1 8 0v5"/></svg> -->
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="lucide lucide-shopping-basket preview-icon"
                    ><path d="m15 11-1 9" /><path d="m19 11-4-7" /><path
                        d="M2 11h20"
                    /><path
                        d="m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4"
                    /><path d="M4.5 15.5h15" /><path d="m5 11 4-7" /><path
                        d="m9 11 1 9"
                    /></svg
                >
                <span class="sr-only">Carrito</span>
            </button>
        </div>
    </div>
</header>

<style>
    .site-header {
        padding: 1rem 0;
        min-height: 80px;
        display: flex;
        align-items: center;
        position: sticky;
        z-index: 1000;
        top: 0;
        margin-bottom: -80px;

        background-color: white;
        animation: header-scroll linear backwards;
        animation-timeline: scroll(root block);
        animation-duration: auto;
        animation-range: 44px 154px;
    }

    @keyframes header-scroll {
        from {
            background-color: transparent;
        }

        to {
            background-color: white;
        }
    }



    .site-header__container {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
    }

    .site-header__logo img {
        height: 40px;
    }

    .site-header__nav {
        flex: 1;
        display: flex;
    }

    .site-header__nav ul {
        list-style: none;
        display: flex;
        gap: 1rem;
        margin: 0;
        padding: 0;
    }

    .site-header__nav a {
        text-decoration: none;
        color: #222;
        font-size: 12px;
        text-transform: uppercase;
        font-weight: 600;
    }

    .site-header__nav a:hover {
        text-decoration: underline;
    }

    .site-header__actions {
        flex: 1;
        display: flex;
        justify-content: flex-end;
        gap: 6px;

        button {
            padding: 6px;
            cursor: pointer;
            position: relative;
            border-radius: 10px;
            transition: all 0.3s ease;

            &:hover {
                background: #ffffff4d;
            }
        }

        a {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 6px;
            cursor: pointer;
            position: relative;
            border-radius: 10px;
            color: inherit;
            line-height: 0;
            text-decoration: none;
            transition: all 0.3s ease;

            &:hover {
                background: #ffffff4d;
            }
        }
    }

    /*Responsive*/

    @media not all and (min-width: 1150px) {
      ul.menu {
        display: none;
      }
    }

    /*Hide hamburguer button on large screens*/
    @media (min-width: 1150px) {
      button.hamburger {
        display: none;
      }
    }
</style>

<div class="announcement-bar">
    <button
        data-button-prev=""
        aria-label="Anterior"
        class="flex items-center sm:justify-self-end px-3 sm:px-8 md:px-12 opacity-50 mouse:hover:opacity-100 no-js:invisible"
    >
        <div class="w-3 icon-xs-stroke -scale-x-100">
            <svg
                class="icon-chevron"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
            >
                <path
                    d="M8.00003 20L16 12L8.00003 4.00004"
                    stroke="currentColor"
                    stroke-width="var(--icon-stroke-width, 2)"
                    stroke-linecap="var(--icon-stroke-linecap)"
                    stroke-linejoin="var(--icon-stroke-linejoin)"
                    vector-effect="non-scaling-stroke"
                ></path>
            </svg>
        </div>
    </button>

    <div class="announcement-bar__content">
        <div class="announcement">
            PEDIDOS INTERNACIONALES: LOS IMPUESTOS ADUANEROS VAN A CARGO DEL
            CLIENTE
        </div>
    </div>

    <button
        data-button-next=""
        aria-label="Siguiente"
        class="flex items-center justify-self-end sm:justify-self-start px-3 sm:px-8 md:px-12 opacity-50 mouse:hover:opacity-100 no-js:invisible"
    >
        <div class="w-3 icon-xs-stroke">
            <svg
                class="icon-chevron"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
            >
                <path
                    d="M8.00003 20L16 12L8.00003 4.00004"
                    stroke="currentColor"
                    stroke-width="var(--icon-stroke-width, 2)"
                    stroke-linecap="var(--icon-stroke-linecap)"
                    stroke-linejoin="var(--icon-stroke-linejoin)"
                    vector-effect="non-scaling-stroke"
                ></path>
            </svg>
        </div>
    </button>
</div>


<style>
    .announcement-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        background-color: #111111;
        height: 44px;
        gap: 8px;
    }

    .announcement-bar__content {
        text-align: center;
    }

    .announcement {
        color: #fff;
        font-size: 12px;
    }

    button {
        background: none;
        border: none;
        cursor: pointer;
        color: #ffffff;
        height: 100%;
    }

    button:hover {
        opacity: 1;
    }
</style>

<script lang="ts">
    type ContentPosition =
        | "top-left"
        | "top-center"
        | "top-right"
        | "center-left"
        | "center-center"
        | "center-right"
        | "bottom-left"
        | "bottom-center"
        | "bottom-right";

    interface Props {
        mobilePosition?: ContentPosition;
        desktopPosition?: ContentPosition;
    }

    let {
        mobilePosition = "bottom-center",
        desktopPosition = "bottom-left",
    }: Props = $props();

    const positionStyles = {
        "top-left": { x: "start", y: "start", text: "left", actions: "flex-start" },
        "top-center": { x: "center", y: "start", text: "center", actions: "center" },
        "top-right": { x: "end", y: "start", text: "right", actions: "flex-end" },
        "center-left": { x: "start", y: "center", text: "left", actions: "flex-start" },
        "center-center": { x: "center", y: "center", text: "center", actions: "center" },
        "center-right": { x: "end", y: "center", text: "right", actions: "flex-end" },
        "bottom-left": { x: "start", y: "end", text: "left", actions: "flex-start" },
        "bottom-center": { x: "center", y: "end", text: "center", actions: "center" },
        "bottom-right": { x: "end", y: "end", text: "right", actions: "flex-end" },
    } as const satisfies Record<
        ContentPosition,
        { x: string; y: string; text: string; actions: string }
    >;

    const mobileAlignment = $derived(positionStyles[mobilePosition]);
    const desktopAlignment = $derived(positionStyles[desktopPosition]);
</script>

<div class="slideshow">
    <div class="slideshow__container">
        <div class="slideshow__slide">
            <div class="slide-background">
                <!-- <picture>
                    <source
                        srcset="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="
                        media="not all and (min-width: 768px)"
                    />

                    <img
                        src="//arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=3840"
                        alt=""
                        srcset="//arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=768 768w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=1024 1024w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=1280 1280w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=1536 1536w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=1792 1792w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=2048 2048w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=2560 2560w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=3072 3072w, //arenaroja.com/cdn/shop/files/hf_20260906_173620_fcd3b150-c4ee-4749-af0a-c8dbdca9d696.png?v=1788716224&amp;width=3840 3840w"
                        width="3840"
                        height="2143"
                        loading="eager"
                        sizes="100vw"
                        fetchpriority="high"
                    />
                </picture> -->

                <div class="h-full w-full max-md:hidden" style="--aspect-ratio: 1.504">
                    <video
                    playsinline="playsinline"
                    muted="muted"
                    autoplay
                    loop="loop"
                    width="1084"
                    height="720"
                    class="max-md:hidden w-full"
                    preload="metadata"
                    poster="//arenaroja.com/cdn/shop/files/preview_images/d1061df2d72e4fba80648453859bb147.thumbnail.0000000000_480x.jpg?v=1788719295"
                    >
                        <source
                        src="//arenaroja.com/cdn/shop/videos/c/vp/d1061df2d72e4fba80648453859bb147/d1061df2d72e4fba80648453859bb147.HD-720p-4.5Mbps-93647626.mp4?v=0"
                        type="video/mp4"
                        />

                        <img
                        src="//arenaroja.com/cdn/shop/files/preview_images/d1061df2d72e4fba80648453859bb147.thumbnail.0000000000_480x.jpg?v=1788719295"
                        />

                    </video>
                </div>

                <div class="h-full md:hidden" style="--aspect-ratio: 0.563">
                    <video
                    playsinline="playsinline"
                    muted="muted"
                    autoplay
                    loop="loop"
                    width="608"
                    height="1080"
                    class="md:hidden w-full"
                    preload="metadata"
                    poster="//arenaroja.com/cdn/shop/files/preview_images/79e0fb7e626342f58b3415833422e6f8.thumbnail.0000000000_360x.jpg?v=1788719659"
                    >
                        <source
                        src="//arenaroja.com/cdn/shop/videos/c/vp/79e0fb7e626342f58b3415833422e6f8/79e0fb7e626342f58b3415833422e6f8.HD-1080p-7.2Mbps-93647883.mp4?v=0"
                        type="video/mp4"
                        />

                        <img
                        src="//arenaroja.com/cdn/shop/files/preview_images/79e0fb7e626342f58b3415833422e6f8.thumbnail.0000000000_360x.jpg?v=1788719659"
                        />

                    </video>
                </div>
            </div>

            <div class="slide-content" style="--slide-content-color: #ffffff;">
                <div class="container slide-content-container">
                    <div
                        class="slide-content-inner"
                        data-slide-animation-element=""
                        style={`--mobile-align-x: ${mobileAlignment.x}; --mobile-align-y: ${mobileAlignment.y}; --mobile-text-align: ${mobileAlignment.text}; --mobile-actions-align: ${mobileAlignment.actions}; --desktop-align-x: ${desktopAlignment.x}; --desktop-align-y: ${desktopAlignment.y}; --desktop-text-align: ${desktopAlignment.text}; --desktop-actions-align: ${desktopAlignment.actions};`}
                    >
                        <div class="slide-subheading text-sm md:text-base">
                            NEW DROP
                        </div>

                        <div class="slide-title">
                            <h2
                                class="text-3xl md:text-4xl lg:text-5xl font-bold uppercase"
                            >
                                Flores
                            </h2>
                        </div>

                        <div class="slide-text"><p style="
                            text-wrap: balance;
                        ">Descubre todos nuestros productos de la gama de flores doradas y plateadas, con diseños llenos de encanto y detalles únicos.</p></div>

                        <div class="slide-actions">
                            <a
                                href="/collections/ss026"
                                class="button button--primary"
                            >
                                Shop Now
                            </a>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- <div class="slideshow__controls">
        <button class="slideshow__prev">Prev</button>
        <button class="slideshow__next">Next</button>
    </div>

    <div class="slideshow__indicators">
        <span class="slideshow__indicator"></span>
        <span class="slideshow__indicator"></span>
        <span class="slideshow__indicator"></span>
    </div> -->
</div>

<style>
    .slideshow {
        position: relative;
        width: 100%;
        overflow: hidden;
    }

    .slideshow__container {
        display: flex;
        transition: transform 0.5s ease-in-out;
    }

    .slideshow__slide {
        min-width: 100%;
        box-sizing: border-box;
        display: grid;
    }

    .slide-background {
        width: 100%;
        height: 100dvh;
        grid-area: 1 / 1;

        &::before {
            content: "";
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            height: 100%;
            background: #00000045;
        }
    }

    .slide-background img {
        width: 100%;
        height: auto;
        display: block;
    }

    .slide-content {
        grid-area: 1 / 1;
        position: relative;
        color: var(--slide-content-color, currentColor);
    }

    .slide-content-container {
        padding-block: 4rem;
        height: 100%;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
    }

    .slide-content-inner {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        width: min(100%, 620px);
        align-self: var(--mobile-align-y);
        justify-self: var(--mobile-align-x);
        text-align: var(--mobile-text-align);
        overflow: hidden;
    }

    .slide-actions {
        display: flex;
        justify-content: var(--mobile-actions-align);

        .button {
            padding: 0.75rem 1.75rem;
            background: transparent;
            font-weight: 600;
            border-radius: 35px;
            border: 2px solid;
        }
    }

    @media (min-width: 48rem) {
        .slide-content-inner {
            align-self: var(--desktop-align-y);
            justify-self: var(--desktop-align-x);
            text-align: var(--desktop-text-align);
        }

        .slide-actions {
            justify-content: var(--desktop-actions-align);
        }
    }
</style>

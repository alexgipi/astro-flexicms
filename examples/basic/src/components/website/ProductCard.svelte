<script lang="ts">
    interface Props {
        product: {
            name: string;
            price: number;
            description?: string;
            imageUrl?: string;
            imageAlt?: string;
            currency?: string;
        };
        href?: string;
    }

    const { product, href }: Props = $props();
    const fallbackImageUrl =
        "https://arenaroja.com/cdn/shop/files/pez-collar-laraspa.jpg?v=1785332634&width=1440";

    const formattedPrice = $derived(
        product.currency
            ? new Intl.NumberFormat("es-ES", {
                  style: "currency",
                  currency: product.currency,
                  minimumFractionDigits: Number.isInteger(product.price) ? 0 : 2,
                  maximumFractionDigits: 2,
              }).format(product.price)
            : `$${product.price}`,
    );
</script>

<article class="card card--product">
    <div class="card__image">
        {#if href}
            <a class="card__image-link" href={href} aria-label={`Ver ${product.name}`}>
                <img
                    alt={product.imageAlt ?? product.name}
                    width="1440"
                    height="2016"
                    loading="lazy"
                    sizes="(min-width: 1100px) 25vw, (min-width: 760px) 33vw, 50vw"
                    src={product.imageUrl ?? fallbackImageUrl}
                />
            </a>
        {:else}
            <img
                alt={product.imageAlt ?? product.name}
                width="1440"
                height="2016"
                loading="lazy"
                sizes="(min-width: 1100px) 25vw, (min-width: 760px) 33vw, 50vw"
                src={product.imageUrl ?? fallbackImageUrl}
            />
        {/if}
    </div>

    <div class="card__content">
        <div class="card__title-wrapper">
            <h2 class="card__title">
                {#if href}
                    <a class="card__product-link" href={href}>{product.name}</a>
                {:else}
                    {product.name}
                {/if}
            </h2>
            <div class="color-switcher" aria-label="Colores disponibles">
                <span class="color-swatch color-swatch--gold" aria-label="Dorado"></span>
                <span class="color-swatch color-swatch--silver" aria-label="Plateado"></span>
            </div>
        </div>

        <p class="card__price">{formattedPrice}</p>
    </div>
</article>

<style>
    .card--product {
        width: 100%;
        min-width: 0;
    }

    .card__image {
        aspect-ratio: 3 / 4;
        overflow: hidden;
        border-radius: 4px;
        background: #f6f6f6;

        img {
            display: block;
            width: 100%;
            height: 100%;
            object-fit: cover;
        }
    }

    .card__image-link {
        display: block;
        width: 100%;
        height: 100%;
    }

    .card__content {
        padding: 1rem 0 0;
    }

    .card__title-wrapper {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.75rem;
    }

    .card__title {
        margin: 0;
        font-size: 0.75rem;
        font-weight: 500;
        text-transform: uppercase;
    }

    .card__product-link {
        color: inherit;
        text-decoration: none;

        &:hover {
            text-decoration: underline;
            text-underline-offset: 0.2em;
        }
    }

    .card__price {
        margin: 0.65rem 0 0;
        font-size: 0.875rem;
    }

    .color-switcher {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        flex-shrink: 0;
    }

    .color-swatch {
        display: block;
        width: 0.8rem;
        height: 0.8rem;
        border-radius: 2px;
    }

    .color-swatch--gold {
        background: #ebc436;
    }

    .color-swatch--silver {
        background: #aaa89e;
    }
</style>

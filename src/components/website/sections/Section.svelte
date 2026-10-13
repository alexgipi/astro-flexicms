<script lang="ts">
    interface Props {
        subheading?: string;
        title?: string;
        href?: string;
        config?:{
          headerTextCenter?: boolean;
        }
    }

    const {
      subheading = "Discover the best sellers",
      title = "Most loved",
      href,
      config = { headerTextCenter: false }
    }:Props = $props();
</script>

<div class="section">
    <div class="container section-container">
        <div
            class="section-header"
            class:section-header--text-center={config?.headerTextCenter}
        >
            <div class="section-header__left">

            </div>

            <div class="section-header__center">
                <p class="section-header__subheading">
                    {subheading}
                </p>
                <h2 class="section-header__title">
                    {title}
                </h2>
            </div>

            <div class="section-header__right">
                {#if href}
                    <a href={href} aria-label="Ver más" class="section-header__link">
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-chevron-right preview-icon"><path d="m9 18 6-6-6-6"/></svg>
                    </a>
                {/if}
            </div>
        </div>

        <div class="section-body">
            <slot />
        </div>
    </div>
</div>


<style>
    .section {
        padding: 5rem 0;
    }

    .section-header--text-center {
        .section-header__left {
            display: flex;
        }
    }

    .section-header {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        margin-bottom: 1.75rem;

        .section-header__left {
            display: none;
        }

        .section-header__subheading {
            margin-bottom: .5rem;
            text-transform: uppercase;
            font-size: 12px;
        }

        .section-header__title {
            font-weight: 600;
            font-size: 1.25rem;
        }
    }
</style>

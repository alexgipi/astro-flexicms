<script lang="ts">
    import "./style.css";
    import SeedButton from "./SeedButton.svelte";

    const baseClass = "before-dashboard";
</script>

<div class={baseClass}>
    <div class="banner banner--type-success {baseClass}__banner">
        <span class="banner__content">
            <h4>Welcome to your dashboard!</h4>
        </span>
    </div>

    Here's what to do next:
    <ul class={`${baseClass}__instructions`}>
        <li>
            <SeedButton />
            {" with a few products and pages to jump-start your new project, then "}
            <a href="/">visit your website</a>
            {" to see the results."}
        </li>
        <li>
            {"Head over to "}
            <a
                href="https://dashboard.stripe.com/test/apikeys"
                rel="noopener noreferrer"
                target="_blank"
            >
                Stripe to obtain your API Keys
            </a>{". Create a new account if needed, then copy them into your environment variables and restart your server. See the "}
            <a
                href="https://github.com/payloadcms/payload/blob/3.x/templates/ecommerce/README.md#stripe"
                rel="noopener noreferrer"
                target="_blank"
            >
                README
            </a>
            {" for more details."}
        </li>
        <li>
            {"Modify your "}
            <a
                href="https://flexicms.dev/docs/configuration/collections"
                rel="noopener noreferrer"
                target="_blank"
            >
                collections
            </a>
            {" and add more "}
            <a
                href="https://flexicms.dev/docs/fields/overview"
                rel="noopener noreferrer"
                target="_blank"
            >
                fields
            </a>
            {" as needed. If you are new to FlexiCMS, we also recommend you check out the "}
            <a
                href="https://flexicms.dev/docs/getting-started/what-is-flexicms"
                rel="noopener noreferrer"
                target="_blank"
            >
                Getting Started
            </a>
            {" docs."}
        </li>
    </ul>
    {"Pro Tip: This block is a "}
    <a
        href="https://flexicms.dev/docs/admin/components#base-component-overrides"
        rel="noopener noreferrer"
        target="_blank"
    >
        custom component
    </a>, you can remove it at any time by updating your
    <strong>flexicms.config</strong>.
</div>

<style>
    .before-dashboard {
        margin-bottom: 30px;
    }

    .banner {
        vertical-align: middle;
        background: #ebebeb;
        color: #2f2f2f;
        border: 0;
        border-radius: 4px;
        margin-bottom: 1.53846rem;
        padding: 10px;
        font-size: 1rem;
        line-height: 20px;

        h4 {
            margin: 0;
            font-weight: 500;
        }
    }

    .banner--type-success {
        background: var(--theme-success-100);
        color: var(--theme-success-600);
    }

    .before-dashboard__instructions {
        margin-bottom: 10px;
        list-style: decimal;
    }
</style>

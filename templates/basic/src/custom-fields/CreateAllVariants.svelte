<script lang="ts">

    function handleClick() {
        // Implement the logic to create all variants here
        alert("Create All Variants button clicked");
    }
</script>

<div class="create-all-variants">
    <button onclick={handleClick}>Create All Variants</button>
    <p>Clicking this button will generate all possible variants based on the selected options.</p>
</div>


<style>
    .create-all-variants {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 8px;
    }

    button {
        padding: 6px 12px;
        background: var(--admin-accent);
        border: none;
        color: #fff;
        line-height: 20px;
        font-size: 13px;
        border-radius: 5px;
    }

    p {
        margin: 0;
        font-size: 13px;
        color: var(--admin-accent);
        font-weight: 500;
    }
</style>

<script lang="ts">
	let { title }: { title: string } = $props();
</script>

<header class="fc-chat-header">
	<span class="fc-chat-header__title">{title}</span>
</header>

<style>
	.fc-chat-header {
		display: flex;
		align-items: center;
		flex: 0 0 auto;
		gap: 8px;
		box-sizing: border-box;
		height: var(--fc-chat-header-height, 56px);
		padding: 16px 20px;
		border-bottom: 1px solid var(--fc-chat-border, #ddd);
	}

	.fc-chat-header__title {
		min-width: 0;
		overflow: hidden;
		color: var(--fc-chat-fg, #1f2328);
		font-size: 14px;
		font-weight: 600;
		line-height: 1.4;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

<script lang="ts">
	import { onMount } from 'svelte';
	import {
		autoRefreshDelayMs,
		autoRefreshRetryDelayMs,
		resolveRefreshedExp,
	} from '../../lib/admin-auto-refresh';

	let {
		collection,
		initialExp,
		tokenExpiration,
	}: {
		collection: string;
		initialExp: number | null;
		tokenExpiration: number;
	} = $props();

	let currentExp = $state(
		typeof initialExp === 'number'
			? initialExp
			: Math.floor(Date.now() / 1000) + tokenExpiration,
	);
	let timer: ReturnType<typeof setTimeout> | null = null;
	let retryCount = 0;
	let refreshing = false;
	let disposed = false;

	function clearTimer() {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	}

	function redirectToLogin() {
		if (disposed || window.location.pathname === '/admin/login') return;
		disposed = true;
		clearTimer();
		const current = `${window.location.pathname}${window.location.search}`;
		window.location.assign(`/admin/login?redirect=${encodeURIComponent(current)}`);
	}

	function schedule() {
		clearTimer();
		if (disposed) return;
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		const delay = autoRefreshDelayMs(currentExp, tokenExpiration);
		timer = setTimeout(() => {
			timer = null;
			void refresh();
		}, delay);
	}

	function scheduleRetry() {
		clearTimer();
		if (disposed) return;
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		const delay = autoRefreshRetryDelayMs(retryCount);
		retryCount += 1;
		timer = setTimeout(() => {
			timer = null;
			void refresh();
		}, delay);
	}

	async function refresh() {
		if (disposed || refreshing) return;
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		refreshing = true;
		try {
			const res = await fetch(`/api/${encodeURIComponent(collection)}/refresh-token`, {
				method: 'POST',
				credentials: 'same-origin',
				headers: { Accept: 'application/json' },
			});
			if (res.ok) {
				const data = (await res.json().catch(() => ({}))) as { exp?: unknown };
				currentExp = resolveRefreshedExp(data.exp, tokenExpiration);
				retryCount = 0;
				refreshing = false;
				schedule();
				return;
			}
			if (res.status === 401 || res.status === 403) {
				refreshing = false;
				redirectToLogin();
				return;
			}
			refreshing = false;
			scheduleRetry();
		} catch {
			refreshing = false;
			scheduleRetry();
		}
	}

	function handleVisibilityChange() {
		if (disposed) return;
		if (document.visibilityState === 'hidden') {
			clearTimer();
			return;
		}
		if (refreshing) return;
		if (autoRefreshDelayMs(currentExp, tokenExpiration) <= 0) {
			void refresh();
			return;
		}
		schedule();
	}

	onMount(() => {
		disposed = false;
		document.addEventListener('visibilitychange', handleVisibilityChange);
		schedule();
		return () => {
			disposed = true;
			clearTimer();
			document.removeEventListener('visibilitychange', handleVisibilityChange);
		};
	});
</script>

<span hidden aria-hidden="true" data-flexicms-auto-refresh></span>

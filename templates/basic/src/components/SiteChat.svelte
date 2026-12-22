<script lang="ts">
	import {
		ChatPanel,
		createFlexiChat,
		type ChatLabels,
	} from "@flexicms/ai-ui";
	import { setThemeColorsTool } from "../ai/client-tools";

	let { endpoint = "/api/ai/chat" }: { endpoint?: string } = $props();

	const labels: Partial<ChatLabels> = {
		toolCall: "Herramienta",
		toolRunning: "Ejecutando…",
		toolDone: "Hecho",
		toolError: "Error",
		approvalRequested: "Aprobación requerida",
		approve: "Aprobar",
		deny: "Denegar",
		approved: "Aprobado",
		denied: "Denegado",
		stop: "Detener",
		loading: "Pensando…",
		reasoning: "Razonamiento",
		showErrorDetails: "Ver detalles",
		hideErrorDetails: "Ocultar detalles",
	};

	const chat = createFlexiChat({
		endpoint,
		credentials: "same-origin",
		context: () => ({
			url: typeof window === "undefined"
				? "/staff/chat"
				: window.location.pathname + window.location.search,
		}),
		tools: {
			set_theme_colors: {
				definition: setThemeColorsTool,
				handler: (input: { primary: string }) => {
					document.documentElement.style.setProperty(
						"--site-primary",
						input.primary,
					);
					return { applied: true, primary: input.primary };
				},
			},
		},
	});
</script>

<div class="site-chat">
	<ChatPanel
		title="Asistente del sitio (staff)"
		placeholder="Describe qué quieres cambiar o consultar…"
		sendLabel="Enviar mensaje"
		messagesLabel="Asistente del sitio"
		messages={chat.messages}
		status={chat.status}
		error={chat.error}
		{labels}
		onsend={(text) => {
			void chat.sendMessage({ text });
		}}
		onstop={() => {
			void chat.stop();
		}}
		onapprove={(approvalId, approved) => {
			void chat.addToolApprovalResponse({ id: approvalId, approved });
		}}
	/>
</div>

<style>
	.site-chat {
		width: min(520px, 100%);
		height: min(70dvh, 640px);
		margin: 24px auto;
		border: 1px solid var(--site-border, #ddd);
		border-radius: 12px;
		overflow: hidden;
		--fc-chat-bg: #ffffff;
		--fc-chat-fg: #1f2328;
		--fc-chat-border: #ddd;
	}
</style>

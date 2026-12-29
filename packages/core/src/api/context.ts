/**
 * Structural API context used by auth/access operations. Compatible with
 * Astro's `APIContext` without making `@flexicms/core` depend on Astro's types.
 */
export interface FlexicmsAPIContext {
	request: Request;
	url: URL;
	params: Record<string, string | undefined>;
	locals: {
		user?: Record<string, unknown> | null;
		strategy?: string | null;
		sid?: string | null;
	};
}

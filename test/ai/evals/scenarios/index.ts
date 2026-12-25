import type { EvalScenario } from '../harness/types';
import {
	createPostWithApproval,
	readProposeCandidates,
	updateAndDenyDelete,
} from './baseline-flows.scenario';
import {
	describeJoinsAndScope,
	validateAsksFirst,
} from './guided-flows.scenario';
import {
	findOrCreateHit,
	findOrCreateMiss,
	findOrCreateMultiple,
} from './find-or-create.scenario';
import { createManyRollback, updateManyDeleteMany } from './batch-flows.scenario';
import { changedSignalEmitted } from './changed-signal.scenario';
import {
	goldenAddOptionToType,
	goldenAssignCategoriesAncestors,
	goldenDeleteVariantNoStock,
	goldenProductWithVariants,
} from './product-golden.scenario';

/**
 * Registro de escenarios core (R2.2): los consume el runner determinista (los
 * que tienen `script`) y el runner live (todos). Los golden flows de producto
 * viven junto al resto de suites del template cuando `ai-product-flows` cierre
 * (Fase 5 de esta spec); estos son los core.
 */

export const evalScenarios: EvalScenario[] = [
	readProposeCandidates,
	createPostWithApproval,
	updateAndDenyDelete,
	validateAsksFirst,
	describeJoinsAndScope,
	findOrCreateHit,
	findOrCreateMiss,
	findOrCreateMultiple,
	createManyRollback,
	updateManyDeleteMany,
	changedSignalEmitted,
	goldenProductWithVariants,
	goldenAddOptionToType,
	goldenAssignCategoriesAncestors,
	goldenDeleteVariantNoStock,
];

/** Escenarios con guion determinista (corren en CI con modelo mock). */
export function deterministicScenarios(): EvalScenario[] {
	return evalScenarios.filter((scenario) => scenario.script !== undefined);
}

/** Escenarios live-only (baseline sin contrato; miden el modelo real). */
export function liveOnlyScenarios(): EvalScenario[] {
	return evalScenarios.filter((scenario) => scenario.script === undefined);
}

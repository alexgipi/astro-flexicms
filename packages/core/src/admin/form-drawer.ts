import type { ConfiguredLabel } from '../flexi/types';

export type FormDrawerFieldType = 'relationship' | 'join' | 'upload';
export type FormDrawerAction = 'create' | 'edit';

export interface FormDrawerRequest {
	ownerCollection?: string;
	ownerGlobal?: string;
	ownerId?: string;
	ownerMode: 'create' | 'edit';
	fieldPath: string;
	fieldType: FormDrawerFieldType;
	targetCollection: string;
	action: FormDrawerAction;
	targetId?: string;
	data: Record<string, unknown>;
	siblingData: Record<string, unknown>;
}

export interface FormDrawerCallbacks {
	onCreated?: (doc: Record<string, unknown>, action: string) => void;
	/** Create múltiple (bulk upload) devuelve todos los documentos creados. */
	onCreatedMany?: (docs: Record<string, unknown>[], action: string) => void;
	onSaved?: (doc: Record<string, unknown>, action: string) => void;
	onDeleted?: (id: string) => void;
	onDuplicated?: (doc: Record<string, unknown>) => void;
	onClosed?: () => void;
}

export interface FormDrawerOpenRequest extends FormDrawerRequest {
	callbacks?: FormDrawerCallbacks;
	returnFocus?: HTMLElement;
	/** Archivos ya elegidos (drag & drop en el campo) para el create del formulario relacionado. */
	initialFiles?: File[];
	/** Create múltiple de una colección upload (campo hasMany): Add files + bulk manager. */
	bulkUpload?: boolean;
}

export type OpenFormDrawer = (request: FormDrawerOpenRequest) => void;

export interface RelatedFormResponse {
	slug: string;
	label: ConfiguredLabel;
	/** Label plural de la colección (título del bulk upload / drawers). */
	pluralLabel?: ConfiguredLabel;
	mode: FormDrawerAction;
	useAsTitle?: string;
	fields: import('./form-meta').FormFieldMeta[];
	initial: Record<string, unknown> | null;
	upload?: import('./form-meta').FormUploadMeta | null;
	isAuth: boolean;
	verifyEnabled: boolean;
	canSave: boolean;
	canDelete: boolean;
	canDuplicate: boolean;
	versionsHref: string | null;
	versionsCount: number;
	draftsEnabled: boolean;
	draftsValidate: boolean;
	autosaveOptions: { enabled: boolean; interval: number; showSaveDraftButton: boolean };
	revertVersionId: string | null;
	generate: Record<string, boolean>;
	variantOptionsInitial?: import('../commerce/variant-option-groups').VariantOptionGroupsBootstrap | null;
}

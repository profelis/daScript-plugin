import { integer } from 'vscode-languageserver/node'

export interface DasSettings {
	compiler: string;
	server: {
		args: string[];
	};
	project?: {
		file?: string;
		scanWorkspace?: boolean;
		roots?: string[];
		fileAccessRoots?: { [key: string]: string; };
	};
	hovers?: {
		verbose?: boolean;
	};
	inlayHints?: {
		maxLength?: integer; // hide hints longer than this (0 - no limit)
	};
	policies?: {
		no_global_variables?: boolean;
		no_unused_block_arguments?: boolean;
		no_unused_function_arguments?: boolean;
		fail_on_lack_of_aot_export?: boolean;
		version_2_syntax?: boolean;
		gen2_make_syntax?: boolean;
		strict_properties?: boolean;
		always_report_candidates_threshold?: integer;
		max_infer_passes?: integer;
	};
	debug?: {
		port: integer;
	};
	experimental?: boolean;
	colorPreviewFormat?: string; // ARGB (default) or RGBA
	validationConcurrency?: integer; // Max number of concurrent validation processes (default 10)
}

// Keep in sync with `contributes.configuration` in the root package.json.
// VS Code fills in missing keys from there, other clients send only what the user wrote.
export const defaultSettings: DasSettings = {
	compiler: 'daslang',
	server: { args: ['${file}'] },
	project: { file: '', scanWorkspace: false, roots: [], fileAccessRoots: {} },
	hovers: { verbose: false },
	inlayHints: { maxLength: 0 },
	policies: {
		no_global_variables: false,
		no_unused_block_arguments: false,
		no_unused_function_arguments: false,
		fail_on_lack_of_aot_export: false,
		version_2_syntax: true,
		gen2_make_syntax: false,
		strict_properties: false,
		always_report_candidates_threshold: 6,
		max_infer_passes: 50,
	},
	debug: { port: 0 },
	experimental: false,
	colorPreviewFormat: 'ARGB',
	validationConcurrency: 10,
}

function isObject(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === 'object' && !Array.isArray(value)
}

function mergeObjects(defaults: Record<string, unknown>, values: unknown): Record<string, unknown> {
	const res: Record<string, unknown> = { ...defaults }
	if (!isObject(values))
		return res
	for (const [key, value] of Object.entries(values)) {
		if (value == null)
			continue
		const def = defaults[key]
		if (isObject(def))
			res[key] = mergeObjects(def, value)
		else if (!Array.isArray(def) || Array.isArray(value))
			res[key] = value
	}
	return res
}

/** Fills missing, null and wrongly shaped sections of client settings with defaults. */
export function mergeSettings(settings: unknown): DasSettings {
	return mergeObjects(defaultSettings as unknown as Record<string, unknown>, settings) as unknown as DasSettings
}

/** Pushed settings (didChangeConfiguration) usually contain all sections, ours is `dascript`. */
export function mergePushedSettings(settings: unknown): DasSettings {
	return mergeSettings(isObject(settings) && isObject(settings.dascript) ? settings.dascript : settings)
}

// Cache the settings of all open documents
export const documentSettings: Map<string, Thenable<DasSettings>> = new Map()

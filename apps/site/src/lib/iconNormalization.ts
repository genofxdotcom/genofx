type NormalizedIconType = 'url' | 'svg_code' | 'lucide';

export type NormalizedIcon = {
  icon_type: NormalizedIconType;
  icon_svg: string | null;
  icon_url: string | null;
  legacyFieldsUsed: string[];
};

type NormalizeIconOptions = {
  defaultType?: NormalizedIconType;
  allowLucideFallback?: boolean;
  context?: string;
  logLegacyUsage?: boolean;
};

const warnedKeys = new Set<string>();

function warnOnce(key: string, message: string) {
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  console.warn(message);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function looksLikeSvg(value: string | null): boolean {
  return !!value && /^<svg[\s\S]*<\/svg>$/i.test(value.trim());
}

export function normalizeIconFields(raw: any, options: NormalizeIconOptions = {}): NormalizedIcon {
  const {
    defaultType = 'url',
    allowLucideFallback = false,
    context = 'unknown',
    logLegacyUsage = true,
  } = options;

  const legacyFieldsUsed: string[] = [];

  const explicitTypeRaw = asNonEmptyString(raw?.icon_type || raw?.icon_format);
  if (raw?.icon_format) legacyFieldsUsed.push('icon_format');

  const iconSvg =
    asNonEmptyString(raw?.icon_svg) ||
    asNonEmptyString(raw?.icon_svg_code) ||
    asNonEmptyString(raw?.svg) ||
    asNonEmptyString(raw?.svg_code) ||
    asNonEmptyString(raw?.svgCode) ||
    asNonEmptyString(raw?.logo_svg) ||
    (looksLikeSvg(asNonEmptyString(raw?.icon)) ? asNonEmptyString(raw?.icon) : null);

  if (raw?.icon_svg_code) legacyFieldsUsed.push('icon_svg_code');
  if (raw?.svg) legacyFieldsUsed.push('svg');
  if (raw?.svg_code) legacyFieldsUsed.push('svg_code');
  if (raw?.svgCode) legacyFieldsUsed.push('svgCode');
  if (raw?.logo_svg) legacyFieldsUsed.push('logo_svg');

  const iconUrl =
    asNonEmptyString(raw?.icon_url) ||
    asNonEmptyString(raw?.iconUrl) ||
    asNonEmptyString(raw?.icon_file_path) ||
    asNonEmptyString(raw?.icon_primary_source) ||
    asNonEmptyString(raw?.image) ||
    asNonEmptyString(raw?.img) ||
    asNonEmptyString(raw?.logo) ||
    asNonEmptyString(raw?.url) ||
    (!looksLikeSvg(asNonEmptyString(raw?.icon)) ? asNonEmptyString(raw?.icon) : null);

  if (raw?.icon_file_path) legacyFieldsUsed.push('icon_file_path');
  if (raw?.icon_primary_source) legacyFieldsUsed.push('icon_primary_source');
  if (raw?.iconUrl) legacyFieldsUsed.push('iconUrl');
  if (raw?.image) legacyFieldsUsed.push('image');
  if (raw?.img) legacyFieldsUsed.push('img');
  if (raw?.logo) legacyFieldsUsed.push('logo');
  if (raw?.url) legacyFieldsUsed.push('url');

  const explicitType =
    explicitTypeRaw === 'svg' || explicitTypeRaw === 'svgcode' || explicitTypeRaw === 'code'
      ? 'svg_code'
      : explicitTypeRaw === 'img' || explicitTypeRaw === 'image' || explicitTypeRaw === 'file'
        ? 'url'
        : explicitTypeRaw;

  let icon_type: NormalizedIconType;
  if (explicitType === 'svg_code' || explicitType === 'url' || explicitType === 'lucide') {
    icon_type = explicitType;
  } else if (iconSvg) {
    icon_type = 'svg_code';
  } else if (iconUrl) {
    icon_type = 'url';
  } else {
    icon_type = allowLucideFallback ? 'lucide' : defaultType;
  }

  if (logLegacyUsage && legacyFieldsUsed.length > 0) {
    warnOnce(
      `${context}:${legacyFieldsUsed.sort().join(',')}`,
      `[IconNormalization] ${context} used legacy icon fields: ${legacyFieldsUsed.join(', ')}. Consider migrating to icon_type + icon_svg/icon_url.`
    );
  }

  return { icon_type, icon_svg: iconSvg, icon_url: iconUrl, legacyFieldsUsed };
}

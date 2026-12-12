/**
 * Tunable Gemini prompt templates for KirbyShop's free Gemini handoff wizard.
 * Edit these templates anytime to refine extraction or generation quality.
 */

export interface GeminiPromptOptions {
  /** Plain-English description of what to create or extract */
  description: string;
  /** Whether the decal graphic itself contains white areas or white lettering */
  containsWhite: boolean;
  /** Optional style preset for creating a new decal from scratch */
  style?: 'racing' | 'vintage' | 'clean-logo' | 'bold-text';
}

const STYLE_HINTS: Record<NonNullable<GeminiPromptOptions['style']>, string> = {
  racing:
    'Classic motorsport / Hot Wheels racing decal style with bold, crisp solid shapes and high contrast.',
  vintage:
    'Clean retro / vintage automotive badge or sponsor decal style with crisp solid ink edges (no distressed grunge noise).',
  'clean-logo':
    'Modern flat vector logo graphic with sharp geometric lines and uniform solid colors.',
  'bold-text':
    'Bold, high-impact custom racing lettering or numbering with crisp, readable edges.',
};

function getBackgroundInstruction(containsWhite: boolean): string {
  if (containsWhite) {
    return [
      'BACKGROUND REQUIREMENT (CRITICAL):',
      '- Place the decal centered on a completely flat, solid, uniform bright chroma-key green background (exact hex #00FF00).',
      '- Do NOT use white, gray, gradients, shadows, or a fake transparency checkerboard for the background.',
      '- Keep crisp, clean outer edges around any white parts of the decal so the bright green background can be cleanly removed.',
    ].join('\n');
  }

  return [
    'BACKGROUND REQUIREMENT (CRITICAL):',
    '- Place the decal centered on a completely flat, solid, uniform pure white background (exact hex #FFFFFF).',
    '- Do NOT use gradients, drop shadows, grey tones, or a fake transparency checkerboard for the background.',
  ].join('\n');
}

/**
 * Prompt for creating a brand-new Hot Wheels waterslide decal from a text idea.
 */
export function buildNewDecalPrompt(options: GeminiPromptOptions): string {
  const cleanDesc = options.description.trim() || 'custom racing graphic';
  const styleLine = options.style ? STYLE_HINTS[options.style] : STYLE_HINTS.racing;

  return [
    `Create a flat 2D printable graphic for a 1:64 scale Hot Wheels waterslide decal: "${cleanDesc}".`,
    '',
    'DESIGN & PRINT REQUIREMENTS:',
    `- ${styleLine}`,
    '- Render as a completely flat, straight-on 2D orthographic vector-style illustration.',
    '- Use bold, clean edges and solid colors that stay sharp and readable when printed very small (0.25 to 1.0 inches wide).',
    '- NO 3D mockup, NO car body, NO sticker peel border, NO drop shadows, NO glossy reflections, NO metallic gradients, NO perspective tilt.',
    '- Leave a generous, clean empty margin around the entire graphic so nothing is cut off at the edges.',
    '',
    getBackgroundInstruction(options.containsWhite),
  ].join('\n');
}

/**
 * Prompt for extracting and flattening a decal from a real car photo.
 */
export function buildExtractDecalPrompt(options: GeminiPromptOptions): string {
  const cleanDesc = options.description.trim() || 'the main logo / decal shown in the photo';

  return [
    `Look at the attached photo and isolate ONLY this specific decal/graphic: "${cleanDesc}".`,
    '',
    'EXTRACTION & FLATTENING REQUIREMENTS:',
    '- Redraw/extract ONLY that decal as a completely flat, straight-on 2D orthographic vector-style graphic.',
    '- Completely remove all perspective distortion, body-panel curves, door seams, reflections, glare, shadows, dirt, and the surrounding car paint.',
    '- Preserve the exact original shape, lettering, proportions, and colors faithfully.',
    '- Make all edges crisp, clean, and solid so it prints sharply at tiny 1:64 Hot Wheels decal scale.',
    '- NO car body, NO 3D effects, NO drop shadows, NO fake transparency checkerboard.',
    '- Center the isolated graphic with a clean empty margin on all sides.',
    '',
    getBackgroundInstruction(options.containsWhite),
  ].join('\n');
}

/**
 * Builds the Gemini web URL with the prompt embedded as `?prompt=` so URL-prefill
 * browser extensions (e.g. Gemini URL Prompt) automatically populate Gemini's input box.
 */
export function buildGeminiPromptUrl(prompt: string): string {
  return `https://gemini.google.com/app?prompt=${encodeURIComponent(prompt)}`;
}


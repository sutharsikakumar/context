/**
 * Extraction prompt + response JSON schema (brief §8).
 *
 * Pure module (no Deno/Node APIs) so both the Gemini provider and unit tests can
 * import it. The prompt encodes the extraction principles verbatim: describe the
 * content (not the user), extract aggressively but infer preferences
 * conservatively, never infer sensitive traits, and emit schema-exact JSON.
 */

import {
  ATTRIBUTION_RATIONALE_CODES,
  CONTENT_TYPES,
  ENTITY_TYPES,
  EVIDENCE_SOURCES,
  INTEREST_OWNERS,
  PROFILE_FACETS,
  SAVE_INTENTS,
  type ExtractionInput,
} from '../contracts/index.ts';

/** System/instruction text handed to the model. */
export const EXTRACTION_SYSTEM_PROMPT = [
  'You extract structured context from a single saved item (text, web page,',
  'video, image, or screenshot) for a personal memory product.',
  '',
  'Principles you MUST follow:',
  '- Describe the content, not the user.',
  '- Extract entities, topics, places, dates aggressively.',
  '- Infer personal preferences CONSERVATIVELY. A passive save alone is weak',
  '  evidence of a personal preference.',
  '- Decide whether the item appears to be for the user, another person, work,',
  '  research, or a temporary need. Use "unknown" when evidence is insufficient.',
  '- Never infer sensitive traits (health, politics, religion, sexuality, or',
  '  other protected characteristics). Never perform face identity recognition.',
  '- Set attribution.shouldAffectProfile to false whenever ownership or intent',
  '  is unclear.',
  '- Every candidateProfileEvidence attribute must be supported by observable',
  '  content in the item.',
  '- Output MUST conform exactly to the provided JSON schema. No prose outside',
  '  the JSON. All confidence values are in the range [0, 1].',
].join('\n');

/** Assemble the user-facing content description from an ExtractionInput. */
export function buildExtractionUserText(input: ExtractionInput): string {
  const parts: string[] = [];
  parts.push(`Source type: ${input.sourceType}`);
  if (input.sourceUrl) parts.push(`Source URL: ${input.sourceUrl}`);
  if (input.mimeType) parts.push(`MIME type: ${input.mimeType}`);
  if (input.rawText) parts.push(`User text:\n${input.rawText}`);
  if (input.sourceMetadata) {
    const md = input.sourceMetadata;
    for (const key of ['title', 'description', 'author', 'siteName', 'readableText']) {
      const v = md[key];
      if (typeof v === 'string' && v.trim() !== '') {
        parts.push(`${key}: ${v}`);
      }
    }
  }
  if (input.captureContext && Object.keys(input.captureContext).length > 0) {
    parts.push(`Capture context: ${JSON.stringify(input.captureContext)}`);
  }
  if (input.assetSignedUrl) {
    parts.push('An image or video asset is attached for multimodal analysis.');
  }
  return parts.join('\n');
}

const confidenceSchema = { type: 'number' } as const;

/**
 * Gemini-compatible responseSchema (OpenAPI subset) for `MemoryExtraction`.
 * `propertyOrdering` keeps the model output stable and easy to diff.
 */
export const MEMORY_EXTRACTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    schemaVersion: { type: 'string', enum: ['1.0'] },
    contentType: { type: 'string', enum: [...CONTENT_TYPES] },
    title: { type: 'string' },
    summary: { type: 'string' },
    normalizedText: { type: 'string' },
    language: { type: 'string', nullable: true },
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...ENTITY_TYPES] },
          name: { type: 'string' },
          canonicalHint: { type: 'string', nullable: true },
          confidence: confidenceSchema,
          evidence: {
            type: 'object',
            nullable: true,
            properties: {
              source: { type: 'string', enum: [...EVIDENCE_SOURCES] },
              excerpt: { type: 'string', nullable: true },
              timestampSeconds: { type: 'number', nullable: true },
            },
            propertyOrdering: ['source', 'excerpt', 'timestampSeconds'],
          },
        },
        required: ['type', 'name', 'confidence'],
        propertyOrdering: ['type', 'name', 'canonicalHint', 'confidence', 'evidence'],
      },
    },
    topics: {
      type: 'array',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, confidence: confidenceSchema },
        required: ['label', 'confidence'],
        propertyOrdering: ['label', 'confidence'],
      },
    },
    aestheticSignals: {
      type: 'array',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, confidence: confidenceSchema },
        required: ['label', 'confidence'],
        propertyOrdering: ['label', 'confidence'],
      },
    },
    temporal: {
      type: 'object',
      nullable: true,
      properties: {
        startsAt: { type: 'string', nullable: true },
        endsAt: { type: 'string', nullable: true },
        deadlineAt: { type: 'string', nullable: true },
        isTimeSensitive: { type: 'boolean' },
        confidence: confidenceSchema,
      },
      required: ['isTimeSensitive', 'confidence'],
      propertyOrdering: ['startsAt', 'endsAt', 'deadlineAt', 'isTimeSensitive', 'confidence'],
    },
    location: {
      type: 'object',
      nullable: true,
      properties: {
        name: { type: 'string', nullable: true },
        address: { type: 'string', nullable: true },
        city: { type: 'string', nullable: true },
        region: { type: 'string', nullable: true },
        country: { type: 'string', nullable: true },
        latitude: { type: 'number', nullable: true },
        longitude: { type: 'number', nullable: true },
        confidence: confidenceSchema,
      },
      required: ['confidence'],
      propertyOrdering: [
        'name', 'address', 'city', 'region', 'country', 'latitude', 'longitude', 'confidence',
      ],
    },
    attribution: {
      type: 'object',
      properties: {
        interestOwner: { type: 'string', enum: [...INTEREST_OWNERS] },
        interestOwnerConfidence: confidenceSchema,
        saveIntent: { type: 'string', enum: [...SAVE_INTENTS] },
        saveIntentConfidence: confidenceSchema,
        shouldAffectProfile: { type: 'boolean' },
        profileImpactConfidence: confidenceSchema,
        rationaleCode: { type: 'string', enum: [...ATTRIBUTION_RATIONALE_CODES] },
      },
      required: [
        'interestOwner', 'interestOwnerConfidence', 'saveIntent', 'saveIntentConfidence',
        'shouldAffectProfile', 'profileImpactConfidence', 'rationaleCode',
      ],
      propertyOrdering: [
        'interestOwner', 'interestOwnerConfidence', 'saveIntent', 'saveIntentConfidence',
        'shouldAffectProfile', 'profileImpactConfidence', 'rationaleCode',
      ],
    },
    candidateProfileEvidence: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          facet: { type: 'string', enum: [...PROFILE_FACETS] },
          attribute: { type: 'string' },
          polarity: { type: 'integer', enum: [-1, 1] },
          confidence: confidenceSchema,
        },
        required: ['facet', 'attribute', 'polarity', 'confidence'],
        propertyOrdering: ['facet', 'attribute', 'polarity', 'confidence'],
      },
    },
    overallConfidence: confidenceSchema,
    reviewReasons: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'schemaVersion', 'contentType', 'title', 'summary', 'normalizedText',
    'entities', 'topics', 'aestheticSignals', 'attribution',
    'candidateProfileEvidence', 'overallConfidence', 'reviewReasons',
  ],
  propertyOrdering: [
    'schemaVersion', 'contentType', 'title', 'summary', 'normalizedText', 'language',
    'entities', 'topics', 'aestheticSignals', 'temporal', 'location', 'attribution',
    'candidateProfileEvidence', 'overallConfidence', 'reviewReasons',
  ],
} as const;

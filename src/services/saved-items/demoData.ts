/**
 * Development/demo data. Seeds realistic ORIGINAL items (screenshots, Reels,
 * webpages, a PDF, text notes, locations) plus background-style annotations
 * and two smart collections. The visible primary content is always the
 * original — never an AI summary.
 *
 * Idempotent: items carry `source_app`-independent demo content hashes; a
 * second run detects them and does nothing.
 */

import { upsertAnnotation } from '@/services/annotations/annotationsService';
import { addSmartMembership } from '@/services/collections/collectionMembershipService';
import { listCollections } from '@/services/collections/collectionsService';
import { saveSharedItem } from '@/services/saved-items/sharedItemIngestionService';
import { supabase, requireUserId } from '@/services/supabase';
import type { SavedItemAnnotation, SavedItemPrimaryType } from '@/types/annotation';
import type { SharedItemInput } from '@/types/saved-item';

const DEMO_MARKER = 'demo-seed-v1';

interface DemoSpec {
  input: SharedItemInput;
  annotation?: {
    primaryType?: SavedItemPrimaryType;
    extractedText?: string;
    topics?: string[];
    location?: SavedItemAnnotation['location'];
    eventTime?: SavedItemAnnotation['eventTime'];
    possibleIntents?: SavedItemAnnotation['possibleIntents'];
  };
  smartCollections?: string[];
}

const img = (seed: string) => `https://picsum.photos/seed/${seed}/900/1200`;

const DEMO_ITEMS: DemoSpec[] = [
  {
    input: {
      sourceType: 'image',
      originalUrl: img('event-flyer'),
      sourceApp: 'Photos',
      originalFilename: 'IMG_2841.png',
      mimeType: 'image/png',
      sharedText: undefined,
    },
    annotation: {
      primaryType: 'event',
      extractedText:
        'DURHAM NIGHT MARKET · Sat Aug 8 · 6–10pm · Durham Central Park · free entry',
      topics: ['night market', 'local events'],
      location: {
        name: 'Durham Central Park', city: 'Durham', region: 'NC', country: 'USA',
        latitude: 36.0014, longitude: -78.9018, confidence: 0.86,
      },
      eventTime: { start: '2026-08-08T18:00:00-04:00', end: '2026-08-08T22:00:00-04:00' },
      possibleIntents: [
        { intent: 'attend', probability: 0.51 },
        { intent: 'share_with_someone', probability: 0.24 },
        { intent: 'unknown', probability: 0.25 },
      ],
    },
  },
  {
    input: {
      sourceType: 'url',
      originalUrl: 'https://www.instagram.com/reel/demo-ramen/',
      sourceApp: 'Instagram',
      sharedText: 'this ramen spot in nyc looks unreal',
    },
    annotation: {
      primaryType: 'food',
      topics: ['ramen', 'restaurants'],
      location: {
        name: 'Nakamura Ramen', city: 'New York', region: 'NY', country: 'USA',
        latitude: 40.7205, longitude: -73.9843, confidence: 0.74,
      },
      possibleIntents: [
        { intent: 'try', probability: 0.44 },
        { intent: 'share_with_someone', probability: 0.27 },
        { intent: 'visual_inspiration', probability: 0.17 },
        { intent: 'unknown', probability: 0.12 },
      ],
    },
    smartCollections: ['Food to try', 'NYC trip'],
  },
  {
    input: {
      sourceType: 'location',
      originalUrl: 'https://maps.apple.com/?q=Cocoa+Cinnamon+Durham',
      sourceApp: 'Maps',
      sharedText: 'Cocoa Cinnamon — coffee shop on W Geer St',
    },
    annotation: {
      primaryType: 'place',
      topics: ['coffee'],
      location: {
        name: 'Cocoa Cinnamon', city: 'Durham', region: 'NC', country: 'USA',
        latitude: 36.0069, longitude: -78.9036, confidence: 0.95,
      },
      possibleIntents: [
        { intent: 'visit', probability: 0.58 },
        { intent: 'unknown', probability: 0.42 },
      ],
    },
  },
  {
    input: {
      sourceType: 'document',
      originalUrl: 'https://arxiv.org/pdf/1706.03762',
      sourceApp: 'Safari',
      originalFilename: 'attention-is-all-you-need.pdf',
      mimeType: 'application/pdf',
    },
    annotation: {
      primaryType: 'reading',
      extractedText: 'Attention Is All You Need — Vaswani et al., 2017.',
      topics: ['machine learning', 'research papers'],
      possibleIntents: [
        { intent: 'read', probability: 0.62 },
        { intent: 'research', probability: 0.3 },
        { intent: 'unknown', probability: 0.08 },
      ],
    },
  },
  {
    input: {
      sourceType: 'image',
      originalUrl: img('desk-lamp'),
      sourceApp: 'Screenshots',
      originalFilename: 'IMG_3102.png',
      mimeType: 'image/png',
    },
    annotation: {
      primaryType: 'product',
      extractedText: 'Anglepoise Type 75 Mini desk lamp — $150 · matte black',
      topics: ['desk setup', 'lighting'],
      possibleIntents: [
        { intent: 'buy', probability: 0.47 },
        { intent: 'visual_inspiration', probability: 0.31 },
        { intent: 'unknown', probability: 0.22 },
      ],
    },
  },
  {
    input: {
      sourceType: 'url',
      originalUrl: 'https://www.nycgo.com/things-to-do/weekend-guide',
      sourceApp: 'Safari',
      sharedText: 'NYC weekend guide',
    },
    annotation: {
      primaryType: 'travel',
      topics: ['travel', 'weekend'],
      location: { city: 'New York', region: 'NY', country: 'USA',
        latitude: 40.7580, longitude: -73.9855, confidence: 0.6 },
      possibleIntents: [
        { intent: 'research', probability: 0.4 },
        { intent: 'visit', probability: 0.35 },
        { intent: 'unknown', probability: 0.25 },
      ],
    },
    smartCollections: ['NYC trip'],
  },
  {
    input: {
      sourceType: 'image',
      originalUrl: img('golden-hour'),
      sourceApp: 'Photos',
      originalFilename: 'IMG_2990.jpg',
      mimeType: 'image/jpeg',
      capturedAt: '2026-07-04T19:42:00-04:00',
    },
    // Personal photo — enrichment found nothing meaningful; the item still
    // works with no annotation at all.
  },
  {
    input: {
      sourceType: 'text',
      sharedText:
        'Gift ideas for Maya:\n- ceramic pour-over set\n- that green linen jacket\n- Mary Oliver collection',
      sourceApp: 'Notes',
    },
    annotation: {
      primaryType: 'idea',
      topics: ['gifts'],
      possibleIntents: [
        { intent: 'buy', probability: 0.35 },
        { intent: 'reference', probability: 0.45 },
        { intent: 'unknown', probability: 0.2 },
      ],
    },
  },
  {
    input: {
      sourceType: 'url',
      originalUrl: 'https://www.nasher.duke.edu/exhibitions/',
      sourceApp: 'Safari',
      sharedText: 'Nasher Museum — fall exhibition opening',
    },
    annotation: {
      primaryType: 'event',
      topics: ['museums', 'art'],
      location: {
        name: 'Nasher Museum of Art', city: 'Durham', region: 'NC', country: 'USA',
        latitude: 35.9997, longitude: -78.9285, confidence: 0.82,
      },
      eventTime: { start: '2026-09-12T18:00:00-04:00' },
      possibleIntents: [
        { intent: 'attend', probability: 0.45 },
        { intent: 'share_with_someone', probability: 0.3 },
        { intent: 'unknown', probability: 0.25 },
      ],
    },
  },
  {
    input: {
      sourceType: 'url',
      originalUrl: 'https://www.thelinehotel.com/new-york/',
      sourceApp: 'Safari',
      sharedText: 'hotel option for the trip',
    },
    annotation: {
      primaryType: 'travel',
      topics: ['hotels', 'travel'],
      location: { city: 'New York', region: 'NY', country: 'USA',
        latitude: 40.7450, longitude: -73.9880, confidence: 0.55 },
      possibleIntents: [
        { intent: 'research', probability: 0.5 },
        { intent: 'unknown', probability: 0.5 },
      ],
    },
    smartCollections: ['NYC trip'],
  },
  {
    input: {
      sourceType: 'url',
      originalUrl: 'https://longform.example.org/why-cities-need-third-places',
      sourceApp: 'Safari',
      sharedText: 'Why cities need third places',
    },
    annotation: {
      primaryType: 'reading',
      topics: ['urbanism', 'essays'],
      possibleIntents: [
        { intent: 'read', probability: 0.7 },
        { intent: 'unknown', probability: 0.3 },
      ],
    },
  },
  {
    input: {
      sourceType: 'url',
      originalUrl: 'https://www.instagram.com/reel/demo-tacos/',
      sourceApp: 'Instagram',
      sharedText: 'birria tacos truck near campus',
    },
    annotation: {
      primaryType: 'food',
      topics: ['tacos', 'food trucks'],
      location: {
        name: 'La Vaquita', city: 'Durham', region: 'NC', country: 'USA',
        latitude: 35.9932, longitude: -78.9152, confidence: 0.68,
      },
      possibleIntents: [
        { intent: 'try', probability: 0.5 },
        { intent: 'unknown', probability: 0.5 },
      ],
    },
    smartCollections: ['Food to try'],
  },
];

const SMART_COLLECTION_DEFS = [
  {
    name: 'NYC trip',
    description: 'location: New York · map view',
    default_view: 'map' as const,
    definition_json: { location: { city: 'New York' } },
  },
  {
    name: 'Food to try',
    description: 'type: food · map view',
    default_view: 'map' as const,
    definition_json: { primaryType: 'food' },
  },
];

/** True when demo data already exists for this user. */
export async function hasDemoData(): Promise<boolean> {
  const { data, error } = await supabase
    .from('saved_items')
    .select('id')
    .eq('content_hash', DEMO_MARKER)
    .limit(1);
  if (error) return false;
  return (data ?? []).length > 0;
}

/** Seeds demo items + annotations + smart collections. Safe to call once. */
export async function seedDemoData(): Promise<number> {
  const userId = await requireUserId();
  if (await hasDemoData()) return 0;

  // Smart collections first so memberships can attach.
  const existing = await listCollections();
  const smartIds = new Map<string, string>();
  for (const def of SMART_COLLECTION_DEFS) {
    const found = existing.find((c) => c.name === def.name);
    if (found) {
      smartIds.set(def.name, found.id);
      continue;
    }
    const { data, error } = await supabase
      .from('collections')
      .insert({
        user_id: userId,
        name: def.name,
        description: def.description,
        type: 'smart',
        default_view: def.default_view,
        definition_json: def.definition_json,
      })
      .select('id')
      .single();
    if (error) throw new Error(`Failed to create smart collection: ${error.message}`);
    smartIds.set(def.name, (data as { id: string }).id);
  }

  let created = 0;
  for (const spec of DEMO_ITEMS) {
    const item = await saveSharedItem(spec.input);
    created += 1;
    // Tag as demo data (content_hash is a dedupe hint, not original content).
    await supabase.from('saved_items').update({ content_hash: DEMO_MARKER }).eq('id', item.id);

    if (spec.annotation) {
      await upsertAnnotation(item.id, spec.annotation);
    }
    for (const name of spec.smartCollections ?? []) {
      const collectionId = smartIds.get(name);
      if (collectionId) {
        await addSmartMembership(collectionId, item.id, 0.85, 'demo smart rule');
      }
    }
  }
  return created;
}

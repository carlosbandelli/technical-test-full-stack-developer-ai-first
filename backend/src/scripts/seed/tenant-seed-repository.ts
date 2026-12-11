import type { Firestore } from 'firebase-admin/firestore';
import { TenantId } from '../../modules/shared/kernel/index.js';
import { TenantScopedRepository } from '../../modules/shared/platform/firestore/tenant-scoped-repository.js';
import { computeConfigVersion } from './config-version.js';
import type { TenantSeed } from './seed-data.js';
import { fallbackTemplateId } from '../../modules/suggestions/adapters/out/firestore/index.js';

const TEMPLATES = 'fallbackTemplates';

const trustedId = (value: string): TenantId => {
  const created = TenantId.create(value);
  if (!created.ok) throw new Error(`seed tenant id is invalid: ${value}`);
  return created.value;
};

// Seeding runs before any request exists, so it uses the ForTrustedTenantId accessors: the ids
// come from the typed constants above, never from a client.
export class TenantSeedRepository extends TenantScopedRepository {
  // The base constructor is protected; a public one is needed to instantiate it.
  constructor(deps: { readonly db: Firestore }) {
    super(deps.db);
  }

  async upsert(seed: TenantSeed): Promise<void> {
    const id = trustedId(seed.id);
    // `set` without merge overwrites the whole document, so a field removed from the seed does
    // not linger from an older run.
    await this.tenantDocForTrustedTenantId(id).set({
      name: seed.name,
      status: 'active',
      brandVoice: seed.brandVoice,
      defaultTone: seed.defaultTone,
      defaultLocale: seed.defaultLocale,
      monthlyQuota: seed.monthlyQuota,
      configVersion: computeConfigVersion(seed),
    });

    for (const template of seed.fallbackTemplates) {
      // The id comes from the same builder the Firestore fallback provider reads with, so the
      // writer and the reader cannot drift apart.
      const templateId = fallbackTemplateId(
        template.occasion,
        template.relationship,
        template.locale,
      );
      await this.docRefForTrustedTenantId(id, TEMPLATES, templateId).set({
        occasion: template.occasion,
        relationship: template.relationship,
        locale: template.locale,
        texts: [...template.texts],
      });
    }

    // Prune templates dropped from the seed so the final state equals the seed exactly.
    const keep = new Set(
      seed.fallbackTemplates.map((t) => fallbackTemplateId(t.occasion, t.relationship, t.locale)),
    );
    const existing = await this.collectionForTrustedTenantId(id, TEMPLATES).get();
    for (const doc of existing.docs) {
      if (!keep.has(doc.id)) await this.docRefForTrustedTenantId(id, TEMPLATES, doc.id).delete();
    }
  }
}

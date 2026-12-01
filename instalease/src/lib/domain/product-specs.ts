/**
 * Category-specific product details in one place: a one-line description and
 * customer-facing notes, for the application form, settings, the assistant
 * export and the demo.
 */

import type { Product } from './financing-plans';
import { PTA_LABELS } from './financing-plans';
import { applianceNotes, describeAppliance, parseApplianceAttributes } from './appliances';
import { describeSolar, parseSolarAttributes } from './solar';

export interface ProductSpecsSummary {
  description: string | null;
  notes: string[];
  /** Solar products must have valid specs; false when they are missing. */
  valid: boolean;
}

export function productSpecs(product: Pick<Product, 'category' | 'attributes' | 'pta_status'>): ProductSpecsSummary {
  switch (product.category) {
    case 'mobile':
      return { description: `Handset: ${PTA_LABELS[product.pta_status]}`, notes: [], valid: true };
    case 'solar': {
      const specs = parseSolarAttributes(product.attributes);
      if (!specs) return { description: null, notes: [], valid: false };
      return { description: describeSolar(specs), notes: specs.ideal_load ? [`Suits: ${specs.ideal_load}`] : [], valid: true };
    }
    case 'appliance': {
      const specs = parseApplianceAttributes(product.attributes);
      return specs
        ? { description: describeAppliance(specs), notes: applianceNotes(specs), valid: true }
        : { description: null, notes: [], valid: true };
    }
    default:
      return { description: null, notes: [], valid: true };
  }
}

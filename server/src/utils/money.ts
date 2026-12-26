/**
 * Paise-exact monetary helpers to eliminate floating-point rounding drift.
 * All DB monetary columns store integer paise (₹1.00 = 100 paise).
 */

export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export interface LineTaxResult {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

/**
 * Computes GST for a single line item where unitPricePaise is tax-exclusive (base price).
 * If isInterState is false (intra-state), tax splits equally into CGST + SGST.
 * If isInterState is true (inter-state), full tax goes to IGST.
 */
export function computeLineTax(
  unitPricePaise: number,
  quantity: number,
  gstRate: number,
  discountPaise: number,
  isInterState: boolean
): LineTaxResult {
  const grossPaise = unitPricePaise * quantity;
  const clampedDiscount = Math.max(0, Math.min(discountPaise, grossPaise));
  const taxablePaise = grossPaise - clampedDiscount;
  const taxPaise = Math.round((taxablePaise * gstRate) / 100);

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isInterState) {
    igstPaise = taxPaise;
  } else {
    cgstPaise = Math.floor(taxPaise / 2);
    sgstPaise = taxPaise - cgstPaise;
  }

  return {
    grossPaise,
    discountPaise: clampedDiscount,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    taxPaise,
    totalPaise: taxablePaise + taxPaise,
  };
}

/**
 * Round to nearest rupee (₹1 = 100 paise) and return the roundOff delta in paise.
 */
export function roundToRupee(paise: number): { roundedPaise: number; roundOffPaise: number } {
  const roundedPaise = Math.round(paise / 100) * 100;
  return {
    roundedPaise,
    roundOffPaise: roundedPaise - paise,
  };
}

export function formatInvoiceNumber(prefix: string, seq: number): string {
  return `${prefix}/${String(seq).padStart(4, '0')}`;
}

export function formatINR(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(fromPaise(paise));
}

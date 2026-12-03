'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_PACKAGE_PERCENTAGES, type PackagePercentages } from './product-variants';

let cached: PackagePercentages | null = null;
let pending: Promise<PackagePercentages> | null = null;

function valid(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}

/** Package add-on percentages set by staff. Display only: checkout prices come from the server quote. */
export function loadPackagePercentages(): Promise<PackagePercentages> {
  if (cached) return Promise.resolve(cached);
  const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!apiUrl) return Promise.resolve(DEFAULT_PACKAGE_PERCENTAGES);
  pending ??= fetch(`${apiUrl}/packages`)
    .then((response) => (response.ok ? response.json() : null))
    .then((body: Record<string, unknown> | null) => {
      cached = {
        essential: 0,
        classic: valid(body?.classic) ? body.classic : DEFAULT_PACKAGE_PERCENTAGES.classic,
        premium: valid(body?.premium) ? body.premium : DEFAULT_PACKAGE_PERCENTAGES.premium,
      };
      return cached;
    })
    .catch(() => DEFAULT_PACKAGE_PERCENTAGES)
    .finally(() => { pending = null; });
  return pending;
}

export function usePackagePercentages() {
  const [percentages, setPercentages] = useState<PackagePercentages>(cached ?? DEFAULT_PACKAGE_PERCENTAGES);
  useEffect(() => {
    let live = true;
    void loadPackagePercentages().then((value) => { if (live) setPercentages(value); });
    return () => { live = false; };
  }, []);
  return percentages;
}

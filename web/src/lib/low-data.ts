'use client';

import { useEffect, useState } from 'react';

type NetworkInformation = { saveData?: boolean; effectiveType?: string; addEventListener?: (type: 'change', listener: () => void) => void; removeEventListener?: (type: 'change', listener: () => void) => void };

/** True when the browser asks to save data, or the connection is slow (2G or 3G). */
export function prefersLowData(connection: NetworkInformation | undefined): boolean {
  if (!connection) return false;
  return connection.saveData === true || ['slow-2g', '2g', '3g'].includes(connection.effectiveType ?? '');
}

/** Follows the connection, so photos get lighter when data is scarce. */
export function useLowData(): boolean {
  const [low, setLow] = useState(false);
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
    const update = () => setLow(prefersLowData(connection));
    update();
    connection?.addEventListener?.('change', update);
    return () => connection?.removeEventListener?.('change', update);
  }, []);
  return low;
}

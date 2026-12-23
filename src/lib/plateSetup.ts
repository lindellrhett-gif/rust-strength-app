import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import {
  DEFAULT_PLATE_SETUP,
  parsePlateSetup,
  plateSetupKey,
  serializePlateSetup,
  type PlateSetup,
  type PlateUnit,
} from '@/domain/plates';

/**
 * The bar and plates the user has (src/domain/plates.ts), kept on the phone
 * per unit, like logbook mode: read once, then shared through a store so the
 * plate sheet and the warm-up helper agree. Nothing here leaves the phone.
 */

const setups: Partial<Record<PlateUnit, PlateSetup>> = {};
const loading = new Set<PlateUnit>();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function load(unit: PlateUnit): void {
  if (setups[unit] || loading.has(unit)) return;
  loading.add(unit);
  AsyncStorage.getItem(plateSetupKey(unit))
    .then((raw) => {
      // A change made while the read was under way wins over what was stored.
      if (!setups[unit]) setups[unit] = parsePlateSetup(raw, unit);
    })
    .catch(() => {
      if (!setups[unit]) setups[unit] = parsePlateSetup(null, unit);
    })
    .finally(() => {
      loading.delete(unit);
      emit();
    });
}

export function setPlateSetup(unit: PlateUnit, setup: PlateSetup): void {
  setups[unit] = setup;
  emit();
  AsyncStorage.setItem(plateSetupKey(unit), serializePlateSetup(setup)).catch(() => {});
}

/** The saved setup for this unit; the defaults until it has been read. */
export function usePlateSetup(unit: PlateUnit): PlateSetup {
  useEffect(() => load(unit), [unit]);
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => setups[unit] ?? DEFAULT_PLATE_SETUP[unit],
    () => DEFAULT_PLATE_SETUP[unit],
  );
}

/**
 * The skill catalog. It changes only with a server deploy, so one copy serves every screen
 * for the session. A failed load leaves the list empty and the next screen tries again:
 * the app works without skills, and a typed command still reaches the server.
 */

import { getErrorMessage, isAbortError } from '@/lib/api/client';
import { listSkills } from '@/lib/api/skills';
import type { Skill } from '@/lib/api/types';
import { useCallback, useEffect, useState } from 'react';

let cached: Skill[] | null = null;
let pending: Promise<Skill[]> | null = null;

function loadSkills(): Promise<Skill[]> {
  pending ??= listSkills()
    .then((skills) => {
      cached = skills;
      return skills;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

export interface SkillCatalogState {
  /** `null` until the list arrives. */
  skills: Skill[] | null;
  error: string | null;
  retry: () => void;
}

export function useSkillCatalog(): SkillCatalogState {
  const [skills, setSkills] = useState<Skill[] | null>(cached);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (cached) return;
    let isCurrent = true;
    loadSkills()
      .then((loaded) => {
        if (isCurrent) setSkills(loaded);
      })
      .catch((loadError) => {
        if (isAbortError(loadError)) return;
        console.warn('Failed to load skills:', loadError);
        if (isCurrent) setError(getErrorMessage(loadError, "Couldn't load the skills"));
      });
    return () => {
      isCurrent = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((count) => count + 1);
  }, []);

  return { skills, error, retry };
}

const NO_SKILLS: Skill[] = [];

/** The list alone, empty until it loads, for places that simply show nothing without it. */
export function useSkills(): Skill[] {
  return useSkillCatalog().skills ?? NO_SKILLS;
}

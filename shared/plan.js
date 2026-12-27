// Build a fill plan for a scanned page: one decision per question. Pure.

import { groupForDisplay } from './scan-view.js';
import { detectWorkMode, planField } from './rules.js';
import { mergeAnswers } from './learn.js';

export const STATES = ['needs', 'check', 'choose', 'failed', 'filled'];

/** learned: answers you typed before (they win over answers imported with the profile). */
/** skip: normalized questions you marked "It was wrong" (never filled automatically again). */
/** resumes: merged list from shared/resumes.js (packaged + imported). */
export function buildPlan(scan, profile, learned = [], skip = [], resumes = []) {
  const hints = (scan.frames || []).map((f) => f.hints || '').join(' ');
  const workMode = detectWorkMode(hints);
  const job = { title: scan.title || '', text: hints };
  const ctx = { profile: { ...(profile || {}), answers: mergeAnswers(learned, profile && profile.answers) }, workMode, skip: new Set(skip), resumes, job };
  const items = [];
  for (const frame of scan.frames || []) {
    for (const it of groupForDisplay(frame.fields)) {
      const d = planField(it, ctx);
      items.push({
        frameId: frame.frameId,
        acid: it.acid,
        label: it.label,
        kind: it.kind,
        type: it.type,
        required: !!it.required,
        optionCount: it.optionCount || 0,
        choiceOptions: it.choiceOptions || null,
        ...d,
      });
    }
  }
  return { workMode, hasProfile: !!profile, items, counts: countStates(items) };
}

export function countStates(items) {
  const c = Object.fromEntries(STATES.map((s) => [s, 0]));
  for (const i of items) c[i.state] = (c[i.state] || 0) + 1;
  return c;
}

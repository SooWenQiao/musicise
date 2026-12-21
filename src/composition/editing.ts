import type { MusicalNote } from '../domain/types';
import { newId } from '../domain/id';

/** Pure note-editing operations + an undo/redo history. Used by the Studio editor. */

export const MIN_PITCH = 21; // A0
export const MAX_PITCH = 108; // C8
export const MIN_DURATION = 0.05;

const clampPitch = (p: number) => Math.max(MIN_PITCH, Math.min(MAX_PITCH, Math.round(p)));
const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function sortNotes(notes: MusicalNote[]): MusicalNote[] {
  return [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

export function addNote(notes: MusicalNote[], pitch: number, start: number, duration: number): { notes: MusicalNote[]; id: string } {
  const id = newId();
  const note: MusicalNote = { id, pitch: clampPitch(pitch), start: r3(Math.max(0, start)), duration: r3(Math.max(MIN_DURATION, duration)), velocity: 0.8 };
  return { notes: sortNotes([...notes, note]), id };
}

export function deleteNotes(notes: MusicalNote[], ids: Set<string>): MusicalNote[] {
  return notes.filter((n) => !ids.has(n.id));
}

export function moveNote(notes: MusicalNote[], id: string, start: number, pitch: number): MusicalNote[] {
  return sortNotes(notes.map((n) => (n.id === id ? { ...n, start: r3(Math.max(0, start)), pitch: clampPitch(pitch) } : n)));
}

export function resizeNote(notes: MusicalNote[], id: string, duration: number): MusicalNote[] {
  return notes.map((n) => (n.id === id ? { ...n, duration: r3(Math.max(MIN_DURATION, duration)) } : n));
}

export function transpose(notes: MusicalNote[], ids: Set<string> | null, semitones: number): MusicalNote[] {
  return notes.map((n) => (!ids || ids.has(n.id) ? { ...n, pitch: clampPitch(n.pitch + semitones) } : n));
}

/** Change playback speed: all times scale by oldBpm/newBpm. */
export function retime(notes: MusicalNote[], factor: number): MusicalNote[] {
  return notes.map((n) => ({ ...n, start: r3(n.start * factor), duration: r3(Math.max(MIN_DURATION, n.duration * factor)) }));
}

export function melodyEnd(notes: MusicalNote[]): number {
  return notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
}

/** Generic bounded undo/redo history. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export const HISTORY_LIMIT = 200;

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function pushHistory<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  const past = [...h.past, h.present];
  if (past.length > HISTORY_LIMIT) past.shift();
  return { past, present: next, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

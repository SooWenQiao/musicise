import type { ExerciseRoutine } from '../domain/types';

/**
 * Built-in routines. Adding a new kind of exercise means adding data here, not
 * code: lanes, movements (with their own safety spacing) and a block rotation.
 *
 * Intervals are conservative general-fitness choices, not clinical guidance.
 */
export const ROUTINES: ExerciseRoutine[] = [
  {
    id: 'seated-feet',
    name: 'Seated foot rhythm',
    tagline: 'Toe and heel lifts from your chair. Great for desk breaks.',
    bodyPart: 'feet',
    posture: 'seated',
    lanes: [
      { id: 'L', label: 'Left foot', short: 'L', color: '#2fe0c8' },
      { id: 'R', label: 'Right foot', short: 'R', color: '#ff7ab8' },
    ],
    movements: [
      { id: 'toe-L', name: 'Toe lift', lanes: ['L'], kind: 'tap', cue: 'Lift left toes', minIntervalSec: 0.5, intensity: 1, pose: 'toe-raise' },
      { id: 'toe-R', name: 'Toe lift', lanes: ['R'], kind: 'tap', cue: 'Lift right toes', minIntervalSec: 0.5, intensity: 1, pose: 'toe-raise' },
      { id: 'hold-L', name: 'Toe hold', lanes: ['L'], kind: 'hold', holdBeats: 2, cue: 'Hold left toes up', releaseCue: 'Gently lower', minIntervalSec: 0.8, intensity: 1, pose: 'toe-raise' },
      { id: 'hold-R', name: 'Toe hold', lanes: ['R'], kind: 'hold', holdBeats: 2, cue: 'Hold right toes up', releaseCue: 'Gently lower', minIntervalSec: 0.8, intensity: 1, pose: 'toe-raise' },
      { id: 'both-heel', name: 'Heel raise', lanes: ['L', 'R'], kind: 'tap', cue: 'Both heels up', minIntervalSec: 0.9, intensity: 2, pose: 'heel-raise' },
      { id: 'tap-L', name: 'Foot tap', lanes: ['L'], kind: 'tap', cue: 'Tap left foot', minIntervalSec: 0.35, intensity: 2, pose: 'foot-tap' },
      { id: 'tap-R', name: 'Foot tap', lanes: ['R'], kind: 'tap', cue: 'Tap right foot', minIntervalSec: 0.35, intensity: 2, pose: 'foot-tap' },
    ],
    workSec: 40,
    restSec: 10,
    blocks: [
      ['toe-L', 'toe-R'],
      ['toe-L', 'toe-R', 'hold-L', 'hold-R'],
      ['tap-L', 'tap-R', 'both-heel'],
      ['toe-L', 'toe-R', 'both-heel', 'hold-L', 'hold-R'],
    ],
  },
  {
    id: 'hand-taps',
    name: 'Table hand drumming',
    tagline: 'Heavy palm taps and light fingertip taps on a table.',
    bodyPart: 'hands',
    posture: 'desk',
    lanes: [
      { id: 'P', label: 'Palm · heavy', short: 'P', color: '#ffb547' },
      { id: 'F', label: 'Fingertips · light', short: 'F', color: '#4fd8ff' },
    ],
    movements: [
      { id: 'palm', name: 'Palm tap', lanes: ['P'], kind: 'tap', cue: 'Heavy palm tap', minIntervalSec: 0.3, intensity: 1, pose: 'palm-tap' },
      { id: 'finger', name: 'Fingertip tap', lanes: ['F'], kind: 'tap', cue: 'Light fingertip tap', minIntervalSec: 0.2, intensity: 1, pose: 'finger-tap' },
      { id: 'press', name: 'Palm press', lanes: ['P'], kind: 'hold', holdBeats: 2, cue: 'Press palm down', releaseCue: 'Release', minIntervalSec: 0.6, intensity: 1, pose: 'palm-tap' },
      { id: 'both', name: 'Together', lanes: ['P', 'F'], kind: 'tap', cue: 'Palm and fingers together', minIntervalSec: 0.5, intensity: 2, pose: 'palm-tap' },
    ],
    workSec: 30,
    restSec: 8,
    blocks: [['palm', 'finger'], ['palm', 'finger', 'both'], ['palm', 'finger', 'press'], ['palm', 'finger', 'both', 'press']],
  },
  {
    id: 'cardio-intervals',
    name: 'Cardio intervals',
    tagline: 'Standing work-and-rest blocks to raise your heart rate.',
    bodyPart: 'full-body',
    posture: 'standing',
    lanes: [
      { id: 'L', label: 'Left', short: 'L', color: '#7cff6b' },
      { id: 'R', label: 'Right', short: 'R', color: '#ff6bd5' },
    ],
    movements: [
      { id: 'knee-L', name: 'Knee lift', lanes: ['L'], kind: 'tap', cue: 'Left knee up', minIntervalSec: 0.6, intensity: 2, pose: 'knee-lift' },
      { id: 'knee-R', name: 'Knee lift', lanes: ['R'], kind: 'tap', cue: 'Right knee up', minIntervalSec: 0.6, intensity: 2, pose: 'knee-lift' },
      { id: 'punch-L', name: 'Punch', lanes: ['L'], kind: 'tap', cue: 'Left punch', minIntervalSec: 0.45, intensity: 1, pose: 'punch' },
      { id: 'punch-R', name: 'Punch', lanes: ['R'], kind: 'tap', cue: 'Right punch', minIntervalSec: 0.45, intensity: 1, pose: 'punch' },
      { id: 'squat', name: 'Squat', lanes: ['L', 'R'], kind: 'hold', holdBeats: 2, cue: 'Squat down', releaseCue: 'Stand up', minIntervalSec: 1.6, intensity: 3, pose: 'squat' },
      { id: 'jack', name: 'Jumping jack', lanes: ['L', 'R'], kind: 'tap', cue: 'Jumping jack', minIntervalSec: 0.9, intensity: 3, pose: 'jack' },
    ],
    workSec: 20,
    restSec: 10,
    blocks: [['punch-L', 'punch-R'], ['knee-L', 'knee-R'], ['squat'], ['jack'], ['punch-L', 'punch-R', 'knee-L', 'knee-R']],
  },
];

export function getRoutine(id: string): ExerciseRoutine {
  return ROUTINES.find((r) => r.id === id) ?? ROUTINES[0];
}

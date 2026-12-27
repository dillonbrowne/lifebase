import { prescribe, type Movement } from '../contracts/training'
import type { Drill, Method } from '../contracts/training-values'
import { slug } from '../contracts'

// Reference data only. Selecting a movement copies its name and cue into the
// prescription; updates to this file cannot change old workouts.
function family(
  muscle: string,
  equipment: string,
  method: Method,
  cue: string,
  names: string,
): Movement[] {
  return names
    .split('|')
    .map((exercise) => ({
      movement: `catalog:${slug(exercise)}`,
      exercise,
      method,
      muscle,
      equipment,
      cue,
    }))
}
const load = 'Load × reps'
const body = 'Bodyweight'
export const movements = [
  ...family(
    'Quads',
    'Barbell',
    load,
    'Brace before descending. Keep the bar balanced over your midfoot.',
    'Back squat|Front squat|Box squat|Pause squat|High bar squat|Low bar squat|Zercher squat',
  ),
  ...family(
    'Quads',
    'Dumbbells',
    load,
    'Plant your whole foot and let your knee follow your toes.',
    'Goblet squat|Dumbbell squat|Bulgarian split squat|Dumbbell reverse lunge|Walking lunge|Dumbbell step-up|Lateral lunge|Front rack dumbbell squat',
  ),
  ...family(
    'Quads',
    'None',
    body,
    'Lower with control and push the floor away to stand.',
    'Air squat|Split squat|Reverse lunge|Forward lunge|Squat jump|Skater squat|Cossack squat|Pistol squat|Sit to stand|Speed skater',
  ),
  ...family(
    'Quads',
    'Machine',
    load,
    'Set the stops before loading. Control the return without bouncing.',
    'Leg press|Hack squat|Belt squat|Leg extension|Pendulum squat|Single-leg press',
  ),
  ...family(
    'Quads',
    'None',
    'Time',
    'Keep your back against the wall and breathe steadily.',
    'Wall sit',
  ),
  ...family(
    'Hamstrings',
    'Barbell',
    load,
    'Keep the bar close. Hinge at the hips and brace through your trunk.',
    'Deadlift|Romanian deadlift|Sumo deadlift|Rack pull|Deficit deadlift|Stiff-leg deadlift',
  ),
  ...family(
    'Hamstrings',
    'Dumbbells',
    load,
    'Send your hips back and keep the weights close to your legs.',
    'Dumbbell deadlift|Dumbbell Romanian deadlift|Single-leg deadlift|Kickstand deadlift',
  ),
  ...family(
    'Hamstrings',
    'Machine',
    load,
    'Align your knee with the pivot and slowly uncurl.',
    'Seated leg curl|Lying leg curl|Standing leg curl',
  ),
  ...family(
    'Glutes',
    'Barbell',
    load,
    'Drive through your feet. Stop when your hips are extended.',
    'Hip thrust|Barbell glute bridge|Single-leg hip thrust',
  ),
  ...family(
    'Glutes',
    'None',
    body,
    'Keep the pelvis steady as you extend the hip.',
    'Glute bridge|Single-leg bridge|Donkey kick|Bird dog|Frog pump|Bridge march',
  ),
  ...family(
    'Glutes',
    'Band',
    'Reps',
    'Maintain light band tension and move without rocking.',
    'Lateral band walk|Clamshell|Banded kickback|Banded hip abduction|Monster walk',
  ),
  ...family(
    'Glutes',
    'Kettlebell',
    load,
    'Drive the hips forward. Keep your arms relaxed and control the backswing.',
    'Kettlebell swing|One-arm swing|Double kettlebell swing',
  ),
  ...family(
    'Quads',
    'Kettlebell',
    load,
    'Keep the bell close to your chest and stay balanced over the whole foot.',
    'Kettlebell goblet squat|Kettlebell split squat|Kettlebell reverse lunge|Double kettlebell squat',
  ),
  ...family(
    'Calves',
    'Machine',
    load,
    'Pause briefly at the top and lower the heels under control.',
    'Standing calf raise|Seated calf raise|Calf press',
  ),
  ...family(
    'Calves',
    'None',
    body,
    'Rise through the ball of your foot and lower slowly.',
    'Bodyweight calf raise|Single-leg calf raise',
  ),
  ...family(
    'Chest',
    'Barbell',
    load,
    'Set your shoulder blades on the bench and keep wrists above elbows.',
    'Bench press|Incline bench press|Close-grip bench press|Decline bench press|Paused bench press',
  ),
  ...family(
    'Chest',
    'Dumbbells',
    load,
    'Lower evenly with steady wrists. Bring the weights together without clashing.',
    'Dumbbell bench press|Incline dumbbell press|Floor press|Dumbbell fly|Incline fly|Squeeze press|Single-arm floor press',
  ),
  ...family(
    'Chest',
    'None',
    body,
    'Keep your trunk firm and lower your chest between your hands.',
    'Push-up|Knee push-up|Incline push-up|Decline push-up|Diamond push-up|Wide push-up|Hand-release push-up|Archer push-up',
  ),
  ...family(
    'Chest',
    'Machine',
    load,
    'Set handles near chest height. Control the return to a comfortable stretch.',
    'Chest press|Pec deck|Incline machine press',
  ),
  ...family(
    'Chest',
    'Cable',
    load,
    'Keep a soft elbow and sweep your hands together.',
    'Cable fly|Low cable fly|High cable fly',
  ),
  ...family(
    'Back',
    'Pull-up bar',
    body,
    'Start with active shoulders and pull your elbows toward your sides.',
    'Pull-up|Chin-up|Neutral grip pull-up|Scapular pull-up|Wide grip pull-up',
  ),
  ...family(
    'Back',
    'Pull-up bar',
    'Added load',
    'Secure the load and pull without swinging.',
    'Weighted pull-up|Weighted chin-up',
  ),
  ...family(
    'Back',
    'Machine',
    'Assisted',
    'Record assistance, not lifted load. Lower under control.',
    'Assisted pull-up|Assisted chin-up',
  ),
  ...family(
    'Back',
    'Cable',
    load,
    'Lead with your elbows and avoid leaning back for momentum.',
    'Lat pulldown|Seated cable row|Wide cable row|Single-arm cable row|Straight-arm pulldown|Close grip pulldown|Kneeling pulldown',
  ),
  ...family(
    'Back',
    'Barbell',
    load,
    'Hold your torso steady and pull the bar toward your ribs.',
    'Barbell row|Pendlay row|Underhand row|Landmine row',
  ),
  ...family(
    'Back',
    'Dumbbells',
    load,
    'Keep the neck long and pull toward your hip without twisting.',
    'Dumbbell row|Chest-supported row|Renegade row|Bent-over dumbbell row|Incline dumbbell row',
  ),
  ...family(
    'Back',
    'Kettlebell',
    load,
    'Hinge and pull the bell toward your lower ribs.',
    'Kettlebell row|Double kettlebell row',
  ),
  ...family(
    'Back',
    'Band',
    'Reps',
    'Move the shoulder blades together and return slowly.',
    'Band row|Band pull-apart|Band pulldown|Band face pull',
  ),
  ...family(
    'Shoulders',
    'Dumbbells',
    load,
    'Move smoothly with ribs down and a comfortable shoulder range.',
    'Shoulder press|Arnold press|Lateral raise|Front raise|Reverse fly|Seated dumbbell press|Scaption raise|Dumbbell shrug',
  ),
  ...family(
    'Shoulders',
    'Barbell',
    load,
    'Keep your ribs stacked over your hips and finish with the bar balanced overhead.',
    'Overhead press|Push press|Seated barbell press',
  ),
  ...family(
    'Shoulders',
    'Cable',
    load,
    'Keep your neck relaxed and control both directions.',
    'Face pull|Cable lateral raise|Cable reverse fly|Cable front raise',
  ),
  ...family(
    'Shoulders',
    'Kettlebell',
    load,
    'Stack the wrist over your elbow and brace before pressing.',
    'Kettlebell press|Half-kneeling kettlebell press|Double kettlebell press',
  ),
  ...family(
    'Biceps',
    'Dumbbells',
    load,
    'Keep upper arms still and straighten the elbows slowly.',
    'Dumbbell curl|Hammer curl|Incline curl|Concentration curl|Zottman curl|Spider curl',
  ),
  ...family(
    'Biceps',
    'Barbell',
    load,
    'Keep the elbows close and avoid using hip drive.',
    'Barbell curl|Reverse curl|EZ bar curl',
  ),
  ...family(
    'Biceps',
    'Cable',
    load,
    'Keep tension on the cable while lowering.',
    'Cable curl|Rope hammer curl|Bayesian curl',
  ),
  ...family(
    'Triceps',
    'Cable',
    load,
    'Anchor the upper arms and extend the elbows smoothly.',
    'Rope pushdown|Straight bar pushdown|Overhead cable extension|Single-arm pushdown',
  ),
  ...family(
    'Triceps',
    'Dumbbells',
    load,
    'Keep the upper arm steady while bending and straightening the elbow.',
    'Overhead dumbbell extension|Dumbbell kickback|Lying triceps extension',
  ),
  ...family(
    'Core',
    'None',
    'Time',
    'Breathe steadily while holding your hips and ribs in line.',
    'Plank|Side plank|Hollow hold|Bear plank|High plank|Reverse plank|Dead bug hold',
  ),
  ...family(
    'Core',
    'None',
    body,
    'Exhale through the effort. Move slowly enough to keep your pelvis controlled.',
    'Dead bug|Crunch|Reverse crunch|Bicycle crunch|Leg raise|Heel tap|Plank shoulder tap|Mountain climber|Sit-up|V-up|Flutter kick',
  ),
  ...family(
    'Core',
    'Cable',
    load,
    'Brace the trunk and resist being pulled off balance.',
    'Pallof press|Cable chop|Cable lift',
  ),
  ...family(
    'Core',
    'Dumbbells',
    'Load + distance',
    'Stay tall. Take controlled steps without leaning.',
    'Farmer carry|Suitcase carry|Overhead carry',
  ),
  ...family(
    'Core',
    'Kettlebell',
    'Load + time',
    'Keep the ribs down and breathe behind the brace.',
    'Front rack hold|Suitcase hold|Overhead hold',
  ),
  ...family(
    'Cardio',
    'None',
    'Distance + time',
    'Set a sustainable pace and relax your shoulders.',
    'Run|Walk|Hike|Trail run',
  ),
  ...family(
    'Cardio',
    'Machine',
    'Distance + time',
    'Build speed gradually and keep a consistent rhythm.',
    'Rowing|Cycling|Treadmill run|Ski erg|Elliptical',
  ),
  ...family(
    'Cardio',
    'None',
    'Time',
    'Land softly and maintain a steady rhythm.',
    'Jumping jacks|High knees|Fast feet|March in place|Burpees',
  ),
  ...family(
    'Mobility',
    'None',
    'Time',
    'Ease into a comfortable range and hold without bouncing.',
    'Hip flexor stretch|Calf stretch|Quad stretch|Hamstring stretch|Child pose|Figure four stretch|Chest stretch|Deep squat hold|Lat stretch',
  ),
]
export const starters = [
  {
    title: 'Strength foundations',
    weeks: 6,
    days: [1, 3, 5],
    moves: 'Back squat|Bench press|Barbell row|Plank',
  },
  {
    title: 'Full body essentials',
    weeks: 4,
    days: [1, 3, 5],
    moves: 'Leg press|Chest press|Lat pulldown|Dead bug',
  },
  {
    title: 'Upper / lower',
    weeks: 8,
    days: [1, 2, 4, 5],
    moves: 'Bench press|Pull-up|Shoulder press|Dumbbell row',
    alternate: 'Back squat|Romanian deadlift|Reverse lunge|Standing calf raise',
  },
  {
    title: 'Push / pull / legs',
    weeks: 8,
    days: [1, 3, 5],
    moves: 'Bench press|Shoulder press|Rope pushdown',
    alternate: 'Pull-up|Dumbbell row|Hammer curl',
    third: 'Front squat|Hip thrust|Lying leg curl',
  },
  {
    title: 'Dumbbell strength',
    weeks: 6,
    days: [1, 3, 5],
    moves: 'Goblet squat|Dumbbell row|Floor press|Dumbbell Romanian deadlift',
  },
  {
    title: 'Bodyweight at home',
    weeks: 4,
    days: [1, 3, 6],
    moves: 'Air squat|Push-up|Glute bridge|Side plank',
  },
  {
    title: 'Kettlebell conditioning',
    weeks: 4,
    days: [1, 3, 5],
    moves: 'Kettlebell goblet squat|Kettlebell row|Kettlebell swing|Front rack hold',
  },
  {
    title: 'Hybrid training',
    weeks: 6,
    days: [1, 2, 4, 6],
    moves: 'Deadlift|Bench press|Pull-up',
    alternate: 'Walk|Run|Walk',
  },
  { title: 'Express training', weeks: 4, days: [1, 4, 6], moves: 'Reverse lunge|Push-up|Plank' },
  {
    title: 'Mobility routine',
    weeks: 4,
    days: [1, 3, 5],
    moves: 'Hip flexor stretch|Deep squat hold|Child pose|Lat stretch',
  },
]
export function routine(names: string): Drill[] {
  return names.split('|').flatMap((name, i) => {
    const m = movements.find((x) => x.exercise === name)
    if (!m) throw Error(`Missing movement ${name}`)
    const cardio = m.muscle === 'Cardio',
      stretch = m.muscle === 'Mobility'
    return Array.from({ length: cardio || stretch ? 1 : 3 }, () => ({
      ...prescribe(m, String.fromCharCode(65 + i)),
      ...(cardio
        ? { meters: 500, seconds: 300, rest: 0 }
        : stretch
          ? { rest: 10 }
          : m.method === 'Load × reps'
            ? { strategy: 'Double progression' as const, ceiling: 12 }
            : {}),
    }))
  })
}

jest.mock('@/lib/haptics', () => ({ haptic: {} }));
import { isDumbbellLift } from '../gym';

describe('which lifts are entered per dumbbell', () => {
  it('knows them by name', () => {
    expect(isDumbbellLift('Dumbbell tricep extension')).toBe(true);
    expect(isDumbbellLift('Incline dumbbell press')).toBe(true);
    expect(isDumbbellLift('Hammer curl')).toBe(true);
  });

  it('leaves the rest alone', () => {
    expect(isDumbbellLift('Bench press')).toBe(false);
    expect(isDumbbellLift('Tricep pushdown')).toBe(false);
  });
});
